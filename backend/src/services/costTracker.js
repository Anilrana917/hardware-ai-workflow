function roundUsd(value) {
  return Number(value.toFixed(6));
}

export function calculateTokenCostUsd(inputTokens, outputTokens, pricingUsdPer1M) {
  const inputCost = (inputTokens / 1_000_000) * pricingUsdPer1M.input;
  const outputCost = (outputTokens / 1_000_000) * pricingUsdPer1M.output;
  return roundUsd(inputCost + outputCost);
}

export function createCostTracker(config) {
  let state = createInitialState();

  function createInitialState() {
    return {
      dayKey: new Date().toISOString().slice(0, 10),
      totalInputTokens: 0,
      totalOutputTokens: 0,
      totalCostUsd: 0,
      aiCallsCount: 0,
      ceilingHitsCount: 0,
    };
  }

  function ensureCurrentDay() {
    const today = new Date().toISOString().slice(0, 10);
    if (state.dayKey !== today) {
      state = createInitialState();
    }
  }

  function canProceedWithAi({ simulatedExtraCostUsd = 0 } = {}) {
    ensureCurrentDay();
    const {
      perRequestMaxUsd,
      dailyMaxUsd,
      estimatedInputTokens,
      estimatedOutputTokens,
    } = config.costCeilings;

    const estimatedRequestUsd =
      calculateTokenCostUsd(
        estimatedInputTokens,
        estimatedOutputTokens,
        config.ai.pricingUsdPer1M
      ) + simulatedExtraCostUsd;

    if (estimatedRequestUsd > perRequestMaxUsd) {
      state.ceilingHitsCount += 1;
      return {
        allowed: false,
        reason: 'PER_REQUEST_CEILING_EXCEEDED',
        estimatedRequestUsd: roundUsd(estimatedRequestUsd),
        perRequestMaxUsd,
        dailyMaxUsd,
        currentDailyUsd: state.totalCostUsd,
      };
    }

    if (state.totalCostUsd + estimatedRequestUsd > dailyMaxUsd) {
      state.ceilingHitsCount += 1;
      return {
        allowed: false,
        reason: 'DAILY_CEILING_EXCEEDED',
        estimatedRequestUsd: roundUsd(estimatedRequestUsd),
        perRequestMaxUsd,
        dailyMaxUsd,
        currentDailyUsd: state.totalCostUsd,
      };
    }

    return {
      allowed: true,
      estimatedRequestUsd: roundUsd(estimatedRequestUsd),
      perRequestMaxUsd,
      dailyMaxUsd,
      currentDailyUsd: state.totalCostUsd,
    };
  }

  function recordUsage({ inputTokens = 0, outputTokens = 0 }) {
    ensureCurrentDay();
    const costUsd = calculateTokenCostUsd(
      inputTokens,
      outputTokens,
      config.ai.pricingUsdPer1M
    );
    state.totalInputTokens += inputTokens;
    state.totalOutputTokens += outputTokens;
    state.totalCostUsd = roundUsd(state.totalCostUsd + costUsd);
    state.aiCallsCount += 1;
    return {
      inputTokens,
      outputTokens,
      totalTokens: inputTokens + outputTokens,
      estimatedCostUsd: costUsd,
    };
  }

  function getSummary() {
    ensureCurrentDay();
    return {
      dayKey: state.dayKey,
      totalInputTokens: state.totalInputTokens,
      totalOutputTokens: state.totalOutputTokens,
      totalTokens: state.totalInputTokens + state.totalOutputTokens,
      totalCostUsd: state.totalCostUsd,
      dailyMaxUsd: config.costCeilings.dailyMaxUsd,
      perRequestMaxUsd: config.costCeilings.perRequestMaxUsd,
      remainingDailyUsd: roundUsd(
        Math.max(0, config.costCeilings.dailyMaxUsd - state.totalCostUsd)
      ),
      aiCallsCount: state.aiCallsCount,
      ceilingHitsCount: state.ceilingHitsCount,
      pricingUsdPer1M: config.ai.pricingUsdPer1M,
    };
  }

  function reset() {
    state = createInitialState();
  }

  return {
    canProceedWithAi,
    recordUsage,
    getSummary,
    reset,
  };
}
