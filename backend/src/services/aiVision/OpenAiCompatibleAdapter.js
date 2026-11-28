const { BaseAiVisionProvider, buildDynamicAnalysisPrompt } = require('./AiProviderInterface');
const { parseStructuredJson } = require('./GeminiVisionAdapter');

class OpenAiCompatibleVisionAdapter extends BaseAiVisionProvider {
  constructor(options = {}) {
    const modelName = options.model || process.env.OPENAI_VISION_MODEL || 'gpt-4o-mini';
    super({
      providerName: 'openai-compatible',
      modelName
    });
    this.apiKey = options.apiKey !== undefined ? options.apiKey : (process.env.OPENAI_VISION_API_KEY || '');
    this.baseUrl = options.baseUrl || process.env.OPENAI_VISION_BASE_URL || 'https://api.openai.com/v1';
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
      reason: hasKey ? null : 'OPENAI_VISION_API_KEY belum dikonfigurasi di environment backend.'
    };
  }

  async _callChat(messages) {
    const status = this.getStatus();
    if (!status.available) {
      const err = new Error(status.reason || 'OpenAI-compatible Vision provider tidak tersedia.');
      err.code = 'AI_PROVIDER_UNAVAILABLE';
      throw err;
    }

    const endpoint = `${this.baseUrl.replace(/\/+$/, '')}/chat/completions`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`
        },
        body: JSON.stringify({
          model: this.modelName,
          temperature: 0.1,
          response_format: { type: 'json_object' },
          messages
        }),
        signal: controller.signal
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        const err = new Error(`AI API HTTP ${response.status}: ${errBody.slice(0, 300)}`);
        err.code = response.status === 429 ? 'AI_RATE_LIMITED' : 'AI_HTTP_ERROR';
        throw err;
      }

      const payload = await response.json();
      const rawText = payload?.choices?.[0]?.message?.content;
      const parsed = parseStructuredJson(rawText);
      return { parsed, usage: payload?.usage || null };
    } catch (err) {
      if (err.name === 'AbortError') {
        const timeoutErr = new Error(`Permintaan ke OpenAI-compatible provider timeout setelah ${this.timeoutMs}ms.`);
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

    const { parsed, usage } = await this._callChat([
      {
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          { type: 'image_url', image_url: { url: `data:${mimeType};base64,${base64Image}` } }
        ]
      }
    ]);

    return {
      ...parsed,
      provider: this.providerName,
      model: this.modelName,
      latencyMs: Date.now() - startedAt,
      rawMeta: { usage }
    };
  }

  async generateChecklistDraft({ prompt, category, severity, appliesToType, vehicleType }) {
    const { parsed } = await this._callChat([
      {
        role: 'user',
        content: `Buat JSON draft item checklist inspeksi kendaraan tangki BBM untuk: "${prompt}" (category=${category || 'A'}, severity=${severity || 'Major'}, appliesToType=${appliesToType || 'ALL'}, vehicleType=${vehicleType || 'Umum'}). Kembalikan fields itemName, description, instruction, category, severity, photoRequirements[], criteria[].`
      }
    ]);
    return { ...parsed, provider: this.providerName, model: this.modelName };
  }

  async compareBeforeAfter({ beforeBuffer, beforeMimeType, afterBuffer, afterMimeType, partName, expectedAngle }) {
    const b64Before = Buffer.from(beforeBuffer).toString('base64');
    const b64After = Buffer.from(afterBuffer).toString('base64');
    const { parsed } = await this._callChat([
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: `Bandingkan foto BEFORE dan AFTER untuk bagian "${partName}" (sudut "${expectedAngle}"). Jika sudut tidak cocok set comparable=false. Kembalikan JSON: comparable, incompatibilityReason, changesDetected, changeSummary, visualDiffDetails[], confidence.`
          },
          { type: 'image_url', image_url: { url: `data:${beforeMimeType || 'image/webp'};base64,${b64Before}` } },
          { type: 'image_url', image_url: { url: `data:${afterMimeType || 'image/webp'};base64,${b64After}` } }
        ]
      }
    ]);
    return { ...parsed, provider: this.providerName, model: this.modelName };
  }
}

module.exports = { OpenAiCompatibleVisionAdapter };
