const fs = require('fs');
const Redis = require('ioredis');
const { Queue, Worker } = require('bullmq');
const prisma = require('../config/prisma');
const logger = require('../config/logger');
const { resolveSafeEvidencePath } = require('../middleware/evidenceUpload');
const { getActiveProvider } = require('./aiVision/aiProviderRegistry');
const { evaluateAiResponse } = require('./aiVision/ValidationDecisionEngine');

const QUEUE_NAME = 'diis-evidence-validation';
const DEFAULT_MAX_RETRIES = Number(process.env.AI_MAX_RETRIES || 3);
const DEFAULT_JOB_TIMEOUT_MS = Number(process.env.AI_JOB_TIMEOUT_MS || 30000);
const DEFAULT_CONCURRENCY = Number(process.env.AI_WORKER_CONCURRENCY || 2);

let bullConnection = null;
let bullQueue = null;
let bullWorker = null;
let activeInlineTasks = new Set();
let isShuttingDown = false;
let sessionProgressUpdater = null;

/**
 * Daftarkan callback recalculateSessionProgress dari inspectionSessionService untuk menghindari circular dependency.
 */
function registerSessionProgressUpdater(fn) {
  sessionProgressUpdater = fn;
}

/**
 * Memeriksa apakah Redis terhubung & siap untuk BullMQ.
 */
async function checkRedisReady() {
  if (process.env.NODE_ENV === 'test' && process.env.ENABLE_BULLMQ_IN_TEST !== 'true') {
    return false;
  }
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) return false;

  const probe = new Redis(redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    connectTimeout: 1500,
    retryStrategy: () => null
  });
  probe.on('error', () => {});
  try {
    await probe.connect?.().catch(() => {});
    const pong = await Promise.race([
      probe.ping(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('REDIS_PING_TIMEOUT')), 1500))
    ]);
    await probe.quit().catch(() => {});
    return pong === 'PONG';
  } catch (_) {
    probe.disconnect();
    return false;
  }
}

/**
 * Memproses satu evidence secara idempoten (digunakan baik oleh BullMQ Worker maupun async fallback runner).
 */
async function processValidationJob({ evidenceId, attemptNumber = 1, jobId = null, queueMode = 'inline' }, deps = {}) {
  const db = deps.prisma || prisma;
  const provider = deps.provider || getActiveProvider();

  const evidence = await db.inspectionEvidence.findUnique({
    where: { id: evidenceId },
    include: {
      itemVersion: {
        include: {
          criteria: { where: { isArchived: false, isActive: true }, orderBy: { sortOrder: 'asc' } },
          photoRequirements: { orderBy: { sortOrder: 'asc' } }
        }
      },
      photoRequirement: true,
      sessionItem: true,
      session: {
        include: { vehicle: true }
      }
    }
  });

  if (!evidence || !evidence.isActive) {
    return { skipped: true, reason: 'Evidence tidak ditemukan atau sudah digantikan oleh retake.' };
  }

  // Idempotency guard: jika sudah VALID dan bukan re-run paksa, jangan proses ganda
  if (evidence.validationStatus === 'VALID') {
    return { skipped: true, reason: 'Evidence sudah berstatus VALID.' };
  }

  const attemptRecord = await db.validationAttempt.create({
    data: {
      evidenceId: evidence.id,
      attemptNumber,
      jobId: jobId || `job:${evidence.id}:${attemptNumber}`,
      queueMode,
      status: 'PROCESSING',
      startedAt: new Date()
    }
  });

  await db.inspectionEvidence.update({
    where: { id: evidence.id },
    data: { validationStatus: 'PROCESSING' }
  });

  if (evidence.sessionItemId) {
    await db.inspectionSessionItem.update({
      where: { id: evidence.sessionItemId },
      data: { status: 'PROCESSING' }
    }).catch(() => {});
  }

  const startedAt = Date.now();
  try {
    const filePath = resolveSafeEvidencePath(evidence.originalFileKey);
    if (!filePath || !fs.existsSync(filePath)) {
      const missingErr = new Error('File foto bukti privat tidak ditemukan di penyimpanan.');
      missingErr.code = 'EVIDENCE_FILE_MISSING';
      throw missingErr;
    }

    const imageBuffer = await fs.promises.readFile(filePath);
    const providerStatus = provider.getStatus();
    if (!providerStatus.available) {
      const provErr = new Error(providerStatus.reason || 'AI Vision provider tidak tersedia.');
      provErr.code = 'AI_PROVIDER_UNAVAILABLE';
      throw provErr;
    }

    const rawAiResult = await provider.analyzeEvidence({
      imageBuffer,
      mimeType: evidence.originalMimeType || evidence.mimeType || 'image/webp',
      itemConfig: evidence.itemVersion,
      photoRequirement: evidence.photoRequirement || evidence.itemVersion?.photoRequirements?.[0] || null,
      criteria: evidence.itemVersion?.criteria || [],
      vehicleContext: evidence.session?.vehicle || { noPolisi: evidence.noPolisi },
      sessionItem: evidence.sessionItem || null
    });

    const maxRetries = evidence.itemVersion?.maxRetries || DEFAULT_MAX_RETRIES;
    const evaluated = evaluateAiResponse(rawAiResult, {
      criteria: evidence.itemVersion?.criteria || [],
      vehicleContext: evidence.session?.vehicle || { noPolisi: evidence.noPolisi },
      maxRetries,
      currentRetryCount: evidence.retryCount
    });

    const latencyMs = rawAiResult.latencyMs || (Date.now() - startedAt);

    await db.$transaction(async (tx) => {
      await tx.aiValidationResult.create({
        data: {
          evidenceId: evidence.id,
          evidenceStatus: evaluated.evidenceStatus,
          inspectionFinding: evaluated.inspectionFinding,
          confidence: evaluated.confidence,
          imageQuality: evaluated.imageQuality || {},
          recognizedObjects: evaluated.recognizedObjects || [],
          requiredViewStatus: evaluated.requiredViewStatus || {},
          criteriaChecks: evaluated.checks || [],
          damageDetections: evaluated.damageDetections || [],
          rejectionReason: evaluated.rejectionReason || null,
          retakeInstructions: evaluated.retakeInstructions || [],
          rawResponse: rawAiResult,
          provider: evaluated.provider,
          model: evaluated.model,
          latencyMs
        }
      });

      await tx.inspectionEvidence.update({
        where: { id: evidence.id },
        data: {
          validationStatus: evaluated.evidenceStatus,
          inspectionFinding: evaluated.inspectionFinding,
          confidence: evaluated.confidence,
          rejectionReason: evaluated.rejectionReason,
          retakeInstructions: evaluated.retakeInstructions,
          damageIndications: evaluated.damageDetections,
          aiProvider: evaluated.provider,
          aiModel: evaluated.model,
          retryCount: Math.max(0, attemptNumber - 1) - 1
        }
      });

      await tx.validationAttempt.update({
        where: { id: attemptRecord.id },
        data: {
          status: 'COMPLETED',
          evidenceStatus: evaluated.evidenceStatus,
          inspectionFinding: evaluated.inspectionFinding,
          provider: evaluated.provider,
          model: evaluated.model,
          latencyMs,
          completedAt: new Date()
        }
      });
    });

    if (sessionProgressUpdater) {
      await sessionProgressUpdater(evidence.sessionId, db);
    }

    return { success: true, evidenceStatus: evaluated.evidenceStatus, inspectionFinding: evaluated.inspectionFinding };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const errorCode = err.code || 'AI_EXECUTION_ERROR';
    const isTimeout = errorCode === 'AI_TIMEOUT';

    await db.$transaction(async (tx) => {
      await tx.validationAttempt.update({
        where: { id: attemptRecord.id },
        data: {
          status: isTimeout ? 'TIMEOUT' : 'FAILED',
          errorCode,
          errorMessage: err.message,
          latencyMs,
          completedAt: new Date()
        }
      });

      await tx.inspectionEvidence.update({
        where: { id: evidence.id },
        data: {
          validationStatus: 'AI_ERROR',
          inspectionFinding: 'UNABLE_TO_ASSESS',
          rejectionReason: err.message || 'Layanan AI gagal memvalidasi foto.',
          retakeInstructions: ['Sistem AI mengalami gangguan sementara. Silakan tekan Coba Validasi Ulang atau ambil ulang foto.'],
          retryCount: Math.max(0, attemptNumber - 1)
        }
      });
    });

    if (sessionProgressUpdater) {
      await sessionProgressUpdater(evidence.sessionId, db);
    }

    return { success: false, evidenceStatus: 'AI_ERROR', errorCode, error: err.message };
  }
}

/**
 * Inisialisasi queue/worker BullMQ jika Redis tersedia.
 */
async function initBullMqIfAvailable() {
  if (bullQueue && bullWorker) return true;
  const redisReady = await checkRedisReady();
  if (!redisReady || !process.env.REDIS_URL) return false;

  bullConnection = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: null });
  bullQueue = new Queue(QUEUE_NAME, {
    connection: bullConnection,
    defaultJobOptions: {
      attempts: DEFAULT_MAX_RETRIES,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: 200,
      removeOnFail: 200
    }
  });

  bullWorker = new Worker(
    QUEUE_NAME,
    async (job) => {
      const attemptNo = (job.attemptsMade || 0) + 1;
      const result = await Promise.race([
        processValidationJob({ evidenceId: job.data.evidenceId, attemptNumber: attemptNo, jobId: job.id, queueMode: 'redis' }),
        new Promise((_, reject) => {
          const timeoutErr = new Error('Worker AI validation timeout');
          timeoutErr.code = 'AI_TIMEOUT';
          setTimeout(() => reject(timeoutErr), DEFAULT_JOB_TIMEOUT_MS);
        })
      ]);
      if (result && result.evidenceStatus === 'AI_ERROR' && attemptNo < (job.opts?.attempts || DEFAULT_MAX_RETRIES)) {
        const retryErr = new Error(result.error || 'AI_ERROR triggering exponential backoff retry');
        retryErr.code = result.errorCode || 'AI_RETRY';
        throw retryErr;
      }
      return result;
    },
    {
      connection: new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: null }),
      concurrency: DEFAULT_CONCURRENCY
    }
  );

  bullWorker.on('failed', (job, err) => {
    logger.warn(`[DIIS QUEUE] Job ${job?.id} failed attempt ${job?.attemptsMade}: ${err.message}`);
  });

  return true;
}

/**
 * Menjadwalkan validasi AI asynchronous dengan bounded retry + exponential backoff.
 * Jika mode strict_redis aktif dan Redis offline -> langsung set AI_ERROR aman (tidak pernah VALID!).
 */
async function enqueueEvidenceValidation(evidenceId, { attemptNumber = 1, maxRetries = DEFAULT_MAX_RETRIES, immediateInTest = false } = {}) {
  const queueModeSetting = process.env.DIIS_QUEUE_MODE || 'auto';

  const useBullMq = await initBullMqIfAvailable();
  if (useBullMq && bullQueue) {
    const jobId = `evidence_${evidenceId}_a_${attemptNumber}`;
    await bullQueue.add(
      'validate-evidence',
      { evidenceId, attemptNumber },
      { jobId, attempts: maxRetries, backoff: { type: 'exponential', delay: 2000 } }
    );
    return { queued: true, queueMode: 'redis', jobId };
  }

  if (queueModeSetting === 'strict_redis') {
    await prisma.inspectionEvidence.update({
      where: { id: evidenceId },
      data: {
        validationStatus: 'AI_ERROR',
        inspectionFinding: 'UNABLE_TO_ASSESS',
        rejectionReason: 'Layanan antrean Redis tidak tersedia untuk memvalidasi foto.'
      }
    }).catch(() => {});
    if (sessionProgressUpdater) {
      const ev = await prisma.inspectionEvidence.findUnique({ where: { id: evidenceId }, select: { sessionId: true } });
      if (ev?.sessionId) await sessionProgressUpdater(ev.sessionId);
    }
    return { queued: false, queueMode: 'strict_redis_unavailable', evidenceStatus: 'AI_ERROR' };
  }

  // Fallback async non-blocking (aman saat Redis tidak aktif di dev/test)
  const runWithBoundedRetry = async () => {
    const autoRuns = (immediateInTest || attemptNumber > 1) ? 1 : Math.min(2, maxRetries);
    let curAttempt = attemptNumber;
    for (let i = 0; i < autoRuns; i++) {
      if (isShuttingDown) break;
      const res = await processValidationJob({
        evidenceId,
        attemptNumber: curAttempt,
        jobId: `inline_${evidenceId}_${curAttempt}`,
        queueMode: 'inline'
      });
      if (!res || res.skipped || res.evidenceStatus !== 'AI_ERROR') {
        return res;
      }
      if (i < autoRuns - 1) {
        const delay = process.env.NODE_ENV === 'test' ? 10 : Math.min(8000, 1000 * Math.pow(2, i));
        await new Promise(r => setTimeout(r, delay));
        curAttempt++;
      }
    }
    return null;
  };

  if (immediateInTest || process.env.DIIS_SYNC_IN_TEST === 'true') {
    await runWithBoundedRetry();
    return { queued: true, queueMode: 'inline_sync' };
  }

  const promise = new Promise((resolve) => {
    const t = setImmediate(async () => {
      try {
        await runWithBoundedRetry();
      } catch (err) {
        logger.error(`[DIIS INLINE QUEUE] Error: ${err.message}`);
      } finally {
        activeInlineTasks.delete(promise);
        resolve();
      }
    });
    if (t && t.unref) t.unref();
  });
  activeInlineTasks.add(promise);
  return { queued: true, queueMode: 'inline' };
}

async function closeQueue() {
  isShuttingDown = true;
  if (bullWorker) {
    await bullWorker.close().catch(() => {});
    bullWorker = null;
  }
  if (bullQueue) {
    await bullQueue.close().catch(() => {});
    bullQueue = null;
  }
  if (bullConnection) {
    await bullConnection.quit().catch(() => {});
    bullConnection = null;
  }
  await Promise.all(Array.from(activeInlineTasks)).catch(() => {});
  isShuttingDown = false;
}

module.exports = {
  QUEUE_NAME,
  DEFAULT_MAX_RETRIES,
  checkRedisReady,
  processValidationJob,
  enqueueEvidenceValidation,
  registerSessionProgressUpdater,
  closeQueue
};
