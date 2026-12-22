export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function defaultShouldRetry(error) {
  if (!error) return false;
  if (error.retryable === false) return false;
  if (error.retryable === true) return true;
  const status = error.statusCode || error.response?.status;
  if (status === 429 || (status >= 500 && status < 600)) return true;
  const netCodes = new Set(['ECONNRESET', 'ECONNABORTED', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN']);
  return netCodes.has(error.code);
}

/**
 * Execute an async operation with exponential backoff and jitter.
 */
export async function retryWithBackoff(
  fn,
  {
    maxRetries = 3,
    baseDelayMs = 500,
    shouldRetry = defaultShouldRetry,
    onRetry = null,
    sleepFn = sleep,
  } = {},
) {
  let attempt = 0;

  while (true) {
    try {
      return await fn(attempt);
    } catch (error) {
      if (attempt >= maxRetries || !shouldRetry(error)) {
        throw error;
      }

      attempt += 1;
      const jitter = Math.floor(Math.random() * Math.max(50, Math.floor(baseDelayMs * 0.25)));
      const delayMs = baseDelayMs * 2 ** (attempt - 1) + jitter;

      if (typeof onRetry === 'function') {
        onRetry({ attempt, maxRetries, delayMs, error });
      }

      await sleepFn(delayMs);
    }
  }
}
