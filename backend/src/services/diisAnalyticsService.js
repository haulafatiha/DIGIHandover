const defaultPrisma = require('../config/prisma');

/**
 * Mengambil analitik AI Vision aktual dari database tanpa angka dummy.
 * Mendukung filter periode (days=7|30|90) dan kendaraan (noPolisi).
 */
async function getAiInspectionAnalytics({ days = 30, noPolisi = null } = {}, db = defaultPrisma) {
  const periodDays = Math.max(1, Math.min(365, Number(days) || 30));
  const now = new Date();
  const currentStart = new Date(now.getTime() - periodDays * 24 * 60 * 60 * 1000);
  const prevStart = new Date(currentStart.getTime() - periodDays * 24 * 60 * 60 * 1000);

  const baseWhere = {
    createdAt: { gte: currentStart },
    ...(noPolisi ? { noPolisi } : {})
  };
  const prevWhere = {
    createdAt: { gte: prevStart, lt: currentStart },
    ...(noPolisi ? { noPolisi } : {})
  };

  const [evidences, prevEvidences, validationResults, attempts] = await Promise.all([
    db.inspectionEvidence.findMany({
      where: baseWhere,
      include: {
        itemVersion: { select: { id: true, name: true, code: true, category: true } }
      }
    }),
    db.inspectionEvidence.findMany({
      where: prevWhere,
      select: { id: true, validationStatus: true, inspectionFinding: true }
    }),
    db.aiValidationResult.findMany({
      where: {
        createdAt: { gte: currentStart },
        ...(noPolisi ? { evidence: { noPolisi } } : {})
      },
      select: {
        evidenceStatus: true,
        inspectionFinding: true,
        latencyMs: true,
        criteriaChecks: true,
        rejectionReason: true
      }
    }),
    db.validationAttempt.findMany({
      where: {
        createdAt: { gte: currentStart },
        ...(noPolisi ? { evidence: { noPolisi } } : {})
      },
      select: { attemptNumber: true, status: true, latencyMs: true }
    })
  ]);

  const summarizeCounts = (list) => {
    const total = list.length;
    const valid = list.filter(e => e.validationStatus === 'VALID').length;
    const invalid = list.filter(e => ['INVALID', 'BLUR', 'INCOMPLETE', 'UNCERTAIN'].includes(e.validationStatus)).length;
    const retakeRequired = list.filter(e => ['INVALID', 'BLUR', 'INCOMPLETE', 'UNCERTAIN'].includes(e.validationStatus) || e.supersededByEvidenceId !== null).length;
    const aiError = list.filter(e => e.validationStatus === 'AI_ERROR').length;
    const processing = list.filter(e => e.validationStatus === 'PROCESSING' || e.validationStatus === 'PENDING').length;
    const findingFail = list.filter(e => e.inspectionFinding === 'FAIL').length;
    const decided = valid + invalid;
    const acceptanceRate = decided === 0 ? 0 : Math.round((valid / decided) * 100);
    return { total, valid, invalid, retakeRequired, aiError, processing, findingFail, acceptanceRate };
  };

  const currentSummary = summarizeCounts(evidences);
  const previousSummary = summarizeCounts(prevEvidences);

  // Rata-rata waktu validasi AI (ms)
  const latencies = validationResults.map(r => r.latencyMs).filter(v => typeof v === 'number' && v >= 0);
  const avgValidationLatencyMs = latencies.length === 0
    ? 0
    : Math.round(latencies.reduce((acc, v) => acc + v, 0) / latencies.length);

  // Total retry
  const totalRetries = attempts.filter(a => a.attemptNumber > 1).length;

  // Jenis kesalahan foto breakdown (INVALID, BLUR, INCOMPLETE, UNCERTAIN, AI_ERROR)
  const rejectionTypeMap = {};
  for (const ev of evidences) {
    if (['INVALID', 'BLUR', 'INCOMPLETE', 'UNCERTAIN', 'AI_ERROR'].includes(ev.validationStatus)) {
      rejectionTypeMap[ev.validationStatus] = (rejectionTypeMap[ev.validationStatus] || 0) + 1;
    }
  }

  // Checklist dengan tingkat penolakan tertinggi
  const itemStatsMap = new Map();
  for (const ev of evidences) {
    const key = ev.itemVersion?.name || ev.partName || ev.itemVersionId;
    if (!itemStatsMap.has(key)) {
      itemStatsMap.set(key, { itemName: key, category: ev.itemVersion?.category || 'A', total: 0, valid: 0, rejected: 0, aiError: 0, findingsFail: 0 });
    }
    const row = itemStatsMap.get(key);
    row.total++;
    if (ev.validationStatus === 'VALID') row.valid++;
    else if (ev.validationStatus === 'AI_ERROR') row.aiError++;
    else if (['INVALID', 'BLUR', 'INCOMPLETE', 'UNCERTAIN'].includes(ev.validationStatus)) row.rejected++;
    if (ev.inspectionFinding === 'FAIL') row.findingsFail++;
  }

  const itemStatistics = Array.from(itemStatsMap.values())
    .map(r => ({
      ...r,
      rejectionRate: r.total === 0 ? 0 : Math.round((r.rejected / r.total) * 100)
    }))
    .sort((a, b) => b.rejected - a.rejected || b.rejectionRate - a.rejectionRate);

  // Kriteria paling sering gagal
  const criterionFailMap = new Map();
  for (const vr of validationResults) {
    const checks = Array.isArray(vr.criteriaChecks) ? vr.criteriaChecks : [];
    for (const chk of checks) {
      if (chk.status === 'FAIL' || chk.status === 'UNABLE_TO_ASSESS') {
        const key = chk.criterionName || chk.criterionId || 'Kriteria';
        if (!criterionFailMap.has(key)) {
          criterionFailMap.set(key, { criterionName: key, validationType: chk.validationType || 'VISUAL', failCount: 0, unableCount: 0 });
        }
        const entry = criterionFailMap.get(key);
        if (chk.status === 'FAIL') entry.failCount++;
        else entry.unableCount++;
      }
    }
  }

  const topFailedCriteria = Array.from(criterionFailMap.values())
    .sort((a, b) => (b.failCount + b.unableCount) - (a.failCount + a.unableCount))
    .slice(0, 10);

  // Statistik inspeksi per kendaraan
  const vehicleMap = new Map();
  for (const ev of evidences) {
    const plate = ev.noPolisi || 'UNKNOWN';
    if (!vehicleMap.has(plate)) {
      vehicleMap.set(plate, { noPolisi: plate, totalPhotos: 0, valid: 0, rejected: 0, damageFindings: 0 });
    }
    const vRow = vehicleMap.get(plate);
    vRow.totalPhotos++;
    if (ev.validationStatus === 'VALID') vRow.valid++;
    if (['INVALID', 'BLUR', 'INCOMPLETE', 'UNCERTAIN'].includes(ev.validationStatus)) vRow.rejected++;
    if (ev.inspectionFinding === 'FAIL') vRow.damageFindings++;
  }

  return {
    periodDays,
    periodRange: {
      currentStart,
      currentEnd: now,
      previousStart: prevStart,
      previousEnd: currentStart
    },
    summary: {
      ...currentSummary,
      avgValidationLatencyMs,
      totalRetries
    },
    periodComparison: {
      current: currentSummary,
      previous: previousSummary,
      totalDelta: currentSummary.total - previousSummary.total,
      acceptanceRateDelta: currentSummary.acceptanceRate - previousSummary.acceptanceRate
    },
    rejectionByType: rejectionTypeMap,
    topRejectedItems: itemStatistics.slice(0, 10),
    topFailedCriteria,
    vehicleStatistics: Array.from(vehicleMap.values()).sort((a, b) => b.damageFindings - a.damageFindings || b.totalPhotos - a.totalPhotos)
  };
}

module.exports = {
  getAiInspectionAnalytics
};
