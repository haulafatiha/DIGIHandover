const fs = require('fs');
const defaultPrisma = require('../config/prisma');
const { resolveSafeEvidencePath } = require('../middleware/evidenceUpload');
const { getActiveProvider } = require('./aiVision/aiProviderRegistry');

function normalizeAngleLabel(angle) {
  return String(angle || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase().trim();
}

/**
 * Membandingkan dua foto bukti (Before & After) kendaraan untuk bagian & sudut yang sama.
 * Menolak secara eksplisit jika sudut tidak sepadan atau provider tidak tersedia.
 */
async function compareBeforeAndAfterEvidence(beforeEvidenceId, afterEvidenceId, actorId = null, deps = {}) {
  const db = deps.prisma || defaultPrisma;
  const provider = deps.provider || getActiveProvider();

  const [beforeEv, afterEv] = await Promise.all([
    db.inspectionEvidence.findUnique({ where: { id: beforeEvidenceId } }),
    db.inspectionEvidence.findUnique({ where: { id: afterEvidenceId } })
  ]);

  if (!beforeEv || !afterEv) {
    const err = new Error('Salah satu atau kedua bukti foto tidak ditemukan.');
    err.statusCode = 404;
    throw err;
  }

  if (beforeEv.vehicleId !== afterEv.vehicleId) {
    const err = new Error('Perbandingan hanya dapat dilakukan pada kendaraan yang sama.');
    err.statusCode = 400;
    throw err;
  }

  // Cek kecocokan sudut/bagian terlebih dahulu secara deterministik di backend
  const angleA = normalizeAngleLabel(beforeEv.angle || beforeEv.partName);
  const angleB = normalizeAngleLabel(afterEv.angle || afterEv.partName);
  if (angleA && angleB && angleA !== angleB) {
    return db.beforeAfterComparison.create({
      data: {
        vehicleId: afterEv.vehicleId,
        noPolisi: afterEv.noPolisi,
        partName: afterEv.partName,
        angle: afterEv.angle,
        beforeEvidenceId: beforeEv.id,
        afterEvidenceId: afterEv.id,
        beforeHandoverId: beforeEv.handoverId,
        afterHandoverId: afterEv.handoverId,
        comparable: false,
        incompatibilityReason: `Sudut foto tidak sepadan (${beforeEv.angle || beforeEv.partName} vs ${afterEv.angle || afterEv.partName}). Tidak dapat dibandingkan.`,
        changesDetected: false,
        changeSummary: 'Foto memiliki sudut atau bagian yang berbeda sehingga tidak dapat dibandingkan.',
        createdById: actorId
      }
    });
  }

  const providerStatus = provider.getStatus();
  if (!providerStatus.available) {
    const err = new Error(providerStatus.reason || 'Provider AI Vision belum tersedia untuk perbandingan Before & After.');
    err.statusCode = 503;
    err.code = 'AI_PROVIDER_UNAVAILABLE';
    throw err;
  }

  const pathA = resolveSafeEvidencePath(beforeEv.originalFileKey);
  const pathB = resolveSafeEvidencePath(afterEv.originalFileKey);
  if (!pathA || !pathB || !fs.existsSync(pathA) || !fs.existsSync(pathB)) {
    const err = new Error('File foto bukti fisik tidak tersedia di penyimpanan privat.');
    err.statusCode = 404;
    throw err;
  }

  const [beforeBuffer, afterBuffer] = await Promise.all([
    fs.promises.readFile(pathA),
    fs.promises.readFile(pathB)
  ]);

  const aiComparison = await provider.compareBeforeAfter({
    beforeBuffer,
    beforeMimeType: beforeEv.originalMimeType || beforeEv.mimeType,
    afterBuffer,
    afterMimeType: afterEv.originalMimeType || afterEv.mimeType,
    partName: afterEv.partName,
    expectedAngle: afterEv.angle || afterEv.partName
  });

  return db.beforeAfterComparison.create({
    data: {
      vehicleId: afterEv.vehicleId,
      noPolisi: afterEv.noPolisi,
      partName: afterEv.partName,
      angle: afterEv.angle || beforeEv.angle,
      beforeEvidenceId: beforeEv.id,
      afterEvidenceId: afterEv.id,
      beforeHandoverId: beforeEv.handoverId,
      afterHandoverId: afterEv.handoverId,
      comparable: Boolean(aiComparison.comparable),
      incompatibilityReason: aiComparison.incompatibilityReason || null,
      changesDetected: Boolean(aiComparison.comparable && aiComparison.changesDetected),
      changeSummary: aiComparison.changeSummary || null,
      visualDiffDetails: aiComparison.visualDiffDetails || [],
      confidence: typeof aiComparison.confidence === 'number' ? aiComparison.confidence : null,
      provider: aiComparison.provider || providerStatus.provider,
      model: aiComparison.model || providerStatus.model,
      createdById: actorId
    }
  });
}

module.exports = {
  compareBeforeAndAfterEvidence,
  normalizeAngleLabel
};
