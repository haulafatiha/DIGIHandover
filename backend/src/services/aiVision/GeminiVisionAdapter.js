const { BaseAiVisionProvider, buildDynamicAnalysisPrompt } = require('./AiProviderInterface');

/**
 * Ekstrak JSON dari output model LLM dengan aman meskipun dibungkus markdown code fence.
 */
function parseStructuredJson(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    const err = new Error('Respons teks dari AI provider kosong.');
    err.code = 'AI_INVALID_RESPONSE';
    throw err;
  }

  let cleaned = rawText.trim();
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenceMatch && fenceMatch[1]) {
    cleaned = fenceMatch[1].trim();
  }

  try {
    return JSON.parse(cleaned);
  } catch (parseErr) {
    const startIdx = cleaned.indexOf('{');
    const endIdx = cleaned.lastIndexOf('}');
    if (startIdx !== -1 && endIdx > startIdx) {
      return JSON.parse(cleaned.slice(startIdx, endIdx + 1));
    }
    const err = new Error(`Gagal mem-parsing JSON terstruktur dari AI provider: ${parseErr.message}`);
    err.code = 'AI_INVALID_JSON';
    throw err;
  }
}

class GeminiVisionAdapter extends BaseAiVisionProvider {
  constructor(options = {}) {
    const modelName = options.model || process.env.GEMINI_MODEL || 'gemini-2.5-flash';
    super({
      providerName: 'gemini',
      modelName
    });
    this.apiKey = options.apiKey !== undefined ? options.apiKey : (process.env.GEMINI_API_KEY || '');
    this.baseUrl = options.baseUrl || process.env.GEMINI_API_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta';
    this.timeoutMs = Number(options.timeoutMs || process.env.AI_VISION_TIMEOUT_MS || 25000);
    this.fetchImpl = options.fetchImpl || global.fetch;
  }

  getStatus() {
    const hasKey = Boolean(this.apiKey && String(this.apiKey).trim().length > 10 && !String(this.apiKey).includes('REPLACE_WITH'));
    return {
      configured: hasKey,
      available: hasKey && typeof this.fetchImpl === 'function',
      provider: this.providerName,
      model: this.modelName,
      reason: hasKey ? null : 'GEMINI_API_KEY belum dikonfigurasi di environment backend.'
    };
  }

  async _callGemini(parts) {
    const status = this.getStatus();
    if (!status.available) {
      const err = new Error(status.reason || 'Gemini Vision provider tidak tersedia.');
      err.code = 'AI_PROVIDER_UNAVAILABLE';
      throw err;
    }

    const endpoint = `${this.baseUrl}/models/${encodeURIComponent(this.modelName)}:generateContent`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': this.apiKey
        },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json'
          }
        }),
        signal: controller.signal
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        const err = new Error(`Gemini API HTTP ${response.status}: ${errBody.slice(0, 300)}`);
        err.code = response.status === 429 ? 'AI_RATE_LIMITED' : 'AI_HTTP_ERROR';
        err.statusCode = response.status;
        throw err;
      }

      const payload = await response.json();
      const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
      const parsed = parseStructuredJson(rawText);

      return {
        parsed,
        rawPayload: {
          modelVersion: payload?.modelVersion || this.modelName,
          usageMetadata: payload?.usageMetadata || null
        }
      };
    } catch (err) {
      if (err.name === 'AbortError') {
        const timeoutErr = new Error(`Permintaan ke Gemini Vision timeout setelah ${this.timeoutMs}ms.`);
        timeoutErr.code = 'AI_TIMEOUT';
        throw timeoutErr;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async analyzeEvidence(input) {
    const prompt = buildDynamicAnalysisPrompt(input);
    const base64Image = Buffer.from(input.imageBuffer).toString('base64');
    const mimeType = input.mimeType || 'image/webp';

    const startedAt = Date.now();
    const { parsed, rawPayload } = await this._callGemini([
      { text: prompt },
      { inlineData: { mimeType, data: base64Image } }
    ]);

    return {
      ...parsed,
      provider: this.providerName,
      model: this.modelName,
      latencyMs: Date.now() - startedAt,
      rawMeta: rawPayload
    };
  }

  async generateChecklistDraft({ prompt, category, severity, appliesToType, vehicleType }) {
    const sysPrompt = [
      'Anda adalah asisten perancang standar inspeksi kendaraan BBM Pertamina (DIIS Smart Checklist Generator).',
      'Buat struktur JSON draft aturan checklist dari deskripsi admin.',
      'Jangan mengklaim foto dapat mengukur parameter sensor mekanis/tekanan internal; gunakan validationType: "VISUAL", "OCR", "DATABASE_MATCH", atau "MEASUREMENT" secara jujur.',
      `Permintaan Admin: "${prompt}"`,
      `Kategori: ${category || 'A'}, Severity default: ${severity || 'Major'}, Berlaku: ${appliesToType || 'ALL'}, Jenis Kendaraan: ${vehicleType || 'Umum'}`,
      'Balas HANYA JSON dengan struktur:',
      JSON.stringify({
        itemName: 'Nama item singkat & jelas',
        description: 'Deskripsi tujuan pemeriksaan',
        instruction: 'Instruksi pemeriksaan untuk AMT',
        category: category || 'A',
        severity: severity || 'Major',
        photoRequirements: [
          {
            label: 'Label foto wajib',
            requiredAngle: 'Sudut pengambilan foto',
            instruction: 'Petunjuk cara memfoto agar jelas',
            minPhotos: 1,
            maxPhotos: 1,
            cameraOnly: true,
            isRequired: true
          }
        ],
        criteria: [
          {
            name: 'Nama kriteria',
            description: 'Penjelasan kriteria',
            validationType: 'VISUAL',
            photoInstruction: 'Fokus kamera yang diminta',
            requiredObjects: ['objek1'],
            requiredVisibleParts: ['bagian1'],
            qualityStandards: { minSharpness: 0.65, minBrightness: 0.4, requireFullObject: true },
            ocrRules: null,
            matchField: null,
            isRequired: true,
            confidenceThreshold: 0.75
          }
        ]
      })
    ].join('\n');

    const { parsed } = await this._callGemini([{ text: sysPrompt }]);
    return {
      ...parsed,
      provider: this.providerName,
      model: this.modelName
    };
  }

  async compareBeforeAfter({ beforeBuffer, beforeMimeType, afterBuffer, afterMimeType, partName, expectedAngle }) {
    const prompt = [
      'Anda adalah evaluator perbandingan visual Before & After kendaraan tangki Pertamina.',
      `Bagian kendaraan: ${partName || 'Umum'} | Sudut wajib: ${expectedAngle || 'Sesuai'}`,
      'ATURAN WAJIB:',
      '1. Pertama, periksa apakah sudut foto BEFORE dan AFTER sepadan dan dapat dibandingkan.',
      '2. Jika sudut jauh berbeda, terlalu gelap, atau objek berbeda -> set "comparable": false dan jelaskan alasannya pada "incompatibilityReason".',
      '3. JANGAN menyatakan ada kerusakan baru hanya karena perbedaan pencahayaan, bayangan, atau perspektif kecil.',
      'Balas HANYA JSON dengan struktur:',
      JSON.stringify({
        comparable: true,
        incompatibilityReason: null,
        changesDetected: false,
        changeSummary: 'Ringkasan perbedaan fisik yang terlihat',
        visualDiffDetails: [],
        confidence: 0.88
      })
    ].join('\n');

    const { parsed } = await this._callGemini([
      { text: prompt },
      { inlineData: { mimeType: beforeMimeType || 'image/webp', data: Buffer.from(beforeBuffer).toString('base64') } },
      { inlineData: { mimeType: afterMimeType || 'image/webp', data: Buffer.from(afterBuffer).toString('base64') } }
    ]);

    return {
      ...parsed,
      provider: this.providerName,
      model: this.modelName
    };
  }
}

module.exports = {
  GeminiVisionAdapter,
  parseStructuredJson
};
