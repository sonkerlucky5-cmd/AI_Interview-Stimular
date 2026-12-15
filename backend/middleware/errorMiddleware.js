const { env } = require("../config/env");
const ApiError = require("../utils/ApiError");

const notFound = (req, _res, next) => {
  next(new ApiError(404, `Route not found: ${req.originalUrl}`));
};

const SENSITIVE_DETAIL_KEY_RE = /^(password|token|secret|api[_-]?key|authorization|cookie|jwt|private[_-]?key|stack)$/i;

const redactLogDetails = (value) => String(value || "")
  .replace(/(password|token|secret|api[_-]?key|authorization)(\s*[:=]\s*)[^\s&]+/gi, "$1$2[REDACTED]")
  .replace(/(Bearer\s+)[A-Za-z0-9._~-]+/gi, "$1[REDACTED]")
  .replace(/(postgres(?:ql)?:\/\/[^:/@]+:)[^@]+@/gi, "$1[REDACTED]@");

const sanitizeErrorDetails = (value, depth = 0) => {
  if (value === null || value === undefined || depth > 4) return undefined;
  if (typeof value === "string") return redactLogDetails(value).slice(0, 500);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeErrorDetails(item, depth + 1)).filter((v) => v !== undefined);
  }
  if (typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value).slice(0, 20)) {
      if (SENSITIVE_DETAIL_KEY_RE.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        const clean = sanitizeErrorDetails(v, depth + 1);
        if (clean !== undefined) out[k] = clean;
      }
    }
    return Object.keys(out).length > 0 ? out : undefined;
  }
  return undefined;
};

const isDuplicateEmailConstraint = (error) => {
  const constraint = String(error?.constraint || "").toLowerCase();
  if (constraint === "idx_users_email_unique" || constraint === "users_email_key") {
    return true;
  }
  if (constraint) {
    return false;
  }
  if (error?.table && String(error.table).toLowerCase() !== "users") {
    return false;
  }
  return error?.code === 11000 || /\(email\)=/i.test(String(error?.detail || ""));
};

const normalizeError = (error) => {
  if (error instanceof ApiError) {
    return error;
  }

  if (error.name === "ValidationError") {
    const validationMessage = Object.values(error.errors)
      .map((item) => item.message)
      .join(" ");

    return new ApiError(400, validationMessage || "Validation failed.");
  }

  if (error.code === "23505" || error.code === 11000) {
    if (isDuplicateEmailConstraint(error)) {
      return new ApiError(409, "An account with this email already exists.", "DUPLICATE_EMAIL");
    }
    return new ApiError(409, "A record with that unique value already exists.", "DUPLICATE_CONFLICT");
  }

  if (error.code === "22P02" || error.name === "CastError") {
    return new ApiError(400, "Invalid identifier format.");
  }

  if (error.code === "23502") {
    return new ApiError(400, `Required field missing: ${error.column || "field"}.`);
  }

  if (error.message === "Not allowed by CORS") {
    return new ApiError(403, "This origin is not allowed to access the API.");
  }

  return new ApiError(500, error.message || "Something went wrong on the server.");
};

const errorHandler = (error, req, res, _next) => {
  const normalizedError = normalizeError(error);
  const statusCode = normalizedError.statusCode || 500;
  const isInternalError = statusCode >= 500;
  const publicMessage = isInternalError && env.NODE_ENV === "production"
    ? "Internal server error."
    : normalizedError.message;

  if (isInternalError) {
    const details = error?.stack || error?.message || "Unknown server error";
    console.error(`[${req?.id || "no-request-id"}] ${redactLogDetails(details)}`);
  }

  const shouldExposeDetails =
    normalizedError.details !== null &&
    normalizedError.details !== undefined &&
    !(statusCode === 500 && env.NODE_ENV === "production");
  const safeDetails = shouldExposeDetails ? sanitizeErrorDetails(normalizedError.details) : undefined;

  return res.status(statusCode).json({
    success: false,
    message: publicMessage,
    error: {
      code: isInternalError && env.NODE_ENV === "production"
        ? "INTERNAL_SERVER_ERROR"
        : normalizedError.code || `ERR_${normalizedError.statusCode || 500}`,
      message: publicMessage,
      requestId: req?.id || null,
      ...(safeDetails !== undefined ? { details: safeDetails } : {}),
    },
    ...(env.NODE_ENV === "development" && !isInternalError && { stack: normalizedError.stack }),
  });
};

module.exports = {
  errorHandler,
  notFound,
};
