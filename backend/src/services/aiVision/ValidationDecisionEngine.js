/**
 * ValidationDecisionEngine — Penentu Keputusan Otoritatif Backend (Server-Side)
 *
 * Memvalidasi output AI secara ketat, memisahkan:
 * - evidenceStatus: VALID | INVALID | INCOMPLETE | BLUR | UNCERTAIN | AI_ERROR
 * - inspectionFinding: PASS | FAIL | UNABLE_TO_ASSESS
 *
 * Tidak pernah mempercayai keputusan AI mentah tanpa evaluasi ulang setiap kriteria wajib.
 */

const ALLOWED_EVIDENCE_STATUSES = ['VALID', 'INVALID', 'INCOMPLETE', 'BLUR', 'UNCERTAIN', 'AI_ERROR'];
const ALLOWED_FINDINGS = ['PASS', 'FAIL', 'UNABLE_TO_ASSESS'];

function normalizeTextForMatch(val) {
  if (val === null || val === undefined) return '';
  return String(val).replace(/[^a-zA-Z0-9]/g, '').toUpperCase().trim();
}

/**
 * Mengambil nilai lapangan kendaraan untuk DATABASE_MATCH (misal "vehicle.noPolisi", "vehicle.sealNumber").
 */
function resolveMatchFieldValue(matchField, vehicleContext = {}) {
  if (!matchField) return null;
  const cleanField = String(matchField).replace(/^vehicle\./i, '').trim();
  const allowedFields = ['noPolisi', 'sealNumber', 'barcode', 'jenisKendaraan', 'brand'];
  if (!allowedFields.includes(cleanField)) return null;
  return vehicleContext[cleanField] ?? null;
}

/**
 * Mengevaluasi respons AI terhadap kriteria admin & menghasilkan keputusan otoritatif backend.
 */
function evaluateAiResponse(rawAiOutput, { criteria = [], vehicleContext = {}, maxRetries = 3, currentRetryCount = 0 } = {}) {
  if (!rawAiOutput || typeof rawAiOutput !== 'object') {
    return {
      evidenceStatus: 'AI_ERROR',
      inspectionFinding: 'UNABLE_TO_ASSESS',
      confidence: 0,
      checks: [],
      damageDetections: [],
      rejectionReason: 'Output AI tidak valid atau kosong.',
      retakeInstructions: ['Sistem AI mengalami kendala memproses foto. Silakan coba ulangi pemeriksaan AI.'],
      retryExhausted: currentRetryCount >= maxRetries,
      provider: rawAiOutput?.provider || 'unknown',
      model: rawAiOutput?.model || 'unknown'
    };
  }

  const provider = rawAiOutput.provider || 'configured-provider';
  const model = rawAiOutput.model || 'configured-model';
  const globalConfidence = typeof rawAiOutput.confidence === 'number'
    ? Math.max(0, Math.min(1, rawAiOutput.confidence))
    : 0;

  const imageQuality = rawAiOutput.imageQuality || {};
  const requiredViewStatus = rawAiOutput.requiredViewStatus || { satisfied: true, missingParts: [] };
  const rawChecks = Array.isArray(rawAiOutput.checks) ? rawAiOutput.checks : [];
  const damageDetections = Array.isArray(rawAiOutput.damageDetections) ? rawAiOutput.damageDetections : [];

  const retakeInstructions = Array.isArray(rawAiOutput.retakeInstructions)
    ? [...rawAiOutput.retakeInstructions.filter(Boolean)]
    : [];

  // 1. Cek kualitas foto lebih dulu (BLUR / Gelap / Resolusi rendah / Tertutup / Terpotong)
  if (imageQuality.isBlurry === true || rawAiOutput.evidenceStatus === 'BLUR') {
    const reason = rawAiOutput.rejectionReason || imageQuality.summary || 'Foto terlihat buram atau tidak fokus.';
    if (retakeInstructions.length === 0) {
      retakeInstructions.push('Pastikan kamera fokus dan tangan stabil, lalu ambil ulang foto.');
    }
    return {
      evidenceStatus: 'BLUR',
      inspectionFinding: 'UNABLE_TO_ASSESS',
      confidence: globalConfidence,
      imageQuality,
      recognizedObjects: rawAiOutput.recognizedObjects || [],
      requiredViewStatus,
      checks: [],
      damageDetections: [],
      rejectionReason: reason,
      retakeInstructions,
      retryExhausted: currentRetryCount >= maxRetries,
      provider,
      model
    };
  }

  if (imageQuality.isDarkOrOverexposed === true || imageQuality.isLowResolution === true || imageQuality.isOccluded === true) {
    const reason = rawAiOutput.rejectionReason || imageQuality.summary || 'Pencahayaan, resolusi, atau kejernihan foto tidak memenuhi standar.';
    if (retakeInstructions.length === 0) {
      retakeInstructions.push('Aktifkan senter/pencahayaan cukup dan pastikan objek tidak terhalang benda lain.');
    }
    return {
      evidenceStatus: 'INVALID',
      inspectionFinding: 'UNABLE_TO_ASSESS',
      confidence: globalConfidence,
      imageQuality,
      recognizedObjects: rawAiOutput.recognizedObjects || [],
      requiredViewStatus,
      checks: [],
      damageDetections: [],
      rejectionReason: reason,
      retakeInstructions,
      retryExhausted: currentRetryCount >= maxRetries,
      provider,
      model
    };
  }

  // 2. Cek salah objek / tidak relevan (INVALID)
  if (rawAiOutput.evidenceStatus === 'INVALID') {
    const reason = rawAiOutput.rejectionReason || 'Objek pada foto tidak sesuai dengan item pemeriksaan yang diminta.';
    if (retakeInstructions.length === 0) {
      retakeInstructions.push('Arahkan kamera tepat ke objek pemeriksaan sesuai instruksi checklist.');
    }
    return {
      evidenceStatus: 'INVALID',
      inspectionFinding: 'UNABLE_TO_ASSESS',
      confidence: globalConfidence,
      imageQuality,
      recognizedObjects: rawAiOutput.recognizedObjects || [],
      requiredViewStatus,
      checks: [],
      damageDetections: [],
      rejectionReason: reason,
      retakeInstructions,
      retryExhausted: currentRetryCount >= maxRetries,
      provider,
      model
    };
  }

  // 3. Cek kelengkapan sudut / bagian wajib (INCOMPLETE)
  if (
    rawAiOutput.evidenceStatus === 'INCOMPLETE' ||
    imageQuality.isCropped === true ||
    requiredViewStatus.satisfied === false
  ) {
    const missing = Array.isArray(requiredViewStatus.missingParts) && requiredViewStatus.missingParts.length > 0
      ? requiredViewStatus.missingParts.join(', ')
      : null;
    const reason = rawAiOutput.rejectionReason || (missing
      ? `Bagian/sudut wajib belum terlihat lengkap: ${missing}.`
      : 'Sudut pengambilan foto belum lengkap atau objek terpotong.');
    if (retakeInstructions.length === 0) {
      retakeInstructions.push(missing
        ? `Mundurkan jarak kamera agar bagian berikut terlihat utuh: ${missing}.`
        : 'Ambil foto dengan seluruh bagian yang diminta terlihat penuh.');
    }
    return {
      evidenceStatus: 'INCOMPLETE',
      inspectionFinding: 'UNABLE_TO_ASSESS',
      confidence: globalConfidence,
      imageQuality,
      recognizedObjects: rawAiOutput.recognizedObjects || [],
      requiredViewStatus,
      checks: [],
      damageDetections: [],
      rejectionReason: reason,
      retakeInstructions,
      retryExhausted: currentRetryCount >= maxRetries,
      provider,
      model
    };
  }

  // 4. Evaluasi seluruh kriteria wajib admin secara deterministik di backend
  const activeCriteria = criteria.filter(c => c.isActive !== false && !c.isArchived);
  const evaluatedChecks = [];
  let hasUncertainRequired = false;
  let hasFailedCriterion = false;

  for (const criterion of activeCriteria) {
    const matched = rawChecks.find(rc => rc.criterionId === criterion.id) || {};
    const threshold = Number(criterion.confidenceThreshold || 0.75);
    const critConfidence = typeof matched.confidence === 'number'
      ? Math.max(0, Math.min(1, matched.confidence))
      : globalConfidence;

    let critStatus = ALLOWED_FINDINGS.includes(matched.status) ? matched.status : 'UNABLE_TO_ASSESS';
    let reason = matched.reason || 'Evaluasi kriteria tidak tersedia dari AI.';

    // Penegakan tipe MEASUREMENT: foto biasa tidak boleh mengklaim PASS untuk parameter sensor/tekanan
    if (criterion.validationType === 'MEASUREMENT') {
      critStatus = 'UNABLE_TO_ASSESS';
      reason = matched.reason || 'Parameter MEASUREMENT membutuhkan alat ukur/sensor fisik dan tidak dapat diverifikasi hanya melalui foto.';
    }

    // Penegakan tipe DATABASE_MATCH secara deterministik oleh backend
    if (criterion.validationType === 'DATABASE_MATCH') {
      const targetExpected = criterion.expectedValue || resolveMatchFieldValue(criterion.matchField, vehicleContext);
      if (targetExpected) {
        const observedNorm = normalizeTextForMatch(matched.observedText || '');
        const expectedNorm = normalizeTextForMatch(targetExpected);
        if (!observedNorm) {
          critStatus = 'UNABLE_TO_ASSESS';
          reason = `Teks/nomor referensi untuk pencocokan (${targetExpected}) tidak terbaca jelas pada foto.`;
        } else if (observedNorm === expectedNorm || observedNorm.includes(expectedNorm)) {
          critStatus = 'PASS';
          reason = `Hasil pembacaan "${matched.observedText}" cocok dengan data resmi (${targetExpected}).`;
        } else {
          critStatus = 'FAIL';
          reason = `Hasil pembacaan "${matched.observedText}" tidak cocok dengan data kendaraan (${targetExpected}).`;
        }
      }
    }

    // Jika kriteria wajib memiliki confidence di bawah ambang batas terkalibrasi (kecuali kerusakan jelas yg sudah FAIL dengan alasan)
    if (criterion.isRequired !== false && critConfidence < threshold && critStatus === 'PASS') {
      critStatus = 'UNABLE_TO_ASSESS';
      reason = `Tingkat keyakinan AI (${(critConfidence * 100).toFixed(0)}%) di bawah ambang minimum (${(threshold * 100).toFixed(0)}%).`;
    }

    if (criterion.isRequired !== false && critStatus === 'UNABLE_TO_ASSESS' && criterion.validationType !== 'MEASUREMENT') {
      hasUncertainRequired = true;
    }

    if (critStatus === 'FAIL') {
      hasFailedCriterion = true;
    }

    evaluatedChecks.push({
      criterionId: criterion.id,
      criterionName: criterion.name,
      validationType: criterion.validationType || 'VISUAL',
      isRequired: criterion.isRequired !== false,
      status: critStatus,
      confidence: critConfidence,
      observedText: matched.observedText || null,
      reason
    });
  }

  // 5. Jika AI tidak bisa menilai kriteria wajib -> UNCERTAIN (butuh retake, tidak diterima sebagai VALID)
  if (rawAiOutput.evidenceStatus === 'UNCERTAIN' || hasUncertainRequired) {
    const uncertainCheck = evaluatedChecks.find(c => c.status === 'UNABLE_TO_ASSESS' && c.validationType !== 'MEASUREMENT');
    const reason = rawAiOutput.rejectionReason || uncertainCheck?.reason || 'AI tidak dapat memastikan objek atau kriteria wajib secara akurat.';
    if (retakeInstructions.length === 0) {
      retakeInstructions.push('Ambil ulang foto lebih dekat dan jelas pada area pemeriksaan.');
    }
    return {
      evidenceStatus: 'UNCERTAIN',
      inspectionFinding: 'UNABLE_TO_ASSESS',
      confidence: globalConfidence,
      imageQuality,
      recognizedObjects: rawAiOutput.recognizedObjects || [],
      requiredViewStatus,
      checks: evaluatedChecks,
      damageDetections,
      rejectionReason: reason,
      retakeInstructions,
      retryExhausted: currentRetryCount >= maxRetries,
      provider,
      model
    };
  }

  // 6. Bukti Foto VALID! Tentukan Inspection Finding (PASS atau FAIL) secara terpisah.
  // Ingat aturan wajib: Foto yang jelas menunjukkan kerusakan kendaraan TETAP VALID sebagai bukti,
  // namun inspectionFinding menjadi FAIL sehingga otomatis tercatat temuan/Issue!
  const hasVisibleDamage = damageDetections.some(d => (d.confidence === undefined || d.confidence >= 0.6));
  let finalFinding = 'PASS';
  if (rawAiOutput.inspectionFinding === 'FAIL' || hasFailedCriterion || hasVisibleDamage) {
    finalFinding = 'FAIL';
  } else if (rawAiOutput.inspectionFinding === 'UNABLE_TO_ASSESS' && evaluatedChecks.length === 0) {
    finalFinding = 'UNABLE_TO_ASSESS';
  }

  return {
    evidenceStatus: 'VALID',
    inspectionFinding: ALLOWED_FINDINGS.includes(finalFinding) ? finalFinding : 'PASS',
    confidence: globalConfidence,
    imageQuality,
    recognizedObjects: rawAiOutput.recognizedObjects || [],
    requiredViewStatus,
    checks: evaluatedChecks,
    damageDetections,
    rejectionReason: null,
    retakeInstructions: [],
    retryExhausted: false,
    provider,
    model
  };
}

module.exports = {
  ALLOWED_EVIDENCE_STATUSES,
  ALLOWED_FINDINGS,
  normalizeTextForMatch,
  resolveMatchFieldValue,
  evaluateAiResponse
};
