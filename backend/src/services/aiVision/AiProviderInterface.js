/**
 * AiProviderInterface — Abstraksi vendor-independent untuk AI Vision pada DIIS.
 *
 * Tidak bergantung pada satu vendor AI secara langsung.
 * Credential dan nama model selalu dikonfigurasi via environment variable backend.
 * Jangan pernah menganggap provider tersedia jika credential belum terverifikasi.
 */

class BaseAiVisionProvider {
  constructor(config = {}) {
    this.providerName = config.providerName || 'unconfigured';
    this.modelName = config.modelName || 'unconfigured';
  }

  /**
   * Memeriksa kesiapan provider secara jujur.
   * @returns {{ configured: boolean, available: boolean, provider: string, model: string, reason: string | null }}
   */
  getStatus() {
    return {
      configured: false,
      available: false,
      provider: this.providerName,
      model: this.modelName,
      reason: 'Provider AI Vision belum dikonfigurasi'
    };
  }

  /**
   * Menganalisis bukti foto inspeksi sesuai konfigurasi checklist admin.
   * @param {object} _input - { imageBuffer, mimeType, itemConfig, photoRequirement, criteria, vehicleContext }
   * @returns {Promise<object>}
   */
  async analyzeEvidence(_input) {
    const err = new Error('AI Vision provider belum dikonfigurasi.');
    err.code = 'AI_PROVIDER_NOT_CONFIGURED';
    throw err;
  }

  /**
   * Smart Checklist Generator: menyusun draft kriteria & instruksi foto.
   */
  async generateChecklistDraft(_input) {
    const err = new Error('AI Provider belum dikonfigurasi untuk Smart Checklist Generator.');
    err.code = 'AI_PROVIDER_NOT_CONFIGURED';
    throw err;
  }

  /**
   * Before/After Visual Comparison: membandingkan dua foto sudut sepadan.
   */
  async compareBeforeAfter(_input) {
    const err = new Error('AI Provider belum dikonfigurasi untuk perbandingan visual.');
    err.code = 'AI_PROVIDER_NOT_CONFIGURED';
    throw err;
  }
}

/**
 * Membangun instruksi AI secara dinamis dari database (item, photoRequirement, criteria).
 * Tidak ada prompt hardcoded per item checklist!
 */
function buildDynamicAnalysisPrompt({ itemConfig, photoRequirement, criteria = [], vehicleContext = {}, sessionItem = null }) {
  const criteriaList = criteria.map((c, idx) => ({
    index: idx + 1,
    criterionId: c.id,
    name: c.name,
    description: c.description || '',
    validationType: c.validationType || 'VISUAL',
    photoInstruction: c.photoInstruction || '',
    requiredObjects: Array.isArray(c.requiredObjects) ? c.requiredObjects : [],
    requiredVisibleParts: Array.isArray(c.requiredVisibleParts) ? c.requiredVisibleParts : [],
    qualityStandards: c.qualityStandards || {},
    ocrRules: c.ocrRules || null,
    matchField: c.matchField || null,
    expectedValue: c.expectedValue || null,
    isRequired: Boolean(c.isRequired),
    confidenceThreshold: Number(c.confidenceThreshold || 0.75)
  }));

  const reportedCondition = sessionItem?.isGood === true
    ? 'NORMAL_BAIK'
    : (sessionItem?.isGood === false ? 'RUSAK_ATAU_TIDAK_MEMBAWA' : 'BELUM_DIPILIH');

  return [
    'Anda adalah mesin inspeksi visual kendaraan tangki BBM Pertamina (DIIS - DIGIHandover Intelligent Inspection System).',
    'ATURAN KETAT:',
    '1. Evaluasi HANYA berdasarkan konfigurasi item, persyaratan foto, dan kriteria admin di bawah ini. JANGAN menciptakan standar pemeriksaan sendiri.',
    '2. PISAHKAN validitas bukti foto (evidenceStatus) dari kondisi kendaraan/kelengkapan (inspectionFinding):',
    '   - evidenceStatus: VALID | INVALID | INCOMPLETE | BLUR | UNCERTAIN',
    '   - inspectionFinding: PASS | FAIL | UNABLE_TO_ASSESS',
    '   - CONTOH KERUSAKAN: Jika foto menampilkan rem bocor/wiper patah dengan jelas, evidenceStatus HARUS "VALID" dan inspectionFinding HARUS "FAIL". Jangan pernah menolak foto hanya karena objeknya rusak.',
    '   - CONTOH TIDAK MEMBAWA / TIDAK TERPASANG: Jika kondisi dilaporkan tidak membawa/kosong/tidak memakai APD dan foto dengan jelas memperlihatkan area penyimpanan kosong atau kondisi aktual petugas/kendaraan (bukan foto buram/asal), evidenceStatus HARUS "VALID" dan inspectionFinding HARUS "FAIL".',
    '3. Kriteria bertipe MEASUREMENT (seperti tekanan ban, suhu mesin, ketebalan miliampere tanpa alat ukur di layar) TIDAK BOLEH diklaim dapat diukur dari foto biasa -> beri status "UNABLE_TO_ASSESS".',
    '4. Jika melakukan OCR, tuliskan teks yang terbaca persis pada field "observedText".',
    '5. Laporkan indikasi kerusakan visual (goresan, penyok, retakan, kebocoran tampak, lampu pecah, ban rusak) sebagai observasi visual, bukan diagnosis mekanis final.',
    '',
    `KONFIGURASI ITEM: ${JSON.stringify({
      name: itemConfig?.name,
      category: itemConfig?.category,
      severity: itemConfig?.severity,
      instruction: itemConfig?.instruction || '',
      itemKind: itemConfig?.itemKind || 'CHECKLIST_ITEM',
      reportedCondition
    })}`,
    `PERSYARATAN FOTO: ${JSON.stringify(photoRequirement || {})}`,
    `KONTEKS KENDARAAN (UNTUK REFERENSI PENCOCOKAN): ${JSON.stringify({
      noPolisi: vehicleContext?.noPolisi || null,
      jenisKendaraan: vehicleContext?.jenisKendaraan || null,
      sealNumber: vehicleContext?.sealNumber || null
    })}`,
    `DAFTAR KRITERIA ADMIN: ${JSON.stringify(criteriaList)}`,
    '',
    'BALAS HANYA DALAM FORMAT JSON VALID (tanpa markdown fence tambahan) sesuai struktur:',
    JSON.stringify({
      evidenceStatus: 'VALID | INVALID | INCOMPLETE | BLUR | UNCERTAIN',
      inspectionFinding: 'PASS | FAIL | UNABLE_TO_ASSESS',
      confidence: 0.92,
      imageQuality: {
        isBlurry: false,
        isDarkOrOverexposed: false,
        isLowResolution: false,
        isCropped: false,
        isOccluded: false,
        summary: 'Foto fokus dan pencahayaan cukup'
      },
      recognizedObjects: ['nama objek terlihat'],
      requiredViewStatus: {
        satisfied: true,
        missingParts: []
      },
      checks: [
        {
          criterionId: 'id-kriteria',
          status: 'PASS | FAIL | UNABLE_TO_ASSESS',
          confidence: 0.9,
          observedText: null,
          reason: 'Alasan terukur berdasarkan foto'
        }
      ],
      damageDetections: [
        {
          object: 'Dinding Ban',
          damageType: 'RETAKAN',
          visualLocation: 'Sisi luar kanan',
          confidence: 0.91,
          description: 'Terlihat retakan permukaan yang jelas'
        }
      ],
      rejectionReason: null,
      retakeInstructions: []
    })
  ].join('\n');
}

module.exports = {
  BaseAiVisionProvider,
  buildDynamicAnalysisPrompt
};
