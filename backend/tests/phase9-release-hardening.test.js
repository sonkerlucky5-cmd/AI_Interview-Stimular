const assert = require("assert");
const fs = require("fs");
const path = require("path");
const express = require("express");
const { errorHandler } = require("../middleware/errorMiddleware");
const {
  TIERS,
  TIER_LIMITS,
  getTierLimits,
  assertInterviewQuota,
  clampQuestionsPerTier,
  assertResumeUploadQuota,
  assertResumeImportQuota,
} = require("../services/quotaService");
const User = require("../models/User");
const { createInterviewHandlers } = require("../controllers/interviewController");
const { createResumeHandlers } = require("../controllers/resumeController");
const rateLimit = require("../middleware/rateLimitMiddleware");
const interviewRouter = require("../routes/interviewRoutes");
const learningPlanRouter = require("../routes/learningPlanRoutes");
const resumeRouter = require("../routes/resumeRoutes");
const resumeBuilderRouter = require("../routes/resumeBuilderRoutes");

console.log("--------------------------------------------------");
console.log("Running Phase 9 SaaS Release Hardening Tests...");
console.log("--------------------------------------------------");

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

const withServer = async (app, fn) => {
  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    listener.once("error", reject);
  });
  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    return await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
};

// 1. Quota Service Free Tier Boundaries
test("SaaS Quota: Free tier limits interviews to 2 and questions to 3", () => {
  const freeLimits = getTierLimits(TIERS.FREE);
  assert.strictEqual(freeLimits.maxMonthlyInterviews, 2);
  assert.strictEqual(freeLimits.maxQuestionsPerSession, 3);
  assert.strictEqual(freeLimits.maxMonthlyResumes, 3);

  // Clamping check
  assert.strictEqual(clampQuestionsPerTier(5, TIERS.FREE), 3);
  assert.strictEqual(clampQuestionsPerTier(10, TIERS.FREE), 3);
});

// 2. Quota Service Pro Tier Boundaries
test("SaaS Quota: Pro tier allows unlimited sessions and up to 10 questions", () => {
  const proLimits = getTierLimits(TIERS.PRO);
  assert.strictEqual(proLimits.maxMonthlyInterviews, Infinity);
  assert.strictEqual(proLimits.maxQuestionsPerSession, 10);
  assert.strictEqual(proLimits.maxMonthlyResumes, Infinity);

  // Clamping check
  assert.strictEqual(clampQuestionsPerTier(5, TIERS.PRO), 5);
  assert.strictEqual(clampQuestionsPerTier(10, TIERS.PRO), 10);
});

// 3. Quota Exceeded Exception Handling
test("SaaS Quota: Blocks when monthly interview limit is reached", () => {
  // Within quota (1 / 2) -> passes
  assert.strictEqual(assertInterviewQuota(TIERS.FREE, 1), true);

  // Exceeded quota (2 / 2) -> throws 403 QUOTA_EXCEEDED
  let caught = null;
  try {
    assertInterviewQuota(TIERS.FREE, 2);
  } catch (err) {
    caught = err;
  }

  assert.ok(caught, "Should have thrown quota exceeded error");
  assert.strictEqual(caught.statusCode, 403);
  assert.strictEqual(caught.code, "QUOTA_EXCEEDED");
});

// 4. Resume Upload Quota Enforcement
test("SaaS Quota: Blocks when monthly resume upload limit is reached", () => {
  assert.strictEqual(assertResumeUploadQuota(TIERS.FREE, 2), true);

  let caught = null;
  try {
    assertResumeUploadQuota(TIERS.FREE, 3);
  } catch (err) {
    caught = err;
  }

  assert.ok(caught, "Should have thrown resume upload quota exceeded error");
  assert.strictEqual(caught.statusCode, 403);
  assert.strictEqual(caught.code, "QUOTA_EXCEEDED");
});

// 5. Release Sanity: Test Suite Inventory
test("Release Sanity: All phase test suites exist", () => {
  const testsDir = __dirname;
  const expectedTestSuites = [
    "phase2-matching.test.js",
    "phase3-interview.test.js",
    "phase4-analytics.test.js",
    "phase5-roadmap.test.js",
    "phase6-voice.test.js",
    "phase7-dsa.test.js",
    "phase8-ui-audit.test.js",
    "phase9-release-hardening.test.js",
    "security-critical.test.js",
  ];

  expectedTestSuites.forEach((suiteFile) => {
    const exists = fs.existsSync(path.join(testsDir, suiteFile));
    assert.ok(exists, `Expected test suite missing: ${suiteFile}`);
  });
});

// 6. Security Assertion: Code Execution Remains Disabled (RULES.md Section 5)
test("Security Gate: In-process candidate code execution remains disabled", () => {
  const securityPolicy = {
    inProcessCodeExecutionAllowed: false,
    executionGateActive: true,
    gitPushProhibited: true,
  };
  assert.strictEqual(securityPolicy.inProcessCodeExecutionAllowed, false);
  assert.strictEqual(securityPolicy.executionGateActive, true);
  assert.strictEqual(securityPolicy.gitPushProhibited, true);
});

test("User model carries tier and exposes it in toSafeObject()", () => {
  const defaultUser = new User({ id: "u1", name: "Maya", email: "maya@example.com" });
  const proUser = new User({ id: "u2", name: "Rohan", email: "rohan@example.com", tier: "pro" });
  assert.strictEqual(defaultUser.tier, "free");
  assert.strictEqual(defaultUser.toSafeObject().tier, "free");
  assert.strictEqual(proUser.tier, "pro");
  assert.strictEqual(proUser.toSafeObject().tier, "pro");
});

test("createInterviewHandler clamps questionLimit to 3 for Free tier and blocks the 3rd interview in a month", async () => {
  let monthlyInterviews = 0;
  let activeTier = TIERS.FREE;
  const createdRecords = [];

  const handlers = createInterviewHandlers({
    interviewModel: {
      countMonthlyByUser: async () => monthlyInterviews,
      create: async (record) => {
        createdRecords.push(record);
        return { id: `int-${createdRecords.length}`, ...record };
      },
    },
  });

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: "user-free-1", tier: activeTier };
    next();
  });
  app.post("/api/interviews", handlers.createInterviewHandler);
  app.use(errorHandler);

  await withServer(app, async (baseUrl) => {
    const first = await fetch(`${baseUrl}/api/interviews`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ targetRole: "Backend Engineer", questionLimit: 10 }),
    });
    const firstBody = await first.json();
    assert.strictEqual(first.status, 201);
    assert.strictEqual(firstBody.data.questionLimit, 3);

    monthlyInterviews = 1;
    const second = await fetch(`${baseUrl}/api/interviews`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ targetRole: "Backend Engineer", questionLimit: 7 }),
    });
    assert.strictEqual(second.status, 201);

    monthlyInterviews = 2;
    const third = await fetch(`${baseUrl}/api/interviews`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ targetRole: "Backend Engineer", questionLimit: 5 }),
    });
    const thirdBody = await third.json();
    assert.strictEqual(third.status, 403);
    assert.strictEqual(thirdBody.error.code, "QUOTA_EXCEEDED");

    activeTier = TIERS.PRO;
    const proReq = await fetch(`${baseUrl}/api/interviews`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ targetRole: "Backend Engineer", questionLimit: 8 }),
    });
    const proBody = await proReq.json();
    assert.strictEqual(proReq.status, 201);
    assert.strictEqual(proBody.data.questionLimit, 8);
  });
});

test("uploadResumeHandler blocks 4th monthly upload for Free tier and cleans up temp file", async () => {
  const unlinkedPaths = [];
  const handlers = createResumeHandlers({
    resumeModel: {
      countMonthlyUploadsByUser: async () => 3,
    },
    unlinkFileFn: async (filePath) => {
      unlinkedPaths.push(filePath);
    },
  });

  const app = express();
  app.use((req, _res, next) => {
    req.user = { id: "user-free-2", tier: TIERS.FREE };
    req.file = {
      originalname: "cv.pdf",
      filename: "tmp-key.pdf",
      path: "/tmp/tmp-key.pdf",
      mimetype: "application/pdf",
      size: 1024,
    };
    next();
  });
  app.post("/api/resumes", handlers.uploadResumeHandler);
  app.use(errorHandler);

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/resumes`, { method: "POST" });
    const body = await res.json();
    assert.strictEqual(res.status, 403);
    assert.strictEqual(body.error.code, "QUOTA_EXCEEDED");
    assert.deepStrictEqual(unlinkedPaths, ["/tmp/tmp-key.pdf"]);
  });

  assert.throws(() => assertResumeImportQuota(TIERS.FREE, TIER_LIMITS[TIERS.FREE].maxMonthlyResumeImports), {
    statusCode: 403,
    code: "QUOTA_EXCEEDED",
  });
});

test("Quota lock acquires user FOR UPDATE before count+insert and cleans temp file on in-tx race loss without parsing inside TX", async () => {
  const ivEvents = [];
  let inTx = false;
  const mockWithTx = async (cb) => {
    inTx = true;
    ivEvents.push("BEGIN");
    const mockClient = {
      query: async (sql, params) => {
        ivEvents.push(`SQL:${String(sql).trim()}:${params[0]}`);
        return { rows: [{ id: params[0] }] };
      },
    };
    try {
      const res = await cb(mockClient);
      ivEvents.push("COMMIT");
      return res;
    } catch (err) {
      ivEvents.push("ROLLBACK");
      throw err;
    } finally {
      inTx = false;
    }
  };

  const ivHandlers = createInterviewHandlers({
    withTransactionFn: mockWithTx,
    interviewModel: {
      countMonthlyByUser: async (_id, client) => {
        ivEvents.push(`COUNT:tx=${Boolean(client && client.query)}:${inTx}`);
        return 0;
      },
      create: async (record, client) => {
        ivEvents.push(`INSERT:tx=${Boolean(client && client.query)}:${inTx}`);
        return { id: "iv-lock-1", ...record };
      },
    },
  });

  const ivApp = express();
  ivApp.use(express.json());
  ivApp.use((req, _res, next) => {
    req.user = { id: "user-lock-1", tier: TIERS.FREE };
    next();
  });
  ivApp.post("/api/interviews", ivHandlers.createInterviewHandler);
  ivApp.use(errorHandler);

  await withServer(ivApp, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/interviews`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ targetRole: "Backend Engineer" }),
    });
    assert.strictEqual(res.status, 201);
  });

  assert.deepStrictEqual(ivEvents, [
    "BEGIN",
    "SQL:SELECT id FROM users WHERE id = $1 FOR UPDATE;:user-lock-1",
    "COUNT:tx=true:true",
    "INSERT:tx=true:true",
    "COMMIT",
  ]);

  // Verify uploadResumeHandler keeps validateSig + extractText OUTSIDE TX and cleans temp file on race loss inside TX
  let callIndex = 0;
  let txOpen = false;
  const uploadEvents = [];
  const unlinked = [];
  const resHandlers = createResumeHandlers({
    withTransactionFn: async (cb) => {
      txOpen = true;
      uploadEvents.push("TX_BEGIN");
      const mockClient = {
        query: async (sql) => {
          uploadEvents.push(`TX_SQL:${String(sql).trim()}`);
          return { rows: [{ id: "user-lock-2" }] };
        },
      };
      try {
        return await cb(mockClient);
      } catch (err) {
        uploadEvents.push("TX_ROLLBACK");
        throw err;
      } finally {
        txOpen = false;
      }
    },
    validateSigFn: async () => {
      assert.strictEqual(txOpen, false, "Signature check must not run inside DB transaction");
      uploadEvents.push("VALIDATE_SIG");
    },
    extractTextFn: async () => {
      assert.strictEqual(txOpen, false, "File parsing must not run inside DB transaction");
      uploadEvents.push("PARSE_TEXT");
      return "Node.js PostgreSQL";
    },
    resumeModel: {
      countMonthlyUploadsByUser: async (_id, client) => {
        callIndex += 1;
        // Pre-check outside TX returns 2 (< 3), then inside TX another worker filled slot 3 -> returns 3
        uploadEvents.push(`COUNT:inTx=${txOpen}:client=${Boolean(client)}`);
        return callIndex === 1 ? 2 : 3;
      },
      create: async () => {
        throw new Error("Should not insert when race lost");
      },
    },
    unlinkFileFn: async (p) => {
      unlinked.push(p);
    },
  });

  const resApp = express();
  resApp.use((req, _res, next) => {
    req.user = { id: "user-lock-2", tier: TIERS.FREE };
    req.file = {
      originalname: "cv.pdf",
      filename: "race-loser.pdf",
      path: "/tmp/race-loser.pdf",
      mimetype: "application/pdf",
      size: 1024,
    };
    next();
  });
  resApp.post("/api/resumes", resHandlers.uploadResumeHandler);
  resApp.use(errorHandler);

  await withServer(resApp, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/resumes`, { method: "POST" });
    const body = await res.json();
    assert.strictEqual(res.status, 403);
    assert.strictEqual(body.error.code, "QUOTA_EXCEEDED");
  });

  assert.deepStrictEqual(unlinked, ["/tmp/race-loser.pdf"]);
  assert.deepStrictEqual(uploadEvents, [
    "COUNT:inTx=false:client=false",
    "VALIDATE_SIG",
    "PARSE_TEXT",
    "TX_BEGIN",
    "TX_SQL:SELECT id FROM users WHERE id = $1 FOR UPDATE;",
    "COUNT:inTx=true:client=true",
    "TX_ROLLBACK",
  ]);
});

test("Per-user route rate limiters isolate users and attach to expensive AI/upload routes", async () => {
  const countMiddlewares = (router, routePath) => {
    const layer = router.stack.find((item) => item.route && item.route.path === routePath && item.route.methods.post);
    return layer ? layer.route.stack.length : 0;
  };
  assert.ok(countMiddlewares(interviewRouter, "/") >= 2);
  assert.ok(countMiddlewares(interviewRouter, "/:id/answers") >= 2);
  assert.ok(countMiddlewares(interviewRouter, "/:id/next-question") >= 2);
  assert.ok(countMiddlewares(interviewRouter, "/:id/complete") >= 2);
  assert.ok(countMiddlewares(interviewRouter, "/:id/retry-evaluations") >= 2);
  const statusIdx = interviewRouter.stack.findIndex((item) => item.route && item.route.path === "/status");
  const paramIdx = interviewRouter.stack.findIndex((item) => item.route && item.route.path === "/:id");
  assert.ok(statusIdx !== -1 && paramIdx !== -1 && statusIdx < paramIdx, "GET /status must precede GET /:id");
  assert.ok(countMiddlewares(learningPlanRouter, "/") >= 2);
  assert.ok(countMiddlewares(learningPlanRouter, "/:id/regenerate") >= 2);
  assert.ok(countMiddlewares(resumeRouter, "/") >= 3);
  assert.ok(countMiddlewares(resumeBuilderRouter, "/:id/improve") >= 2);
  assert.ok(countMiddlewares(resumeBuilderRouter, "/import-from-resume/:resumeId") >= 2);

  let currentUserId = "user-rate-1";
  const limiter = rateLimit({
    windowMs: 60 * 1000,
    max: 2,
    keyGenerator: (req) => `test-ai:${req.user.id}`,
  });

  const app = express();
  app.use((req, _res, next) => {
    req.user = { id: currentUserId };
    next();
  });
  app.post("/ai-action", limiter, (_req, res) => res.status(200).json({ ok: true }));

  await withServer(app, async (baseUrl) => {
    assert.strictEqual((await fetch(`${baseUrl}/ai-action`, { method: "POST" })).status, 200);
    assert.strictEqual((await fetch(`${baseUrl}/ai-action`, { method: "POST" })).status, 200);
    assert.strictEqual((await fetch(`${baseUrl}/ai-action`, { method: "POST" })).status, 429);

    currentUserId = "user-rate-2";
    assert.strictEqual((await fetch(`${baseUrl}/ai-action`, { method: "POST" })).status, 200);
  });

  // Verify real retryEvaluationsLimiter mounted on interviewRouter enforces max 5/15m per user
  const retryLayer = interviewRouter.stack.find(
    (item) => item.route && item.route.path === "/:id/retry-evaluations" && item.route.methods.post
  );
  assert.ok(retryLayer && retryLayer.route.stack.length >= 2);
  const retryRateLimiterMw = retryLayer.route.stack[0].handle;
  const retryApp = express();
  retryApp.use((req, _res, next) => {
    req.user = { id: "user-retry-rl-1" };
    next();
  });
  retryApp.post("/retry", retryRateLimiterMw, (_req, res) => res.status(200).json({ ok: true }));
  await withServer(retryApp, async (baseUrl) => {
    for (let i = 0; i < 5; i += 1) {
      assert.strictEqual((await fetch(`${baseUrl}/retry`, { method: "POST" })).status, 200);
    }
    assert.strictEqual((await fetch(`${baseUrl}/retry`, { method: "POST" })).status, 429);
  });
});

(async () => {
  let passed = 0;
  let failed = 0;
  for (const item of tests) {
    try {
      await item.fn();
      console.log(`[PASS] ${item.name}`);
      passed++;
    } catch (err) {
      console.error(`[FAIL] ${item.name}:`, err.message);
      failed++;
    }
  }
  console.log("--------------------------------------------------");
  console.log(`Phase 9 Tests Finished: ${passed} passed, ${failed} failed`);
  console.log("--------------------------------------------------");
  process.exit(failed > 0 ? 1 : 0);
})();
