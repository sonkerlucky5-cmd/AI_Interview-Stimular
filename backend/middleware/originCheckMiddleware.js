const ApiError = require("../utils/ApiError");
const { env } = require("../config/env");

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

const normalizeOrigins = (urls = []) => {
  const allowed = new Set();
  for (const item of urls) {
    if (!item || typeof item !== "string") continue;
    try {
      const parsed = new URL(item.trim());
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        allowed.add(parsed.origin);
      }
    } catch {
      // Ignore malformed configured origin strings
    }
  }
  return allowed;
};

const extractHeaderOrigin = (rawHeader) => {
  if (!rawHeader || typeof rawHeader !== "string") return null;
  const trimmed = rawHeader.trim();
  if (!trimmed || trimmed.toLowerCase() === "null") return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.origin;
  } catch {
    return null;
  }
};

const hasCookieNamed = (cookieHeader, cookieName) => {
  if (!cookieHeader || typeof cookieHeader !== "string" || !cookieName) return false;
  return cookieHeader
    .split(";")
    .some((part) => {
      const idx = part.indexOf("=");
      if (idx === -1) return false;
      const name = part.slice(0, idx).trim();
      const val = part.slice(idx + 1).trim();
      return name === cookieName && Boolean(val);
    });
};

const createOriginCheck = ({
  config = env,
  webhookPrefixes = ["/api/billing/webhook"],
} = {}) => {
  return (req, _res, next) => {
    if (SAFE_METHODS.has((req.method || "GET").toUpperCase())) {
      return next();
    }

    const requestPath = String(req.originalUrl || req.url || req.path || "").split("?")[0];
    if (
      webhookPrefixes.some(
        (prefix) => requestPath === prefix || requestPath.startsWith(`${prefix}/`)
      )
    ) {
      return next();
    }

    const allowedOrigins = normalizeOrigins(config.CLIENT_URLS || []);
    const originHeader = req.headers?.origin;
    const refererHeader = req.headers?.referer;

    if (originHeader !== undefined) {
      const origin = extractHeaderOrigin(originHeader);
      if (!origin || !allowedOrigins.has(origin)) {
        return next(
          new ApiError(403, "Cross-origin state-changing request blocked.", "ORIGIN_NOT_ALLOWED")
        );
      }
      return next();
    }

    if (refererHeader !== undefined) {
      const refererOrigin = extractHeaderOrigin(refererHeader);
      if (!refererOrigin || !allowedOrigins.has(refererOrigin)) {
        return next(
          new ApiError(403, "Referer origin is not allowed for state-changing request.", "REFERER_NOT_ALLOWED")
        );
      }
      return next();
    }

    const activeEnv = config.NODE_ENV ?? process.env.NODE_ENV;
    if (activeEnv === "test") {
      return next();
    }

    const cookieName = config.COOKIE_NAME || "rais_token";
    const isBrowserCookieRequest =
      Boolean(req.cookies?.[cookieName]) || hasCookieNamed(req.headers?.cookie, cookieName);

    if (!isBrowserCookieRequest) {
      return next();
    }

    return next(
      new ApiError(
        403,
        "Cookie-authenticated requests require a trusted Origin or Referer header.",
        "ORIGIN_REQUIRED"
      )
    );
  };
};

const originCheckMiddleware = createOriginCheck();

module.exports = {
  createOriginCheck,
  originCheckMiddleware,
  normalizeOrigins,
  extractHeaderOrigin,
};
