const dotenv = require("dotenv");

dotenv.config();

const PLACEHOLDER_JWT_SECRETS = new Set([
  "replace-with-a-long-random-secret",
  "your_jwt_secret_here",
  "your-secret-key",
  "changeme",
  "secret",
]);

const GEMINI_PLACEHOLDER_KEYS = new Set([
  ...PLACEHOLDER_JWT_SECRETS,
  "your_gemini_api_key_here",
  "your-gemini-api-key-here",
  "your-gemini-api-key",
  "your_api_key_here",
  "replace_with_db_password",
  "postgresql://postgres:replace_with_db_password@localhost:5432/ai_interview_simulator",
  "postgresql://postgres:postgres@localhost:5432/ai_interview_simulator",
]);

const normalizeGeminiApiKey = (rawKey) => {
  if (typeof rawKey !== "string") return "";
  let cleaned = rawKey.trim();
  while (cleaned.length > 0 && (/^['"]/.test(cleaned) || /['"]$/.test(cleaned))) {
    const next = cleaned.replace(/^['"]+|['"]+$/g, "").trim();
    if (next === cleaned) break;
    cleaned = next;
  }
  return cleaned;
};

const isUsableGeminiKey = (rawKey) => {
  const cleaned = normalizeGeminiApiKey(rawKey);
  if (!cleaned) return false;
  return !GEMINI_PLACEHOLDER_KEYS.has(cleaned.toLowerCase());
};

const getUsableGeminiKey = (rawKey) => {
  const cleaned = normalizeGeminiApiKey(rawKey);
  return isUsableGeminiKey(cleaned) ? cleaned : "";
};

const normalizeSingleOrigin = (rawOrigin) => {
  const trimmed = String(rawOrigin || "").trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.origin;
    }
  } catch {
    return trimmed.replace(/\/+$/, "");
  }
  return "";
};

const parseOrigins = (value) =>
  String(value || "")
    .split(",")
    .map((origin) => normalizeSingleOrigin(origin))
    .filter(Boolean);

const isValidProdHttpsOrigin = (rawValue) => {
  const trimmed = String(rawValue || "").trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    const isLoopback =
      hostname === "localhost" ||
      hostname.endsWith(".localhost") ||
      hostname === "::1" ||
      /^127\./.test(hostname);
    return (
      parsed.protocol === "https:" &&
      !parsed.search &&
      !parsed.hash &&
      (parsed.pathname === "/" || parsed.pathname === "") &&
      !isLoopback
    );
  } catch {
    return false;
  }
};

const env = {
  NODE_ENV: process.env.NODE_ENV || "development",
  PORT: Number(process.env.PORT) || 5000,
  DATABASE_URL: process.env.DATABASE_URL || "",
  JWT_SECRET: process.env.JWT_SECRET || "",
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || "7d",
  COOKIE_NAME: process.env.COOKIE_NAME || "rais_token",
  COOKIE_MAX_AGE_MS: Number(process.env.COOKIE_MAX_AGE_MS) || 1000 * 60 * 60 * 24 * 7,
  CLIENT_URLS: parseOrigins(process.env.CLIENT_URLS || process.env.CLIENT_URL || "http://localhost:5173"),
  CLIENT_URL: (
    normalizeSingleOrigin(
      process.env.CLIENT_URL ||
        parseOrigins(process.env.CLIENT_URLS || "http://localhost:5173")[0] ||
        "http://localhost:5173"
    )
  ),
  RESEND_API_KEY: process.env.RESEND_API_KEY || "",
  EMAIL_FROM: process.env.EMAIL_FROM || "NEXA AI <onboarding@resend.dev>",
  GEMINI_API_KEY: getUsableGeminiKey(process.env.GEMINI_API_KEY),
  DSA_EXECUTION_ENABLED: process.env.DSA_EXECUTION_ENABLED === "true",
  DSA_SECURITY_REVIEW_APPROVED: process.env.DSA_SECURITY_REVIEW_APPROVED === "true",
  JUDGE0_API_URL: process.env.JUDGE0_API_URL || "",
  JUDGE0_API_KEY: process.env.JUDGE0_API_KEY || "",
};

const validateEnv = () => {
  const activeNodeEnv = process.env.NODE_ENV;
  const activeDbUrl = process.env.DATABASE_URL ?? env.DATABASE_URL;
  const activeJwtSecret = String(process.env.JWT_SECRET ?? env.JWT_SECRET ?? "").trim();
  const missingVariables = [];

  if (!activeNodeEnv) {
    missingVariables.push("NODE_ENV");
  }

  if (!activeDbUrl) {
    missingVariables.push("DATABASE_URL");
  }

  if (!activeJwtSecret) {
    missingVariables.push("JWT_SECRET");
  }

  if (missingVariables.length > 0) {
    throw new Error(`Missing required environment variables: ${missingVariables.join(", ")}`);
  }

  if (!["development", "test", "production"].includes(activeNodeEnv)) {
    throw new Error("NODE_ENV must be development, test, or production.");
  }

  if (activeNodeEnv === "production") {
    if (
      activeJwtSecret.length < 32 ||
      PLACEHOLDER_JWT_SECRETS.has(activeJwtSecret.toLowerCase())
    ) {
      throw new Error(
        "Production JWT_SECRET must be at least 32 characters and not a placeholder value."
      );
    }

    const configuredOrigins = process.env.CLIENT_URLS || process.env.CLIENT_URL;
    if (!configuredOrigins) {
      throw new Error("Production configuration requires CLIENT_URLS with HTTPS origins.");
    }

    const rawOrigins = String(configuredOrigins)
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    const hasInvalidOrigin =
      rawOrigins.length === 0 || rawOrigins.some((origin) => !isValidProdHttpsOrigin(origin));
    if (hasInvalidOrigin) {
      throw new Error("Production CLIENT_URLS must contain only valid HTTPS origins.");
    }

    const configuredClientUrl =
      process.env.CLIENT_URL !== undefined
        ? String(process.env.CLIENT_URL).trim()
        : normalizeSingleOrigin(rawOrigins[0]);
    if (!isValidProdHttpsOrigin(configuredClientUrl)) {
      throw new Error("Production CLIENT_URL must be a valid HTTPS origin.");
    }

    env.CLIENT_URLS = parseOrigins(configuredOrigins);
    env.CLIENT_URL = normalizeSingleOrigin(configuredClientUrl);

    if (!Number.isInteger(env.PORT) || env.PORT < 1 || env.PORT > 65535) {
      throw new Error("Production PORT must be an integer between 1 and 65535.");
    }
  }
};

module.exports = {
  env,
  validateEnv,
  parseOrigins,
  normalizeSingleOrigin,
  PLACEHOLDER_JWT_SECRETS,
  normalizeGeminiApiKey,
  isUsableGeminiKey,
  getUsableGeminiKey,
};
