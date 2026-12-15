const DEFAULT_GEMINI_TIMEOUT_MS = 20000;

/**
 * Wraps a Gemini SDK model.generateContent() call with a hard wall-clock timeout
 * so callers fall back cleanly instead of hanging open connections indefinitely.
 */
const generateContentWithTimeout = async (
  model,
  requestPayload,
  timeoutMs = DEFAULT_GEMINI_TIMEOUT_MS
) => {
  const effectiveTimeout = Number(timeoutMs) > 0 ? Number(timeoutMs) : DEFAULT_GEMINI_TIMEOUT_MS;
  let timerId = null;

  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => {
      const timeoutErr = new Error(`Gemini request timed out after ${effectiveTimeout}ms`);
      timeoutErr.code = "GEMINI_TIMEOUT";
      reject(timeoutErr);
    }, effectiveTimeout);
  });

  try {
    return await Promise.race([
      Promise.resolve().then(() => model.generateContent(requestPayload)),
      timeoutPromise,
    ]);
  } finally {
    if (timerId) {
      clearTimeout(timerId);
    }
  }
};

module.exports = {
  DEFAULT_GEMINI_TIMEOUT_MS,
  generateContentWithTimeout,
};
