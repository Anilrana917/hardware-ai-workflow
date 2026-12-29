function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function withRetry(fn, options = {}) {
  const {
    maxRetries = 2,
    baseDelayMs = 100,
    timeoutMs = 500,
    onRetry = () => {},
  } = options;

  const attemptHistory = [];
  let lastError = null;

  for (let attempt = 1; attempt <= maxRetries + 1; attempt += 1) {
    const startedAt = Date.now();
    try {
      const result = await Promise.race([
        fn(attempt),
        new Promise((_, reject) => {
          const err = new Error(`AI extraction timed out after ${timeoutMs}ms`);
          err.code = 'AI_TIMEOUT';
          setTimeout(() => reject(err), timeoutMs).unref?.();
        }),
      ]);

      attemptHistory.push({
        attempt,
        status: 'SUCCESS',
        durationMs: Date.now() - startedAt,
      });

      return {
        result,
        attempts: attempt,
        attemptHistory,
      };
    } catch (error) {
      lastError = error;
      attemptHistory.push({
        attempt,
        status: 'FAILED',
        durationMs: Date.now() - startedAt,
        errorCode: error.code || 'AI_ERROR',
        message: error.message,
      });

      if (attempt <= maxRetries) {
        const delayMs = baseDelayMs * 2 ** (attempt - 1);
        onRetry({ attempt, nextAttempt: attempt + 1, delayMs, error });
        await sleep(delayMs);
      }
    }
  }

  const exhaustedError = new Error(
    `Operation failed after ${maxRetries + 1} attempts: ${lastError?.message}`
  );
  exhaustedError.code = lastError?.code || 'RETRY_EXHAUSTED';
  exhaustedError.attempts = maxRetries + 1;
  exhaustedError.attemptHistory = attemptHistory;
  exhaustedError.cause = lastError;
  throw exhaustedError;
}
