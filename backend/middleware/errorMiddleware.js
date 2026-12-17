const path = require("path");
const { env } = require("../config/env");
const ApiError = require("../utils/ApiError");

const INITIAL_NODE_ENV = env.NODE_ENV;
const REPO_ROOT = path.resolve(__dirname, "../..");
const REPO_ROOT_POSIX = REPO_ROOT.replace(/\\/g, "/");
const REPO_ROOT_FILE_URI = `file:///${REPO_ROOT_POSIX.replace(/^\/+/, "")}`;

const escapeRegExp = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const resolveNodeEnv = () => {
  if (env.NODE_ENV !== INITIAL_NODE_ENV) {
    return env.NODE_ENV || "development";
  }
  if (process.env.NODE_ENV) {
    return process.env.NODE_ENV;
  }
  return env.NODE_ENV || "development";
};

const ABS_FS_POSIX_RE = /(?:^|(?<=[\s(\["'=,]))\/(?:Users|home|var|opt|srv|tmp|etc|app|root|runner|workspace|mnt|private|usr)\/[^\s)"',\]}]+/gi;
const ABS_FS_WINDOWS_RE = /[A-Za-z]:\\(?:[^\\\s)"',\]}]+\\)*[^\s)"',\]}]+/g;
const FILE_URI_RE = /file:\/\/\/?[^\s)"',\]}]+/gi;
const REPO_REL_FILE_RE = /\b(?:backend|frontend|mcp)\/(?:[^\s)"',\]}]+\/)*[^\s)"',\]}]+\.(?:c?js|mjs|jsx|ts|tsx|sql|json)(?::\d+(?::\d+)?)?/gi;
const INTERNAL_LEAK_RE = /\b(ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ENOENT|EACCES|PGPASS|relation\s+"[^"]+"\s+does\s+not\s+exist|syntax error at or near|password authentication failed|cannot read propert(?:y|ies) of)\b/i;

const sanitizeFileSystemPaths = (text, { relative = true } = {}) => {
  let out = String(text || "");
  if (!out) return out;

  if (!relative) {
    const prodRepoPatterns = [
      new RegExp(`${escapeRegExp(encodeURI(REPO_ROOT_FILE_URI))}[^\\s)"',\\]}]*`, "gi"),
      new RegExp(`${escapeRegExp(REPO_ROOT_FILE_URI)}[^\\s)"',\\]}]*`, "gi"),
      new RegExp(`${escapeRegExp(REPO_ROOT)}[\\\\/][^\\s)"',\\]}]*`, "gi"),
      new RegExp(`${escapeRegExp(REPO_ROOT_POSIX)}[/\\\\][^\\s)"',\\]}]*`, "gi"),
      new RegExp(escapeRegExp(REPO_ROOT), "gi"),
      new RegExp(escapeRegExp(REPO_ROOT_POSIX), "gi"),
    ];
    for (const re of prodRepoPatterns) {
      out = out.replace(re, "[REDACTED_PATH]");
    }
    out = out.replace(FILE_URI_RE, "[REDACTED_PATH]");
    out = out.replace(ABS_FS_WINDOWS_RE, "[REDACTED_PATH]");
    out = out.replace(ABS_FS_POSIX_RE, "[REDACTED_PATH]");
    out = out.replace(REPO_REL_FILE_RE, "[REDACTED_PATH]");
    return out;
  }

  const repoPatterns = [
    new RegExp(`${escapeRegExp(encodeURI(REPO_ROOT_FILE_URI))}[/\\\\]?`, "gi"),
    new RegExp(`${escapeRegExp(REPO_ROOT_FILE_URI)}[/\\\\]?`, "gi"),
    new RegExp(`${escapeRegExp(REPO_ROOT)}[\\\\/]?`, "gi"),
    new RegExp(`${escapeRegExp(REPO_ROOT_POSIX)}[/\\\\]?`, "gi"),
  ];

  for (const re of repoPatterns) {
    out = out.replace(re, "");
  }

  out = out.replace(FILE_URI_RE, (matched) => {
    const clean = matched.replace(/\\/g, "/");
    const fileName = clean.split("/").pop() || "file";
    return `<external>/${fileName}`;
  });

  out = out.replace(ABS_FS_WINDOWS_RE, (matched) => {
    const normalized = matched.replace(/\\/g, "/");
    if (/^(backend|frontend|mcp|docs)\//i.test(normalized)) {
      return normalized;
    }
    const tail = normalized.split("/").slice(-2).join("/");
    return `<external>/${tail}`;
  });

  out = out.replace(ABS_FS_POSIX_RE, (matched) => {
    const tail = matched.split("/").slice(-2).join("/");
    return `<external>/${tail}`;
  });

  // Convert remaining repo-relative Windows separators in paths like backend\middleware\auth.js
  out = out.replace(/\b((?:backend|frontend|mcp|docs)(?:\\[^\s)"']+)+)/gi, (seg) =>
    seg.replace(/\\/g, "/")
  );

  return out;
};

const notFound = (req, _res, next) => {
  next(new ApiError(404, `Route not found: ${req.originalUrl}`));
};

const SENSITIVE_DETAIL_KEY_RE = /^(password|token|secret|api[_-]?key|authorization|cookie|jwt|private[_-]?key|stack)$/i;

const redactLogDetails = (value) =>
  String(value || "")
    .replace(/(password|token|secret|api[_-]?key|authorization)(\s*[:=]\s*)[^\s&]+/gi, "$1$2[REDACTED]")
    .replace(/(Bearer\s+)[A-Za-z0-9._~-]+/gi, "$1[REDACTED]")
    .replace(/(postgres(?:ql)?:\/\/[^:/@]+:)[^@]+@/gi, "$1[REDACTED]@");

const sanitizeErrorDetails = (value, depth = 0, { stripPaths = false } = {}) => {
  if (value === null || value === undefined || depth > 4) return undefined;
  if (typeof value === "string") {
    let cleaned = redactLogDetails(value);
    if (stripPaths) {
      cleaned = sanitizeFileSystemPaths(cleaned, { relative: false }).split(/\r?\n\s+at\s+/)[0];
    }
    return cleaned.slice(0, 500);
  }
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    return value
      .slice(0, 20)
      .map((item) => sanitizeErrorDetails(item, depth + 1, { stripPaths }))
      .filter((v) => v !== undefined);
  }
  if (typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value).slice(0, 20)) {
      if (SENSITIVE_DETAIL_KEY_RE.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        const clean = sanitizeErrorDetails(v, depth + 1, { stripPaths });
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

const buildProductionMessage = (rawError, normalizedError, statusCode) => {
  if (statusCode >= 500) {
    if (!(rawError instanceof ApiError) || statusCode === 500 || !normalizedError.isOperational) {
      return "Internal server error.";
    }
  }

  const rawMsg = String(normalizedError.message || "").trim();
  const hasInternalPattern =
    INTERNAL_LEAK_RE.test(rawMsg) ||
    ABS_FS_WINDOWS_RE.test(rawMsg) ||
    ABS_FS_POSIX_RE.test(rawMsg) ||
    FILE_URI_RE.test(rawMsg) ||
    /\n\s+at\s+/.test(rawMsg);

  if (hasInternalPattern) {
    return statusCode >= 500 ? "Internal server error." : statusCode === 404 ? "Resource not found." : "Invalid request.";
  }

  return redactLogDetails(rawMsg) || (statusCode >= 500 ? "Internal server error." : "Invalid request.");
};

const errorHandler = (error, req, res, _next) => {
  const activeEnv = resolveNodeEnv();
  const isProd = activeEnv === "production";
  const isDev = activeEnv === "development";
  const normalizedError = normalizeError(error);
  const statusCode = normalizedError.statusCode || 500;
  const isInternalError = statusCode >= 500;
  const publicMessage = isProd
    ? buildProductionMessage(error, normalizedError, statusCode)
    : normalizedError.message;

  if (isInternalError) {
    const details = error?.stack || error?.message || "Unknown server error";
    console.error(`[${req?.id || "no-request-id"}] ${redactLogDetails(details)}`);
  }

  const suppressDetailsInProd =
    isProd && (statusCode === 500 || (isInternalError && !(error instanceof ApiError)));
  const shouldExposeDetails =
    normalizedError.details !== null &&
    normalizedError.details !== undefined &&
    !suppressDetailsInProd;
  const safeDetails = shouldExposeDetails
    ? sanitizeErrorDetails(normalizedError.details, 0, { stripPaths: isProd })
    : undefined;

  const devStack = isDev && normalizedError.stack ? sanitizeFileSystemPaths(normalizedError.stack, { relative: true }) : undefined;

  return res.status(statusCode).json({
    success: false,
    message: publicMessage,
    error: {
      code:
        isInternalError && isProd && !(error instanceof ApiError && statusCode !== 500)
          ? "INTERNAL_SERVER_ERROR"
          : normalizedError.code || `ERR_${normalizedError.statusCode || 500}`,
      message: publicMessage,
      requestId: req?.id || null,
      ...(safeDetails !== undefined ? { details: safeDetails } : {}),
    },
    ...(devStack ? { stack: devStack } : {}),
  });
};

module.exports = {
  errorHandler,
  notFound,
  sanitizeFileSystemPaths,
};
