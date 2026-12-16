const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const Dsa = require("../models/Dsa");
const { pool } = require("../config/db");
const dsaRoutes = require("../routes/dsaRoutes");
const ApiError = require("../utils/ApiError");
const {
  createSubmitCodeHandler,
  createGetProgressHandler,
  createGetProblemSubmissionsHandler,
} = require("../controllers/dsaController");
const { createDsaService, validateSubmission } = require("../services/dsaService");
const { createJudge0Runner, normalizeOutput } = require("../services/judge0Service");

const problemId = "16fd2706-8baf-433b-82eb-8c7fada847da";
const testProblem = {
  id: problemId,
  test_cases: [
    { input: "2\n", expected_output: "2\n" },
    { input: "4\n", expected_output: "4\n" },
  ],
  time_limit_ms: 500,
  memory_limit_kb: 32768,
};

const fakeModel = (overrides = {}) => ({
  listProblems: async () => [testProblem],
  findProblemById: async () => testProblem,
  createSubmission: async (record) => ({ id: "submission-1", created_at: "2026-10-22T00:00:00Z", ...record }),
  finishSubmission: async () => {},
  ...overrides,
});

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test("Submission insert binds finished_at as its own nullable timestamp parameter", async () => {
  const originalQuery = pool.query;
  const calls = [];
  pool.query = async (sql, values) => {
    calls.push({ sql, values });
    return { rows: [{ id: `submission-${calls.length}`, created_at: new Date("2026-10-22T00:00:00Z") }] };
  };

  try {
    await Dsa.createSubmission({ userId: "user-1", problemId, language: "javascript", code: "console.log(1)", status: "running" });
    await Dsa.createSubmission({ userId: "user-1", problemId, language: "javascript", code: "console.log(1)", status: "execution_disabled" });

    for (const { sql } of calls) {
      assert.match(sql, /VALUES\s*\(\$1,\s*\$2,\s*\$3,\s*\$4,\s*\$5,\s*\$6\)/);
      assert.doesNotMatch(sql, /CASE\s+WHEN\s+\$5\s*=/i);
    }

    assert.equal(calls[0].values[4], "running");
    assert.equal(calls[0].values[5], null);
    assert.equal(calls[1].values[4], "execution_disabled");
    assert.ok(calls[1].values[5] instanceof Date);
    assert.equal(Number.isNaN(calls[1].values[5].getTime()), false);
  } finally {
    pool.query = originalQuery;
  }
});

test("DSA input validation rejects invalid UUID, language, empty and oversized code", () => {
  assert.throws(() => validateSubmission({ problemId: "bad", language: "javascript", code: "x" }), { code: "INVALID_PROBLEM_ID" });
  assert.throws(() => validateSubmission({ problemId, language: "ruby", code: "x" }), { code: "UNSUPPORTED_LANGUAGE" });
  assert.throws(() => validateSubmission({ problemId, language: "python", code: " " }), { code: "CODE_REQUIRED" });
  assert.throws(() => validateSubmission({ problemId, language: "python", code: "x".repeat(50 * 1024 + 1) }), { code: "CODE_TOO_LARGE" });
});

test("Execution-off mode saves blocked submission and never calls runner", async () => {
  let savedStatus;
  let runnerCalled = false;
  const service = createDsaService({
    model: fakeModel({ createSubmission: async ({ status }) => { savedStatus = status; return { id: "saved-1" }; } }),
    runner: async () => { runnerCalled = true; },
    config: { DSA_EXECUTION_ENABLED: false, DSA_SECURITY_REVIEW_APPROVED: false },
  });
  await assert.rejects(service.submit({ userId: "user-1", problemId, language: "javascript", code: "console.log(2)" }), (error) => error instanceof ApiError && error.statusCode === 503 && error.code === "DSA_EXECUTION_DISABLED" && error.details.submissionId === "saved-1");
  assert.equal(savedStatus, "execution_disabled");
  assert.equal(runnerCalled, false);
});

test("Execution cannot run before the separate security review approval", async () => {
  let runnerCalled = false;
  const service = createDsaService({ model: fakeModel(), runner: async () => { runnerCalled = true; }, config: { DSA_EXECUTION_ENABLED: true, DSA_SECURITY_REVIEW_APPROVED: false } });
  await assert.rejects(service.submit({ userId: "u", problemId, language: "python", code: "print(1)" }), { code: "DSA_SECURITY_REVIEW_REQUIRED" });
  assert.equal(runnerCalled, false);
});

test("Enabled runner fails clearly when Judge0 URL or key is missing", async () => {
  const runner = createJudge0Runner({ config: { JUDGE0_API_URL: "", JUDGE0_API_KEY: "" } });
  await assert.rejects(runner({ code: "", language: "python", problem: testProblem }), { code: "JUDGE0_CONFIGURATION_MISSING" });
});

test("Approved execution config with missing Judge0 credentials saves a runner error, never success", async () => {
  let finishRecord;
  const service = createDsaService({
    model: fakeModel({ finishSubmission: async (record) => { finishRecord = record; } }),
    config: { DSA_EXECUTION_ENABLED: true, DSA_SECURITY_REVIEW_APPROVED: true, JUDGE0_API_URL: "", JUDGE0_API_KEY: "" },
  });
  await assert.rejects(service.submit({ userId: "u", problemId, language: "javascript", code: "console.log(1)" }), { code: "JUDGE0_CONFIGURATION_MISSING" });
  assert.equal(finishRecord.verdict, "runner_error");
  assert.deepEqual(finishRecord.results, []);
});

test("Judge0 adapter applies resource limits and returns each real stubbed test verdict", async () => {
  const calls = [];
  const fakeFetch = async (url, options = {}) => {
    options = { ...options, method: options.method || "GET" };
    calls.push({ url, options });
    if (options.method === "POST") return { ok: true, json: async () => ({ token: `token-${calls.filter((c) => c.options.method === "POST").length}` }) };
    const caseIndex = calls.filter((c) => c.options.method === "GET").length;
    const stdout = caseIndex === 1 ? "2\n" : "WRONG\n";
    return { ok: true, json: async () => ({ status: { id: 3, description: "Accepted" }, stdout: Buffer.from(stdout).toString("base64"), time: "0.012", memory: 2048 }) };
  };
  const runner = createJudge0Runner({ fetchImpl: fakeFetch, config: { JUDGE0_API_URL: "https://judge.example/api", JUDGE0_API_KEY: "test-key" }, wait: async () => {} });
  const result = await runner({ code: "console.log(2)", language: "javascript", problem: testProblem });
  assert.equal(result.verdict, "wrong_answer");
  assert.deepEqual(result.results.map((item) => item.passed), [true, false]);
  const submittedPayload = JSON.parse(calls[0].options.body);
  assert.equal(submittedPayload.cpu_time_limit, 0.5);
  assert.equal(submittedPayload.memory_limit, 32768);
  assert.equal(submittedPayload.language_id, 63);
  assert.equal(calls.filter((call) => call.options.method === "POST").length, 2);
  assert.equal(normalizeOutput("x\r\n"), "x");
});

test("Submission service persists actual result and maps DB result into response", async () => {
  let finished;
  const service = createDsaService({
    model: fakeModel({ finishSubmission: async (record) => { finished = record; } }),
    runner: async () => ({ verdict: "accepted", results: [{ case: 1, passed: true }], passed: 2, total: 2, executionMs: 10, memoryKb: 1024 }),
    config: { DSA_EXECUTION_ENABLED: true, DSA_SECURITY_REVIEW_APPROVED: true },
  });
  const response = await service.submit({ userId: "user-1", problemId, language: "javascript", code: "console.log(2)" });
  assert.equal(response.verdict, "accepted");
  assert.equal(response.submissionId, "submission-1");
  assert.equal(finished.submissionId, "submission-1");
  assert.equal(finished.executionMs, 10);
});

test("GET /api/dsa/problems returns the database catalogue through the Express route", async () => {
  const originalListProblems = Dsa.listProblems;
  Dsa.listProblems = async () => [{ id: problemId, slug: "two-sum", title: "Two Sum", difficulty: "Easy", topics: ["Arrays"] }];
  const app = express();
  app.use("/api/dsa", dsaRoutes);
  app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ success: false, message: error.message }));
  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    listener.once("error", reject);
  });
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/dsa/problems`);
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.data[0].slug, "two-sum");
    console.log(`HTTP ${response.status} GET /api/dsa/problems -> ${JSON.stringify(payload)}`);
  } finally {
    Dsa.listProblems = originalListProblems;
    await new Promise((resolve) => server.close(resolve));
  }
});

test("Additive SQL migration has valid JSONB catalogue payloads and seed rows", () => {
  const sql = fs.readFileSync(path.join(__dirname, "../migrations/001_dsa_runner.sql"), "utf8");
  const expression = new RegExp(String.raw`\$json\$([\s\S]*?)\$json\$::jsonb`, "g");
  const jsonValues = [...sql.matchAll(expression)].map((match) => JSON.parse(match[1]));
  assert.equal(jsonValues.length, 15);
  assert.match(sql, /ON CONFLICT \(slug\) DO NOTHING/);
  assert.match(sql, /ALTER TABLE coding_submissions|ALTER TABLE coding_test_results/);
});

test("Judge0 adapter returns bounded compile/stderr errorDetail without exposing hidden test expectations", async () => {
  const longStderr = `${"SyntaxError: unexpected token\n".repeat(30)}`;
  const fakeFetch = async (_url, options = {}) => {
    if ((options.method || "GET") === "POST") return { ok: true, json: async () => ({ token: "tok-err" }) };
    return {
      ok: true,
      json: async () => ({
        status: { id: 6, description: "Compilation Error" },
        compile_output: Buffer.from(longStderr).toString("base64"),
        time: "0.005",
        memory: 1024,
      }),
    };
  };
  const runner = createJudge0Runner({
    fetchImpl: fakeFetch,
    config: { JUDGE0_API_URL: "https://judge0-ce.p.rapidapi.com", JUDGE0_API_KEY: "key-1" },
    wait: async () => {},
  });
  const result = await runner({ code: "bad(", language: "javascript", problem: testProblem });
  assert.equal(result.verdict, "compilation_error");
  assert.equal(result.results[0].passed, false);
  assert.ok(result.results[0].errorDetail.startsWith("SyntaxError: unexpected token"));
  assert.ok(result.results[0].errorDetail.length <= 403);
  assert.equal(JSON.stringify(result).includes("expected_output"), false);
});

test("DSA progress aggregation computes solvedIds, attemptedIds, and executionReady cleanly", async () => {
  const secondId = "22222222-2222-4222-8222-222222222222";
  const service = createDsaService({
    model: fakeModel({
      getUserProgress: async (uid) => {
        assert.equal(uid, "user-42");
        return [
          { question_id: problemId, solved: true, attempts: 2 },
          { question_id: secondId, solved: false, attempts: 1 },
        ];
      },
    }),
    config: {
      DSA_EXECUTION_ENABLED: true,
      DSA_SECURITY_REVIEW_APPROVED: true,
      JUDGE0_API_URL: "https://judge0-ce.p.rapidapi.com",
      JUDGE0_API_KEY: "rapid-key",
    },
  });
  const progress = await service.getUserProgress("user-42");
  assert.deepEqual(progress.solvedIds, [problemId]);
  assert.deepEqual(progress.attemptedIds, [secondId]);
  assert.equal(progress.solvedCount, 1);
  assert.equal(progress.attemptedCount, 1);
  assert.equal(progress.executionReady, true);
});

test("DSA problem submissions enforces valid UUID, problem existence, and user scoping", async () => {
  let queriedUser = null;
  let queriedProblem = null;
  const service = createDsaService({
    model: fakeModel({
      findProblemById: async (id) => (id === problemId ? testProblem : null),
      listUserSubmissions: async (uid, pid) => {
        queriedUser = uid;
        queriedProblem = pid;
        return [{ id: "sub-1", status: "accepted" }];
      },
    }),
  });

  await assert.rejects(() => service.getProblemSubmissions({ userId: "u1", problemId: "bad-id" }), { code: "INVALID_PROBLEM_ID" });
  await assert.rejects(() => service.getProblemSubmissions({ userId: "u1", problemId: "99999999-9999-4999-8999-999999999999" }), { code: "PROBLEM_NOT_FOUND" });
  const rows = await service.getProblemSubmissions({ userId: "u1", problemId });
  assert.equal(queriedUser, "u1");
  assert.equal(queriedProblem, problemId);
  assert.equal(rows.length, 1);
});

test("Progress and submissions handlers take userId strictly from req.user and reject unauthenticated requests on Express router", async () => {
  const unauthApp = express();
  unauthApp.use("/api/dsa", dsaRoutes);
  unauthApp.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ success: false, message: error.message }));
  const unauthServer = await new Promise((resolve, reject) => {
    const l = unauthApp.listen(0, "127.0.0.1", () => resolve(l));
    l.once("error", reject);
  });
  try {
    const r1 = await fetch(`http://127.0.0.1:${unauthServer.address().port}/api/dsa/progress`);
    const r2 = await fetch(`http://127.0.0.1:${unauthServer.address().port}/api/dsa/problems/${problemId}/submissions`);
    assert.equal(r1.status, 401);
    assert.equal(r2.status, 401);
  } finally {
    await new Promise((resolve) => unauthServer.close(resolve));
  }

  let capturedProgressUser = null;
  let capturedSubInput = null;
  const authedApp = express();
  authedApp.get(
    "/progress",
    (req, _res, next) => { req.user = { id: "user-A" }; next(); },
    createGetProgressHandler(async (uid) => { capturedProgressUser = uid; return { solvedCount: 2 }; })
  );
  authedApp.get(
    "/problems/:id/submissions",
    (req, _res, next) => { req.user = { id: "user-A" }; next(); },
    createGetProblemSubmissionsHandler(async (input) => { capturedSubInput = input; return [{ id: "s1" }]; })
  );
  const authedServer = await new Promise((resolve, reject) => {
    const l = authedApp.listen(0, "127.0.0.1", () => resolve(l));
    l.once("error", reject);
  });
  try {
    const pRes = await fetch(`http://127.0.0.1:${authedServer.address().port}/progress`);
    const sRes = await fetch(`http://127.0.0.1:${authedServer.address().port}/problems/${problemId}/submissions`);
    assert.equal(pRes.status, 200);
    assert.equal(sRes.status, 200);
    assert.equal(capturedProgressUser, "user-A");
    assert.deepEqual(capturedSubInput, { userId: "user-A", problemId });
  } finally {
    await new Promise((resolve) => authedServer.close(resolve));
  }
});

test("Judge0 adapter uses wait=true single call per case, stops on first failure, and reports clear 429/403 quota/auth errors", async () => {
  const calls = [];
  const threeCaseProblem = {
    id: problemId,
    test_cases: [
      { input: "1\n", expected_output: "1\n" },
      { input: "2\n", expected_output: "2\n" },
      { input: "3\n", expected_output: "3\n" },
    ],
    time_limit_ms: 1000,
    memory_limit_kb: 65536,
  };

  const syncRunner = createJudge0Runner({
    fetchImpl: async (url, options = {}) => {
      calls.push({ url, method: options.method || "GET" });
      const idx = calls.length;
      const stdout = idx === 1 ? "1\n" : "999\n";
      return {
        ok: true,
        json: async () => ({
          token: `sync-tok-${idx}`,
          status: { id: 3, description: "Accepted" },
          stdout: Buffer.from(stdout).toString("base64"),
          time: "0.010",
          memory: 1500,
        }),
      };
    },
    config: { JUDGE0_API_URL: "https://judge0-ce.p.rapidapi.com", JUDGE0_API_KEY: "test-key" },
    wait: async () => {},
  });

  const syncResult = await syncRunner({ code: "console.log(1)", language: "javascript", problem: threeCaseProblem });
  assert.equal(syncResult.verdict, "wrong_answer");
  assert.equal(calls.length, 2, "Should stop after first failing test case (case 2) without polling GETs");
  assert.equal(calls.every((c) => c.method === "POST" && c.url.includes("wait=true")), true);

  const runner429 = createJudge0Runner({
    fetchImpl: async () => ({ ok: false, status: 429 }),
    config: { JUDGE0_API_URL: "https://judge0-ce.p.rapidapi.com", JUDGE0_API_KEY: "test-key" },
  });
  await assert.rejects(
    runner429({ code: "print(1)", language: "python", problem: threeCaseProblem }),
    (err) => err.statusCode === 429 && err.code === "JUDGE0_QUOTA_EXCEEDED" && /429|quota/i.test(err.message)
  );

  const runner403 = createJudge0Runner({
    fetchImpl: async () => ({ ok: false, status: 403 }),
    config: { JUDGE0_API_URL: "https://judge0-ce.p.rapidapi.com", JUDGE0_API_KEY: "bad-key" },
  });
  await assert.rejects(
    runner403({ code: "print(1)", language: "python", problem: threeCaseProblem }),
    (err) => err.statusCode === 502 && err.code === "JUDGE0_AUTH_FAILED" && /403|JUDGE0_API_KEY/i.test(err.message)
  );
});

test("Daily Judge0 quota blocks 16th free submission, counts non-dispatched config failures as excluded, and exposes remaining quota", async () => {
  let storedCount = 14;
  let runnerCalls = 0;
  let lockActive = false;
  let runnerSawLock = false;
  let lastFinish = null;
  let progressRows = [];

  const service = createDsaService({
    model: fakeModel({
      getUserProgress: async () => progressRows,
      countDailyRunnerSubmissions: async () => storedCount,
      createSubmission: async ({ status }) => {
        if (status === "running") {
          storedCount += 1;
        }
        return { id: `sub-${storedCount}`, created_at: "2026-12-16T00:00:00Z", status };
      },
      finishSubmission: async (record) => {
        lastFinish = record;
        if (record.runnerReference === "not_dispatched") {
          storedCount -= 1;
        }
      },
    }),
    withTransactionFn: async (cb) => {
      lockActive = true;
      try {
        return await cb({ query: async () => ({ rows: [] }) });
      } finally {
        lockActive = false;
      }
    },
    runner: async () => {
      runnerCalls += 1;
      if (lockActive) runnerSawLock = true;
      return { verdict: "accepted", results: [{ case: 1, passed: true }], passed: 2, total: 2, executionMs: 5, memoryKb: 512 };
    },
    config: { DSA_EXECUTION_ENABLED: true, DSA_SECURITY_REVIEW_APPROVED: true, JUDGE0_API_URL: "https://judge.example", JUDGE0_API_KEY: "key" },
  });

  // 15th submission succeeds and releases transaction lock before calling Judge0
  const okRes = await service.submit({ userId: "u-free", userTier: "free", problemId, language: "javascript", code: "console.log(2)" });
  assert.equal(okRes.verdict, "accepted");
  assert.equal(okRes.dsaQuota.used, 15);
  assert.equal(okRes.dsaQuota.remaining, 0);
  assert.equal(okRes.dsaQuota.limit, 15);
  assert.equal(runnerSawLock, false, "Quota lock must be released before Judge0 HTTP call");

  // 16th free submission is blocked atomically with 403 QUOTA_EXCEEDED without calling Judge0
  await assert.rejects(
    () => service.submit({ userId: "u-free", userTier: "free", problemId, language: "javascript", code: "console.log(2)" }),
    (err) => err.statusCode === 403 && err.code === "QUOTA_EXCEEDED" && err.details.limit === 15 && err.details.remaining === 0
  );
  assert.equal(runnerCalls, 1);

  // Validation errors and pro tier do not fail under free quota
  await assert.rejects(
    () => service.submit({ userId: "u-free", userTier: "free", problemId, language: "javascript", code: "   " }),
    { code: "CODE_REQUIRED" }
  );
  const proProgress = await service.getUserProgress("u-pro", "pro");
  assert.equal(proProgress.dsaQuota.limit, 100);

  // Missing Judge0 credentials marks runnerReference = 'not_dispatched' so count excludes it in SQL
  const unconfiguredService = createDsaService({
    model: fakeModel({
      countDailyRunnerSubmissions: async () => 0,
      finishSubmission: async (record) => { lastFinish = record; },
    }),
    withTransactionFn: async (cb) => cb({ query: async () => ({ rows: [] }) }),
    config: { DSA_EXECUTION_ENABLED: true, DSA_SECURITY_REVIEW_APPROVED: true, JUDGE0_API_URL: "", JUDGE0_API_KEY: "" },
  });
  await assert.rejects(
    () => unconfiguredService.submit({ userId: "u-unconf", userTier: "free", problemId, language: "javascript", code: "console.log(1)" }),
    { code: "JUDGE0_CONFIGURATION_MISSING" }
  );
  assert.equal(lastFinish.verdict, "runner_error");
  assert.equal(lastFinish.runnerReference, "not_dispatched");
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
  console.log(`DSA runner tests: ${tests.length - failed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
})();
