const { withTransaction } = require("../config/db");
const ApiError = require("../utils/ApiError");

const NOOP_QUOTA_CLIENT = {
  query: async () => ({ rows: [] }),
};

const TIERS = {
  FREE: "free",
  PRO: "pro",
  TEAM: "team",
};

const TIER_LIMITS = {
  [TIERS.FREE]: {
    name: "Starter (Free)",
    maxMonthlyInterviews: 2,
    maxQuestionsPerSession: 3,
    maxMonthlyResumes: 3,
    maxResumeBuilderDocs: 2,
    maxMonthlyResumeImproves: 10,
    maxMonthlyResumeImports: 5,
    maxDailyDsaSubmissions: 15,
    monthlyTokenQuota: 25000,
    voiceEnabled: false,
    pdfDownloadEnabled: false,
  },
  [TIERS.PRO]: {
    name: "Career Pro",
    maxMonthlyInterviews: Infinity,
    maxQuestionsPerSession: 10,
    maxMonthlyResumes: Infinity,
    maxResumeBuilderDocs: 25,
    maxMonthlyResumeImproves: 200,
    maxMonthlyResumeImports: 50,
    maxDailyDsaSubmissions: 100,
    monthlyTokenQuota: 500000,
    voiceEnabled: true,
    pdfDownloadEnabled: true,
  },
  [TIERS.TEAM]: {
    name: "Team / Campus",
    maxMonthlyInterviews: Infinity,
    maxQuestionsPerSession: 20,
    maxMonthlyResumes: Infinity,
    maxResumeBuilderDocs: Infinity,
    maxMonthlyResumeImproves: 1000,
    maxMonthlyResumeImports: 250,
    maxDailyDsaSubmissions: 500,
    monthlyTokenQuota: 2000000,
    voiceEnabled: true,
    pdfDownloadEnabled: true,
  },
};

/**
 * Returns tier limits configuration for a given tier key.
 * @param {string} tier
 * @returns {object}
 */
function getTierLimits(tier = TIERS.FREE) {
  const normalizedTier = (tier || TIERS.FREE).toLowerCase();
  return TIER_LIMITS[normalizedTier] || TIER_LIMITS[TIERS.FREE];
}

/**
 * Validates whether the candidate can initiate a new mock interview session.
 * @param {string} userTier
 * @param {number} currentMonthlyInterviews
 * @returns {boolean}
 * @throws {ApiError}
 */
function assertInterviewQuota(userTier = TIERS.FREE, currentMonthlyInterviews = 0) {
  const limits = getTierLimits(userTier);
  if (currentMonthlyInterviews >= limits.maxMonthlyInterviews) {
    throw new ApiError(
      403,
      `Monthly interview quota reached. Free tier allows ${limits.maxMonthlyInterviews} mock sessions per month. Upgrade to Career Pro for unlimited sessions.`,
      "QUOTA_EXCEEDED",
      { tier: userTier, currentUsage: currentMonthlyInterviews, limit: limits.maxMonthlyInterviews }
    );
  }
  return true;
}

/**
 * Clamps requested question count per session according to the user's tier.
 * @param {number} requestedQuestions
 * @param {string} userTier
 * @returns {number}
 */
function clampQuestionsPerTier(requestedQuestions, userTier = TIERS.FREE) {
  const limits = getTierLimits(userTier);
  const requested = Number(requestedQuestions) || limits.maxQuestionsPerSession;
  if (requested > limits.maxQuestionsPerSession) {
    return limits.maxQuestionsPerSession;
  }
  return Math.max(3, requested);
}

/**
 * Validates whether the user can upload a resume based on monthly resume count.
 * @param {string} userTier
 * @param {number} currentMonthlyUploads
 * @returns {boolean}
 * @throws {ApiError}
 */
function assertResumeUploadQuota(userTier = TIERS.FREE, currentMonthlyUploads = 0) {
  const limits = getTierLimits(userTier);
  if (currentMonthlyUploads >= limits.maxMonthlyResumes) {
    throw new ApiError(
      403,
      `Monthly resume upload quota reached. Free tier allows ${limits.maxMonthlyResumes} uploads per month.`,
      "QUOTA_EXCEEDED",
      { tier: userTier, currentUsage: currentMonthlyUploads, limit: limits.maxMonthlyResumes }
    );
  }
  return true;
}

/**
 * Validates whether the user can create another saved resume builder document.
 * @param {string} userTier
 * @param {number} currentDocCount
 * @returns {boolean}
 * @throws {ApiError}
 */
function assertResumeBuilderQuota(userTier = TIERS.FREE, currentDocCount = 0) {
  const limits = getTierLimits(userTier);
  if (currentDocCount >= limits.maxResumeBuilderDocs) {
    throw new ApiError(
      403,
      `Resume Builder document limit reached. Free tier allows ${limits.maxResumeBuilderDocs} saved builder resumes.`,
      "QUOTA_EXCEEDED",
      { tier: userTier, currentUsage: currentDocCount, limit: limits.maxResumeBuilderDocs }
    );
  }
  return true;
}

/**
 * Validates whether the user can run another AI improve call this month.
 * @param {string} userTier
 * @param {number} currentMonthlyImproves
 * @returns {boolean}
 * @throws {ApiError}
 */
function assertResumeImproveQuota(userTier = TIERS.FREE, currentMonthlyImproves = 0) {
  const limits = getTierLimits(userTier);
  if (currentMonthlyImproves >= limits.maxMonthlyResumeImproves) {
    throw new ApiError(
      403,
      `Monthly AI improve quota reached. Free tier allows ${limits.maxMonthlyResumeImproves} improve calls per month.`,
      "QUOTA_EXCEEDED",
      { tier: userTier, currentUsage: currentMonthlyImproves, limit: limits.maxMonthlyResumeImproves }
    );
  }
  return true;
}

/**
 * Validates whether the user can run another resume import this month.
 * Backed by persistent ai_usage_events so deleting builder docs cannot bypass limits.
 * @param {string} userTier
 * @param {number} currentMonthlyImports
 * @returns {boolean}
 * @throws {ApiError}
 */
function assertResumeImportQuota(userTier = TIERS.FREE, currentMonthlyImports = 0) {
  const limits = getTierLimits(userTier);
  if (currentMonthlyImports >= limits.maxMonthlyResumeImports) {
    throw new ApiError(
      403,
      `Monthly resume import quota reached. Free tier allows ${limits.maxMonthlyResumeImports} imports per month.`,
      "QUOTA_EXCEEDED",
      { tier: userTier, currentUsage: currentMonthlyImports, limit: limits.maxMonthlyResumeImports }
    );
  }
  return true;
}

function getDsaDailyQuotaStatus(userTier = TIERS.FREE, currentDailySubmissions = 0) {
  const limits = getTierLimits(userTier);
  const used = Math.max(0, Number(currentDailySubmissions) || 0);
  const limit = limits.maxDailyDsaSubmissions;
  return {
    limit,
    used,
    remaining: Math.max(0, limit - used),
    window: "utc_day",
  };
}

/**
 * Validates whether the user can run another Judge0 DSA submission today (UTC day).
 * @param {string} userTier
 * @param {number} currentDailySubmissions
 * @returns {boolean}
 * @throws {ApiError}
 */
function assertDsaDailyQuota(userTier = TIERS.FREE, currentDailySubmissions = 0) {
  const limits = getTierLimits(userTier);
  const remaining = Math.max(0, limits.maxDailyDsaSubmissions - currentDailySubmissions);
  if (currentDailySubmissions >= limits.maxDailyDsaSubmissions) {
    throw new ApiError(
      403,
      `Daily Judge0 submission quota reached (${limits.maxDailyDsaSubmissions} per UTC day on ${limits.name}). ${remaining} submissions remaining today.`,
      "QUOTA_EXCEEDED",
      {
        tier: userTier,
        currentUsage: currentDailySubmissions,
        limit: limits.maxDailyDsaSubmissions,
        remaining,
      }
    );
  }
  return true;
}

/**
 * Validates whether the user remains under their monthly AI token quota.
 * @param {string} userTier
 * @param {number} currentMonthlyTokens
 * @returns {boolean}
 * @throws {ApiError}
 */
function assertMonthlyTokenQuota(userTier = TIERS.FREE, currentMonthlyTokens = 0) {
  const limits = getTierLimits(userTier);
  if (currentMonthlyTokens >= limits.monthlyTokenQuota) {
    throw new ApiError(
      403,
      `Monthly AI evaluation token quota reached (${limits.monthlyTokenQuota.toLocaleString()} tokens).`,
      "QUOTA_EXCEEDED",
      { tier: userTier, currentUsage: currentMonthlyTokens, limit: limits.monthlyTokenQuota }
    );
  }
  return true;
}

/**
 * Serializes quota-checked mutations per user by locking the user row inside
 * ONE PostgreSQL transaction before counting and inserting.
 * @param {string} userId
 * @param {(client: object) => Promise<any>} callback
 * @param {{ transactionFn?: Function }} [options]
 */
async function withUserQuotaLock(userId, callback, { transactionFn = withTransaction } = {}) {
  return transactionFn(async (client) => {
    await client.query("SELECT id FROM users WHERE id = $1 FOR UPDATE;", [userId]);
    return callback(client);
  });
}

/**
 * Returns a quota-lock runner that enforces a real DB transaction when wired
 * to real PostgreSQL models (or an explicit transactionFn), while staying DB-free
 * for isolated controller unit tests with mocked models.
 */
function createUserQuotaLockRunner({ withTransactionFn = null, useRealDbDefault = true } = {}) {
  if (withTransactionFn) {
    return (userId, callback) =>
      withUserQuotaLock(userId, callback, { transactionFn: withTransactionFn });
  }
  if (useRealDbDefault) {
    return (userId, callback) => withUserQuotaLock(userId, callback);
  }
  return (_userId, callback) => callback(NOOP_QUOTA_CLIENT);
}

module.exports = {
  TIERS,
  TIER_LIMITS,
  getTierLimits,
  assertInterviewQuota,
  clampQuestionsPerTier,
  assertResumeUploadQuota,
  assertResumeBuilderQuota,
  assertResumeImproveQuota,
  assertResumeImportQuota,
  assertDsaDailyQuota,
  getDsaDailyQuotaStatus,
  assertMonthlyTokenQuota,
  withUserQuotaLock,
  createUserQuotaLockRunner,
};
