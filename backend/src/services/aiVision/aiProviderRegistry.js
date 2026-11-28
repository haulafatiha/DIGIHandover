const { GeminiVisionAdapter } = require('./GeminiVisionAdapter');
const { OpenAiCompatibleVisionAdapter } = require('./OpenAiCompatibleAdapter');
const { BaseAiVisionProvider } = require('./AiProviderInterface');

let testOverrideProvider = null;

/**
 * Hanya digunakan oleh unit/integration tests untuk menyuntikkan mock provider terkontrol.
 */
function setOverrideProvider(provider) {
  testOverrideProvider = provider || null;
}

function getActiveProvider() {
  if (testOverrideProvider) {
    return testOverrideProvider;
  }

  const configuredName = String(process.env.AI_VISION_PROVIDER || 'gemini').toLowerCase().trim();
  if (configuredName === 'openai' || configuredName === 'openai-compatible' || configuredName === 'openai_compatible') {
    return new OpenAiCompatibleVisionAdapter();
  }
  if (configuredName === 'gemini') {
    return new GeminiVisionAdapter();
  }

  return new BaseAiVisionProvider({
    providerName: configuredName || 'unconfigured',
    modelName: process.env.GEMINI_MODEL || process.env.OPENAI_VISION_MODEL || 'unconfigured'
  });
}

function getProviderStatus() {
  const provider = getActiveProvider();
  const baseStatus = provider.getStatus();
  return {
    ...baseStatus,
    queueMode: process.env.DIIS_QUEUE_MODE || 'auto',
    workerConcurrency: Number(process.env.AI_WORKER_CONCURRENCY || 2),
    jobTimeoutMs: Number(process.env.AI_VISION_TIMEOUT_MS || 25000)
  };
}

module.exports = {
  getActiveProvider,
  getProviderStatus,
  setOverrideProvider
};
