export const defaultConfig = {
  port: Number(process.env.PORT || 3001),
  storeName: 'Baddi Hardware & Supplies',
  currency: 'INR',
  // Fictional local-only mock admin token (never use in production)
  adminToken: process.env.ADMIN_TOKEN || 'baddi-admin-local-2026',
  ai: {
    modelName: 'mock-llm-flash-v1',
    simulatedLatencyMs: Number(process.env.AI_LATENCY_MS ?? 120),
    timeoutMs: Number(process.env.AI_TIMEOUT_MS ?? 400),
    maxRetries: Number(process.env.AI_MAX_RETRIES ?? 2),
    retryBaseDelayMs: Number(process.env.AI_RETRY_BASE_DELAY_MS ?? 100),
    // Reference lightweight model pricing (USD per 1M tokens)
    pricingUsdPer1M: {
      input: 0.15,
      output: 0.60,
    },
  },
  costCeilings: {
    perRequestMaxUsd: Number(process.env.PER_REQUEST_MAX_USD ?? 0.005),
    dailyMaxUsd: Number(process.env.DAILY_MAX_USD ?? 0.25),
    // Estimated tokens reserved for pre-flight budget check
    estimatedInputTokens: 320,
    estimatedOutputTokens: 180,
  },
  logging: {
    silent: process.env.LOG_SILENT === 'true',
    maxInMemoryLogs: 250,
  },
};

export function createConfig(overrides = {}) {
  return {
    ...defaultConfig,
    ...overrides,
    ai: {
      ...defaultConfig.ai,
      ...(overrides.ai || {}),
      pricingUsdPer1M: {
        ...defaultConfig.ai.pricingUsdPer1M,
        ...(overrides.ai?.pricingUsdPer1M || {}),
      },
    },
    costCeilings: {
      ...defaultConfig.costCeilings,
      ...(overrides.costCeilings || {}),
    },
    logging: {
      ...defaultConfig.logging,
      ...(overrides.logging || {}),
    },
  };
}
