const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const bcrypt = require("bcryptjs");
const express = require("express");
const cookieParser = require("cookie-parser");
const { pool } = require("../config/db");
const User = require("../models/User");
const Interview = require("../models/Interview");
const InterviewQuestion = require("../models/InterviewQuestion");
const InterviewAnswer = require("../models/InterviewAnswer");
const { env, validateEnv } = require("../config/env");
const { protect } = require("../middleware/authMiddleware");
const { generateToken } = require("../services/tokenService");
const { uploadDir } = require("../middleware/uploadMiddleware");
const { createOriginCheck } = require("../middleware/originCheckMiddleware");
const { createDeleteAccountHandler, removeUploadedResumeFiles } = require("../controllers/authController");
const { createSubmitCodeHandler } = require("../controllers/dsaController");
const { submitAnswerHandler } = require("../controllers/interviewController");
const { createLearningPlanHandlers } = require("../controllers/learningPlanController");
const { createResumeHandlers } = require("../controllers/resumeController");
const { getPrintableHtmlHandler } = require("../controllers/reportController");
const ApiError = require("../utils/ApiError");
const { errorHandler } = require("../middleware/errorMiddleware");
const app = require("../server");

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

const invoke = async ({ handler, method = "post", path = "/", body = {}, user, onError = errorHandler }) => {
  const app = express();
  app.use(express.json());
  app[method](path, (req, _res, next) => {
    req.user = user;
    req.params = { id: "owned-interview" };
    req.id = "security-test-request";
    next();
  }, handler);
  app.use(onError);
  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    listener.once("error", reject);
  });
  try {
    return await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method: method.toUpperCase(),
      headers: { "content-type": "application/json" },
      body: method === "get" ? undefined : JSON.stringify(body),
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
};

test("DSA production handler rejects identity fields and takes userId only from auth context", async () => {
  let submitted;
  let calls = 0;
  const handler = createSubmitCodeHandler(async (input) => {
    calls += 1;
    submitted = input;
    return { submissionId: "stubbed-submission" };
  });

  const rejected = await invoke({
    handler,
    body: { problemId: "problem-1", language: "javascript", code: "x", userId: "account-A" },
    user: { id: "account-B" },
  });
  assert.equal(rejected.status, 400);
  assert.equal(calls, 0);

  const accepted = await invoke({
    handler,
    body: { problemId: "problem-1", language: "javascript", code: "x" },
    user: { id: "account-B" },
  });
  assert.equal(accepted.status, 200);
  assert.deepEqual(submitted, { problemId: "problem-1", language: "javascript", code: "x", userId: "account-B" });
});

test("Interview answer handler returns 404 when owned interview has no in-interview question; never falls back to questionId", async () => {
  const originalFindInterview = Interview.findByIdAndUser;
  const originalFindQuestion = InterviewQuestion.findByInterviewAndPosition;
  const originalCreateAnswer = InterviewAnswer.createOrUpdate;
  let questionLookup;
  let answerCreated = false;
  Interview.findByIdAndUser = async (id, userId) => ({ id, user_id: userId, status: "in_progress", difficulty: "intermediate", target_role: "Engineer" });
  InterviewQuestion.findByInterviewAndPosition = async (interviewId, position) => {
    questionLookup = { interviewId, position };
    return null;
  };
  InterviewAnswer.createOrUpdate = async () => { answerCreated = true; };
  try {
    const response = await invoke({
      handler: submitAnswerHandler,
      body: { questionId: "question-owned-by-account-A", answerText: "answer", position: 1 },
      user: { id: "account-B" },
    });
    assert.equal(response.status, 404);
    assert.equal(questionLookup.interviewId, "owned-interview");
    assert.equal(questionLookup.position, 1);
    assert.equal(answerCreated, false);
  } finally {
    Interview.findByIdAndUser = originalFindInterview;
    InterviewQuestion.findByInterviewAndPosition = originalFindQuestion;
    InterviewAnswer.createOrUpdate = originalCreateAnswer;
  }
});

test("Printable report handler escapes all user and interview content before returning HTML", async () => {
  const originalGetDetails = Interview.getFullSessionDetails;
  Interview.getFullSessionDetails = async () => ({
    interview: { target_role: "<img src=x onerror=alert(1)>", difficulty: "<b>senior</b>", interview_type: "technical", status: "completed", question_limit: 1 },
    items: [{
      position: 1,
      category: "<svg onload=alert(2)>",
      question_text: "<script>question</script>",
      answer_text: "<script>answer</script>",
      scores: { overall: 90 },
      strengths: ["<script>strength</script>"],
      improvements: ["<script>improvement</script>"],
      ideal_answer: "<script>ideal</script>",
    }],
  });
  const app = express();
  app.get("/report", (req, _res, next) => {
    req.user = { id: "account-B", name: "<script>candidate</script>", email: "<img src=x>" };
    req.params = { id: "owned-interview" };
    next();
  }, getPrintableHtmlHandler);
  app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ message: error.message }));
  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    listener.once("error", reject);
  });
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/report`);
    const html = await response.text();
    assert.equal(response.status, 200);
    for (const raw of ["<script>", "<img", "<svg"]) assert.equal(html.includes(raw), false, `${raw} must not be emitted`);
    for (const escaped of ["&lt;script&gt;", "&lt;img", "&lt;svg"]) assert.equal(html.includes(escaped), true, `${escaped} should be present`);
  } finally {
    Interview.getFullSessionDetails = originalGetDetails;
    await new Promise((resolve) => server.close(resolve));
  }
});

test("Production error middleware returns generic 500 and logs redacted server details", async () => {
  const priorMode = env.NODE_ENV;
  const originalLog = console.error;
  const logged = [];
  env.NODE_ENV = "production";
  console.error = (...args) => logged.push(args.join(" "));
  try {
    const response = await invoke({
      handler: (_req, _res, next) => next(new Error("database failed with password=hunter2 Bearer abc.def.ghi")),
      user: { id: "account-B" },
    });
    const payload = await response.json();
    assert.equal(response.status, 500);
    assert.equal(payload.message, "Internal server error.");
    assert.equal(payload.error.code, "INTERNAL_SERVER_ERROR");
    assert.equal(payload.error.message, "Internal server error.");
    assert.equal(JSON.stringify(payload).includes("hunter2"), false);
    assert.equal(JSON.stringify(payload).includes("abc.def.ghi"), false);
    assert.match(logged.join(" "), /database failed/);
    assert.equal(logged.join(" ").includes("hunter2"), false);
    assert.equal(logged.join(" ").includes("abc.def.ghi"), false);
  } finally {
    env.NODE_ENV = priorMode;
    console.error = originalLog;
  }
});

test("Production startup validation enforces JWT_SECRET strength, HTTPS CLIENT_URL, and normalizes CLIENT_URLS", () => {
  const priorMode = process.env.NODE_ENV;
  const priorDb = process.env.DATABASE_URL;
  const priorSecret = process.env.JWT_SECRET;
  const priorClientUrls = process.env.CLIENT_URLS;
  const priorClientUrl = process.env.CLIENT_URL;
  const priorEnvMode = env.NODE_ENV;
  const priorEnvSecret = env.JWT_SECRET;
  const priorEnvDb = env.DATABASE_URL;
  const priorEnvClientUrls = env.CLIENT_URLS;
  const priorEnvClientUrl = env.CLIENT_URL;

  try {
    env.NODE_ENV = "production";
    process.env.NODE_ENV = "production";
    process.env.DATABASE_URL = "postgresql://user:pass@db.example.com:5432/appdb";
    env.DATABASE_URL = process.env.DATABASE_URL;
    process.env.JWT_SECRET = "strong-production-secret-at-least-32-bytes";
    env.JWT_SECRET = process.env.JWT_SECRET;
    delete process.env.CLIENT_URLS;
    delete process.env.CLIENT_URL;

    delete process.env.NODE_ENV;
    assert.throws(validateEnv, /NODE_ENV/);
    process.env.NODE_ENV = "production";
    assert.throws(validateEnv, /Production configuration requires CLIENT_URLS/);

    process.env.CLIENT_URLS = "http://app.example.com";
    assert.throws(validateEnv, /only valid HTTPS origins/);

    process.env.CLIENT_URLS = "https://app.example.com/, https://admin.example.com/";
    process.env.CLIENT_URL = "http://insecure.example.com";
    assert.throws(validateEnv, /Production CLIENT_URL must be a valid HTTPS origin/);

    process.env.CLIENT_URL = "https://app.example.com/";
    process.env.JWT_SECRET = "too-short-secret";
    assert.throws(validateEnv, /at least 32 characters/);

    process.env.JWT_SECRET = "replace-with-a-long-random-secret";
    assert.throws(validateEnv, /not a placeholder value/);

    process.env.JWT_SECRET = "prod-verified-strong-secret-over-32-characters";
    assert.doesNotThrow(validateEnv);
    assert.deepEqual(env.CLIENT_URLS, ["https://app.example.com", "https://admin.example.com"]);
    assert.equal(env.CLIENT_URL, "https://app.example.com");
  } finally {
    env.NODE_ENV = priorEnvMode;
    env.JWT_SECRET = priorEnvSecret;
    env.DATABASE_URL = priorEnvDb;
    env.CLIENT_URLS = priorEnvClientUrls;
    env.CLIENT_URL = priorEnvClientUrl;
    if (priorMode === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = priorMode;
    if (priorDb === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = priorDb;
    if (priorSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = priorSecret;
    if (priorClientUrls === undefined) delete process.env.CLIENT_URLS;
    else process.env.CLIENT_URLS = priorClientUrls;
    if (priorClientUrl === undefined) delete process.env.CLIENT_URL;
    else process.env.CLIENT_URL = priorClientUrl;
  }
});

test("Origin/Referer check enforces allowlist for Origin, Referer, cookie vs Bearer requests, NODE_ENV=test, webhooks, and GET", async () => {
  const buildCheckApp = (nodeEnv) => {
    const testApp = express();
    testApp.use(cookieParser());
    testApp.use(
      createOriginCheck({
        config: {
          NODE_ENV: nodeEnv,
          COOKIE_NAME: "rais_token",
          CLIENT_URLS: ["http://localhost:5173"],
        },
        webhookPrefixes: ["/api/billing/webhook"],
      })
    );
    testApp.get("/api/ping", (_req, res) => res.status(200).json({ ok: true }));
    testApp.post("/api/mutate", (_req, res) => res.status(200).json({ ok: true }));
    testApp.post("/api/billing/webhook", (_req, res) => res.status(200).json({ ok: true }));
    testApp.use(errorHandler);
    return testApp;
  };

  // Production / non-test enforcement cases
  const prodApp = buildCheckApp("production");
  const prodServer = await new Promise((resolve, reject) => {
    const l = prodApp.listen(0, "127.0.0.1", () => resolve(l));
    l.once("error", reject);
  });
  const baseUrl = `http://127.0.0.1:${prodServer.address().port}`;
  try {
    // 1. Safe GET requires no Origin/Referer
    const getRes = await fetch(`${baseUrl}/api/ping`);
    assert.equal(getRes.status, 200);

    // 2. Vite dev / allowed Origin succeeds
    const validOriginRes = await fetch(`${baseUrl}/api/mutate`, {
      method: "POST",
      headers: { Origin: "http://localhost:5173", Cookie: "rais_token=jwt123" },
    });
    assert.equal(validOriginRes.status, 200);

    // 3. Disallowed Origin or "null" Origin fails with 403
    const badOriginRes = await fetch(`${baseUrl}/api/mutate`, {
      method: "POST",
      headers: { Origin: "https://evil.example", Cookie: "rais_token=jwt123" },
    });
    assert.equal(badOriginRes.status, 403);
    const nullOriginRes = await fetch(`${baseUrl}/api/mutate`, {
      method: "POST",
      headers: { Origin: "null", Cookie: "rais_token=jwt123" },
    });
    assert.equal(nullOriginRes.status, 403);

    // 4. Allowed Referer (without Origin) succeeds; foreign Referer fails with 403
    const validRefererRes = await fetch(`${baseUrl}/api/mutate`, {
      method: "POST",
      headers: { Referer: "http://localhost:5173/profile", Cookie: "rais_token=jwt123" },
    });
    assert.equal(validRefererRes.status, 200);
    const badRefererRes = await fetch(`${baseUrl}/api/mutate`, {
      method: "POST",
      headers: { Referer: "https://evil.example/csrf.html", Cookie: "rais_token=jwt123" },
    });
    assert.equal(badRefererRes.status, 403);

    // 5. Cookie request with NO Origin and NO Referer in non-test fails with 403
    const cookieNoOriginRes = await fetch(`${baseUrl}/api/mutate`, {
      method: "POST",
      headers: { Cookie: "rais_token=jwt123" },
    });
    assert.equal(cookieNoOriginRes.status, 403);

    // 6. Non-cookie Bearer request with NO Origin and NO Referer is allowed
    const bearerNoOriginRes = await fetch(`${baseUrl}/api/mutate`, {
      method: "POST",
      headers: { Authorization: "Bearer api-token-xyz" },
    });
    assert.equal(bearerNoOriginRes.status, 200);

    // 7. Webhook path excluded even with foreign origin or no headers
    const webhookRes = await fetch(`${baseUrl}/api/billing/webhook`, {
      method: "POST",
      headers: { Origin: "https://api.razorpay.com" },
    });
    assert.equal(webhookRes.status, 200);
  } finally {
    await new Promise((resolve) => prodServer.close(resolve));
  }

  // 8. NODE_ENV=test allows cookie request without Origin/Referer for existing tests
  const testEnvApp = buildCheckApp("test");
  const testServer = await new Promise((resolve, reject) => {
    const l = testEnvApp.listen(0, "127.0.0.1", () => resolve(l));
    l.once("error", reject);
  });
  try {
    const res = await fetch(`http://127.0.0.1:${testServer.address().port}/api/mutate`, {
      method: "POST",
      headers: { Cookie: "rais_token=jwt123" },
    });
    assert.equal(res.status, 200);
  } finally {
    await new Promise((resolve) => testServer.close(resolve));
  }
});

test("Helmet enforces security headers, report-only CSP, and /api/health checks DB SELECT 1", async () => {
  const originalQuery = pool.query;
  let dbHealthy = true;
  pool.query = async (sql) => {
    if (!dbHealthy) throw new Error("DB down");
    if (String(sql).trim() === "SELECT 1") return { rows: [{ "?column?": 1 }] };
    return originalQuery.call(pool, sql);
  };
  const server = await new Promise((resolve, reject) => {
    const l = app.listen(0, "127.0.0.1", () => resolve(l));
    l.once("error", reject);
  });
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/health`);
    assert.equal(response.status, 200);
    const okJson = await response.json();
    assert.equal(okJson.database, "connected");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("x-frame-options"), "SAMEORIGIN");
    assert.equal(response.headers.get("cross-origin-resource-policy"), "cross-origin");
    assert.equal(response.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
    assert.equal(response.headers.get("x-powered-by"), null);

    // Enforcing CSP must not be emitted yet; Report-Only CSP allows Fonts + WebGL/Vite
    assert.equal(response.headers.get("content-security-policy"), null);
    const reportOnlyCsp = response.headers.get("content-security-policy-report-only") || "";
    assert.match(reportOnlyCsp, /https:\/\/fonts\.googleapis\.com/);
    assert.match(reportOnlyCsp, /https:\/\/fonts\.gstatic\.com/);
    assert.match(reportOnlyCsp, /blob:/);
    assert.match(reportOnlyCsp, /data:/);

    dbHealthy = false;
    const unhealthy = await fetch(`http://127.0.0.1:${server.address().port}/api/health`);
    assert.equal(unhealthy.status, 503);

    // CORS rejection must return 403 ApiError, not 500
    const corsDenied = await fetch(`http://127.0.0.1:${server.address().port}/api/health`, {
      headers: { Origin: "https://evil.example.net" },
    });
    assert.equal(corsDenied.status, 403);
  } finally {
    pool.query = originalQuery;
    await new Promise((resolve) => server.close(resolve));
  }
});

test("Delete account requires exact DELETE word + current password, removes all user table rows and disk files, leaving zero data", async () => {
  const targetUserId = "11111111-1111-4111-8111-111111111111";
  const otherUserId = "22222222-2222-4222-8222-222222222222";
  const passwordHash = await bcrypt.hash("CorrectPass123!", 4);
  const tempFileKey = `delete-test-${Date.now()}.pdf`;
  const tempFilePath = path.join(uploadDir, tempFileKey);
  await fs.promises.writeFile(tempFilePath, "%PDF-1.4\n%test");

  // Track records across every user-data table to assert complete deletion for targetUserId
  const store = {
    users: [{ id: targetUserId }, { id: otherUserId }],
    resumes: [
      { id: "r1", user_id: targetUserId, storage_key: tempFileKey },
      { id: "r2", user_id: targetUserId, storage_key: "builder-generated" },
      { id: "r3", user_id: otherUserId, storage_key: "other.pdf" },
    ],
    resume_documents: [{ id: "rd1", user_id: targetUserId }, { id: "rd2", user_id: otherUserId }],
    job_descriptions: [{ id: "j1", user_id: targetUserId }, { id: "j2", user_id: otherUserId }],
    resume_matches: [{ id: "m1", user_id: targetUserId }, { id: "m2", user_id: otherUserId }],
    interviews: [{ id: "int1", user_id: targetUserId }, { id: "int2", user_id: otherUserId }],
    interview_questions: [{ id: "q1", interview_id: "int1" }, { id: "q2", interview_id: "int2" }],
    interview_answers: [{ id: "ans1", question_id: "q1" }, { id: "ans2", question_id: "q2" }],
    answer_evaluations: [{ id: "ev1", answer_id: "ans1" }, { id: "ev2", answer_id: "ans2" }],
    interview_reports: [{ id: "rep1", user_id: targetUserId }, { id: "rep2", user_id: otherUserId }],
    learning_plans: [{ id: "lp1", user_id: targetUserId }, { id: "lp2", user_id: otherUserId }],
    learning_plan_items: [{ id: "lpi1", plan_id: "lp1" }, { id: "lpi2", plan_id: "lp2" }],
    coding_submissions: [{ id: "cs1", user_id: targetUserId }, { id: "cs2", user_id: otherUserId }],
    coding_test_results: [{ id: "ctr1", submission_id: "cs1" }, { id: "ctr2", submission_id: "cs2" }],
    ai_usage_events: [{ id: "ai1", user_id: targetUserId }, { id: "ai2", user_id: otherUserId }],
    auth_tokens: [{ id: "at1", user_id: targetUserId }, { id: "at2", user_id: otherUserId }],
  };

  const originalFindOne = User.findOne;
  const originalPoolConnect = pool.connect;

  User.findOne = (criteria = {}) => {
    const p = Promise.resolve(
      criteria.id === targetUserId
        ? new User({ id: targetUserId, name: "Test User", email: "t@example.com", password: passwordHash, role: "candidate" })
        : null
    );
    p.select = () => p;
    return p;
  };

  pool.connect = async () => ({
    release() {},
    async query(sql, params = []) {
      const s = String(sql).replace(/\s+/g, " ").trim();
      const uid = params[0];
      if (s === "BEGIN" || s === "COMMIT" || s === "ROLLBACK") return { rows: [] };
      if (s.startsWith("SELECT storage_key FROM resumes")) {
        return { rows: store.resumes.filter((r) => r.user_id === uid).map((r) => ({ storage_key: r.storage_key })) };
      }
      if (s.startsWith("DELETE FROM ai_usage_events")) store.ai_usage_events = store.ai_usage_events.filter((x) => x.user_id !== uid);
      else if (s.startsWith("DELETE FROM coding_test_results")) {
        const subIds = new Set(store.coding_submissions.filter((c) => c.user_id === uid).map((c) => c.id));
        store.coding_test_results = store.coding_test_results.filter((x) => !subIds.has(x.submission_id));
      } else if (s.startsWith("DELETE FROM coding_submissions")) store.coding_submissions = store.coding_submissions.filter((x) => x.user_id !== uid);
      else if (s.startsWith("DELETE FROM learning_plan_items")) {
        const planIds = new Set(store.learning_plans.filter((p) => p.user_id === uid).map((p) => p.id));
        store.learning_plan_items = store.learning_plan_items.filter((x) => !planIds.has(x.plan_id));
      } else if (s.startsWith("DELETE FROM learning_plans")) store.learning_plans = store.learning_plans.filter((x) => x.user_id !== uid);
      else if (s.startsWith("DELETE FROM interview_reports")) store.interview_reports = store.interview_reports.filter((x) => x.user_id !== uid);
      else if (s.startsWith("DELETE FROM answer_evaluations")) {
        const intIds = new Set(store.interviews.filter((i) => i.user_id === uid).map((i) => i.id));
        const qIds = new Set(store.interview_questions.filter((q) => intIds.has(q.interview_id)).map((q) => q.id));
        const aIds = new Set(store.interview_answers.filter((a) => qIds.has(a.question_id)).map((a) => a.id));
        store.answer_evaluations = store.answer_evaluations.filter((x) => !aIds.has(x.answer_id));
      } else if (s.startsWith("DELETE FROM interview_answers")) {
        const intIds = new Set(store.interviews.filter((i) => i.user_id === uid).map((i) => i.id));
        const qIds = new Set(store.interview_questions.filter((q) => intIds.has(q.interview_id)).map((q) => q.id));
        store.interview_answers = store.interview_answers.filter((x) => !qIds.has(x.question_id));
      } else if (s.startsWith("DELETE FROM interview_questions")) {
        const intIds = new Set(store.interviews.filter((i) => i.user_id === uid).map((i) => i.id));
        store.interview_questions = store.interview_questions.filter((x) => !intIds.has(x.interview_id));
      } else if (s.startsWith("DELETE FROM interviews")) store.interviews = store.interviews.filter((x) => x.user_id !== uid);
      else if (s.startsWith("DELETE FROM resume_matches")) store.resume_matches = store.resume_matches.filter((x) => x.user_id !== uid);
      else if (s.startsWith("DELETE FROM resume_documents")) store.resume_documents = store.resume_documents.filter((x) => x.user_id !== uid);
      else if (s.startsWith("DELETE FROM resumes")) store.resumes = store.resumes.filter((x) => x.user_id !== uid);
      else if (s.startsWith("DELETE FROM job_descriptions")) store.job_descriptions = store.job_descriptions.filter((x) => x.user_id !== uid);
      else if (s.startsWith("DELETE FROM auth_tokens")) store.auth_tokens = store.auth_tokens.filter((x) => x.user_id !== uid);
      else if (s.startsWith("DELETE FROM users")) store.users = store.users.filter((x) => x.id !== uid);
      return { rows: [] };
    },
  });

  const handler = createDeleteAccountHandler({ cleanupFiles: removeUploadedResumeFiles });
  const testApp = express();
  testApp.use(express.json());
  testApp.delete(
    "/api/auth/account",
    (req, _res, next) => { req.user = { id: targetUserId }; next(); },
    handler
  );
  testApp.use(errorHandler);
  const server = await new Promise((resolve, reject) => {
    const l = testApp.listen(0, "127.0.0.1", () => resolve(l));
    l.once("error", reject);
  });

  try {
    const port = server.address().port;

    // 1. Missing or lowercase confirmation word rejected
    const badConfirm = await fetch(`http://127.0.0.1:${port}/api/auth/account`, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirmationText: "delete", currentPassword: "CorrectPass123!" }),
    });
    assert.equal(badConfirm.status, 400);

    // 2. Wrong password rejected
    const badPass = await fetch(`http://127.0.0.1:${port}/api/auth/account`, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirmationText: "DELETE", currentPassword: "WrongPassword" }),
    });
    assert.equal(badPass.status, 401);
    assert.equal(fs.existsSync(tempFilePath), true);

    // 3. Exact DELETE + correct password removes all user rows across every table + file on disk
    const ok = await fetch(`http://127.0.0.1:${port}/api/auth/account`, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirmationText: "DELETE", currentPassword: "CorrectPass123!" }),
    });
    assert.equal(ok.status, 200);
    assert.match(ok.headers.get("set-cookie") || "", /rais_token=;/);
    assert.equal(fs.existsSync(tempFilePath), false, "Uploaded resume file must be unlinked from disk");

    // Verify 0 records remain for targetUserId and 1 remains for otherUserId in every table
    assert.equal(store.users.length, 1);
    assert.equal(store.users[0].id, otherUserId);
    for (const table of Object.keys(store)) {
      if (table === "users") continue;
      assert.equal(store[table].length, 1, `${table} must retain only non-deleted user rows`);
    }
  } finally {
    User.findOne = originalFindOne;
    pool.connect = originalPoolConnect;
    await fs.promises.unlink(tempFilePath).catch(() => {});
    await new Promise((resolve) => server.close(resolve));
  }
});

test("LearningPlan createPlanHandler rejects cross-user or broken sourceInterviewId (even with manual skillGaps)", async () => {
  const userBInterviewId = "11111111-1111-4111-8111-111111111111";
  const userAInterviewId = "22222222-2222-4222-8222-222222222222";
  let createdCount = 0;

  const handlers = createLearningPlanHandlers({
    interviewModel: {
      getFullSessionDetails: async (id, userId) => {
        if (id === "33333333-3333-4333-8333-333333333333") {
          throw new Error("DB lookup failure");
        }
        if (id === userAInterviewId && userId === "user-A") {
          return { interview: { id }, items: [] };
        }
        return null;
      },
    },
    planModel: {
      create: async (record) => {
        createdCount += 1;
        return { id: "plan-1", ...record };
      },
      createItems: async (_planId, items) => items,
    },
    generateRoadmapFn: async () => [],
  });

  // Cross-user attempt with non-empty skillGaps must still be rejected 404
  const crossRes = await invoke({
    handler: handlers.createPlanHandler,
    body: {
      targetRole: "Backend Engineer",
      sourceInterviewId: userBInterviewId,
      skillGaps: ["Redis"],
    },
    user: { id: "user-A" },
  });
  assert.equal(crossRes.status, 404);
  assert.equal(createdCount, 0);

  // Lookup errors must propagate (500), never silently swallowed
  const errRes = await invoke({
    handler: handlers.createPlanHandler,
    body: {
      targetRole: "Backend Engineer",
      sourceInterviewId: "33333333-3333-4333-8333-333333333333",
      skillGaps: ["Redis"],
    },
    user: { id: "user-A" },
  });
  assert.equal(errRes.status, 500);
  assert.equal(createdCount, 0);

  // Owned sourceInterviewId succeeds
  const ownRes = await invoke({
    handler: handlers.createPlanHandler,
    body: {
      targetRole: "Backend Engineer",
      sourceInterviewId: userAInterviewId,
      skillGaps: ["Redis"],
    },
    user: { id: "user-A" },
  });
  assert.equal(ownRes.status, 201);
  assert.equal(createdCount, 1);
});

test("Resume deleteResumeHandler reuses removeUploadedResumeFiles path containment to ignore traversal keys", async () => {
  const outsideFile = path.join(uploadDir, "..", "traversal_guard_probe.txt");
  const insideDir = path.join(uploadDir, "containment_test");
  await fs.promises.mkdir(insideDir, { recursive: true });
  await fs.promises.writeFile(outsideFile, "keep-me", "utf8");
  const safeFile = path.join(insideDir, "safe_resume.pdf");
  await fs.promises.writeFile(safeFile, "%PDF-1.4 test", "utf8");

  let activeKey = "../traversal_guard_probe.txt";
  const handlers = createResumeHandlers({
    resumeModel: {
      findByIdAndUser: async () => ({ id: "res-1", storage_key: activeKey }),
      hardDelete: async () => ({ id: "res-1" }),
    },
    baseUploadDir: insideDir,
  });

  try {
    const travRes = await invoke({
      handler: handlers.deleteResumeHandler,
      method: "delete",
      path: "/res-1",
      user: { id: "user-A" },
    });
    assert.equal(travRes.status, 200);
    assert.equal(fs.existsSync(outsideFile), true, "Path traversal key must never unlink outside file");

    activeKey = "safe_resume.pdf";
    const okRes = await invoke({
      handler: handlers.deleteResumeHandler,
      method: "delete",
      path: "/res-1",
      user: { id: "user-A" },
    });
    assert.equal(okRes.status, 200);
    assert.equal(fs.existsSync(safeFile), false, "Valid file inside uploadDir must be unlinked");

    // Deleting a resume after physical file was already deleted right after parse must still succeed cleanly
    const alreadyGoneRes = await invoke({
      handler: handlers.deleteResumeHandler,
      method: "delete",
      path: "/res-1",
      user: { id: "user-A" },
    });
    assert.equal(alreadyGoneRes.status, 200);
  } finally {
    await fs.promises.unlink(outsideFile).catch(() => {});
    await fs.promises.unlink(safeFile).catch(() => {});
    await fs.promises.rmdir(insideDir).catch(() => {});
  }
});

test("uploadResumeHandler deletes original uploaded file immediately after DB insert while keeping storage_key for delete safety", async () => {
  const tmpDir = await fs.promises.mkdtemp(path.join(uploadDir, "post-parse-unlink-"));
  const uploadedFile = path.join(tmpDir, "candidate_cv.pdf");
  await fs.promises.writeFile(uploadedFile, "%PDF-1.4\nNode.js PostgreSQL React", "utf8");
  let deletedRow = false;

  const handlers = createResumeHandlers({
    resumeModel: {
      countMonthlyUploadsByUser: async () => 0,
      create: async (record) => ({ id: "res-ephemeral-1", storage_key: record.storageKey, ...record }),
      findByIdAndUser: async () => ({ id: "res-ephemeral-1", storage_key: "candidate_cv.pdf" }),
      hardDelete: async () => { deletedRow = true; return { id: "res-ephemeral-1" }; },
    },
    validateSigFn: async () => true,
    extractTextFn: async () => "Candidate CV\nBuilt APIs with Node.js and PostgreSQL.",
    withTransactionFn: async (cb) => cb({ query: async () => ({ rows: [] }) }),
    baseUploadDir: tmpDir,
  });

  try {
    const res = await new Promise((resolve, reject) => {
      const req = {
        user: { id: "user-A", tier: "free" },
        file: {
          originalname: "candidate_cv.pdf",
          filename: "candidate_cv.pdf",
          path: uploadedFile,
          mimetype: "application/pdf",
          size: 32,
        },
      };
      const out = { statusCode: 200, body: null };
      const r = {
        status(code) { out.statusCode = code; return this; },
        json(payload) { out.body = payload; resolve(out); return this; },
      };
      handlers.uploadResumeHandler(req, r, reject);
    });

    assert.equal(res.statusCode, 201);
    assert.equal(fs.existsSync(uploadedFile), false, "Original uploaded file must be removed immediately after parsing and DB insert");
    assert.equal(res.body.data.storageKey, "candidate_cv.pdf");

    const delRes = await invoke({
      handler: handlers.deleteResumeHandler,
      method: "delete",
      path: "/res-ephemeral-1",
      user: { id: "user-A" },
    });
    assert.equal(delRes.status, 200);
    assert.equal(deletedRow, true);
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
});

test("authMiddleware rejects ?token= query parameter while preserving cookie and Bearer auth", async () => {
  const priorSecret = env.JWT_SECRET;
  const originalFindById = User.findById;
  env.JWT_SECRET = priorSecret || "test-jwt-secret-minimum-32-chars-ok";
  const uid = "44444444-4444-4444-8444-444444444444";
  User.findById = async () => new User({ id: uid, name: "Aria", email: "aria@example.com", role: "candidate", token_version: 1 });
  const token = generateToken({ id: uid, tokenVersion: 1 });

  const testApp = express();
  testApp.use(cookieParser());
  testApp.get("/whoami", protect, (req, res) => res.json({ id: req.user.id }));
  testApp.use(errorHandler);
  const server = await new Promise((resolve, reject) => {
    const l = testApp.listen(0, "127.0.0.1", () => resolve(l));
    l.once("error", reject);
  });
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const queryRes = await fetch(`${base}/whoami?token=${encodeURIComponent(token)}`);
    assert.equal(queryRes.status, 401);

    const headerRes = await fetch(`${base}/whoami`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(headerRes.status, 200);

    const cookieRes = await fetch(`${base}/whoami`, {
      headers: { Cookie: `${env.COOKIE_NAME}=${token}` },
    });
    assert.equal(cookieRes.status, 200);
  } finally {
    User.findById = originalFindById;
    env.JWT_SECRET = priorSecret;
    await new Promise((resolve) => server.close(resolve));
  }
});

test("SIGTERM graceful shutdown closes HTTP server and ends PostgreSQL pool", async () => {
  const events = [];
  const shutdown = app.createShutdownHandler({
    server: {
      close: (cb) => {
        events.push("server.close");
        cb();
      },
    },
    pool: {
      end: async () => {
        events.push("pool.end");
      },
    },
    exit: (code) => {
      events.push(`exit:${code}`);
    },
  });

  await shutdown();
  await shutdown();
  assert.deepEqual(events, ["server.close", "pool.end", "exit:0"]);
});

test("errorMiddleware limits duplicate-email message to email constraint and forwards sanitized ApiError details", async () => {
  const emailDupRes = await invoke({
    handler: (_req, _res, next) =>
      next(Object.assign(new Error("duplicate"), { code: "23505", constraint: "idx_users_email_unique" })),
    user: { id: "u1" },
  });
  const emailDupBody = await emailDupRes.json();
  assert.equal(emailDupRes.status, 409);
  assert.equal(emailDupBody.message, "An account with this email already exists.");

  const slugDupRes = await invoke({
    handler: (_req, _res, next) =>
      next(Object.assign(new Error("duplicate"), { code: "23505", constraint: "uq_interview_question_pos" })),
    user: { id: "u1" },
  });
  const slugDupBody = await slugDupRes.json();
  assert.equal(slugDupRes.status, 409);
  assert.equal(slugDupBody.error.code, "DUPLICATE_CONFLICT");
  assert.equal(slugDupBody.message.includes("email"), false);

  const priorMode = env.NODE_ENV;
  env.NODE_ENV = "production";
  try {
    const dsaDisabledRes = await invoke({
      handler: (_req, _res, next) =>
        next(
          new ApiError(503, "Execution disabled", "DSA_EXECUTION_DISABLED", {
            submissionId: "sub-123",
            secret: "top-secret",
            note: "Bearer abc.def.ghi",
          })
        ),
      user: { id: "u1" },
    });
    const dsaBody = await dsaDisabledRes.json();
    assert.equal(dsaDisabledRes.status, 503);
    assert.equal(dsaBody.error.details.submissionId, "sub-123");
    assert.equal(dsaBody.error.details.secret, "[REDACTED]");
    assert.equal(dsaBody.error.details.note.includes("abc.def.ghi"), false);
  } finally {
    env.NODE_ENV = priorMode;
  }
});

test("errorMiddleware strips stacks, file paths, and internal messages in production for 4xx/5xx and relativizes paths in development", async () => {
  const priorProcEnv = process.env.NODE_ENV;
  const repoRoot = path.resolve(__dirname, "../..");
  const absBackendFile = path.join(repoRoot, "backend", "controllers", "reportController.js");

  // 1. Production mode: no stack, no file paths, no internal messages for 4xx or 5xx
  process.env.NODE_ENV = "production";
  try {
    const err500Res = await invoke({
      handler: (_req, _res, next) => {
        const dbErr = new Error(`ECONNREFUSED 10.0.0.9:5432 while reading ${absBackendFile}:42`);
        dbErr.stack = `Error: ${dbErr.message}\n    at loadReport (${absBackendFile}:42:11)`;
        next(dbErr);
      },
    });
    const err500Text = await err500Res.text();
    const err500Json = JSON.parse(err500Text);
    assert.equal(err500Res.status, 500);
    assert.equal("stack" in err500Json, false, "Production 500 JSON must not expose stack");
    assert.equal(err500Json.message, "Internal server error.");
    assert.equal(err500Text.includes("ECONNREFUSED"), false);
    assert.equal(err500Text.includes(repoRoot), false);
    assert.equal(err500Text.includes("reportController.js"), false);

    const err400Res = await invoke({
      handler: (_req, _res, next) => {
        const bad400 = new ApiError(400, `ENOENT: failed to read ${absBackendFile}`, "BAD_INPUT", {
          trace: `at ${absBackendFile}:19:3`,
          stack: "should-be-redacted",
        });
        next(bad400);
      },
    });
    const err400Text = await err400Res.text();
    const err400Json = JSON.parse(err400Text);
    assert.equal(err400Res.status, 400);
    assert.equal("stack" in err400Json, false, "Production 4xx JSON must not expose stack");
    assert.equal(err400Text.includes(repoRoot), false, "Production 4xx must not leak repo path");
    assert.equal(err400Text.includes("ENOENT"), false, "Production 4xx must not expose internal FS message");
    assert.equal(err400Text.includes("reportController.js"), false);
  } finally {
    process.env.NODE_ENV = priorProcEnv;
  }

  // 2. Development mode: keep stack, replace absolute filesystem paths with relative paths
  process.env.NODE_ENV = "development";
  try {
    const devRes = await invoke({
      handler: (_req, _res, next) => {
        const err = new ApiError(404, "Interview session not found.", "INTERVIEW_NOT_FOUND");
        err.stack = `Error: Interview session not found.\n    at getPrintableHtmlHandler (${absBackendFile}:121:13)\n    at Layer.handle (C:\\Users\\DemoUser\\outside\\router.js:55:9)`;
        next(err);
      },
    });
    const devJson = await devRes.json();
    assert.equal(devRes.status, 404);
    assert.equal(typeof devJson.stack, "string", "Development mode must preserve stack");
    assert.equal(devJson.stack.includes("backend/controllers/reportController.js:121:13"), true);
    assert.equal(devJson.stack.includes(repoRoot), false, "Development stack must not include absolute repo root");
    assert.equal(devJson.stack.includes("C:\\Users\\DemoUser"), false, "Development stack must strip external absolute paths");
  } finally {
    process.env.NODE_ENV = priorProcEnv;
  }
});

(async () => {
  let failed = 0;
  for (const item of tests) {
    try {
      await item.fn();
      console.log(`[PASS] ${item.name}`);
    } catch (error) {
      failed += 1;
      console.error(`[FAIL] ${item.name}: ${error.stack || error.message}`);
    }
  }
  console.log(`Critical security regression tests: ${tests.length - failed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
})();
