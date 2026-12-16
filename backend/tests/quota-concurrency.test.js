const assert = require("node:assert/strict");
const crypto = require("crypto");
const express = require("express");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Client, Pool } = require("pg");
const { errorHandler } = require("../middleware/errorMiddleware");
const Interview = require("../models/Interview");
const Resume = require("../models/Resume");
const ResumeDocument = require("../models/ResumeDocument");
const Dsa = require("../models/Dsa");
const { createInterviewHandlers } = require("../controllers/interviewController");
const { createResumeHandlers } = require("../controllers/resumeController");
const { createResumeBuilderHandlers } = require("../controllers/resumeBuilderController");
const { createDsaService } = require("../services/dsaService");
const { createDsaHandlers } = require("../controllers/dsaController");
const { runMigrationsAll } = require("../scripts/run-migrations");
const { TIERS } = require("../services/quotaService");
const {
  readEnvFileDatabaseUrl,
  extractDatabaseName,
  assertSafeIntegrationTarget,
  buildDbUrlForDatabase,
} = require("./migrations-integration.test");

const ENV_FILE_PATH = path.resolve(__dirname, "../.env");
const REAL_MIGRATIONS_DIR = path.resolve(__dirname, "../migrations");
const silentLogger = { log: () => {}, error: () => {} };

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

const makeTxRunner = (pool, { onTxStart = null, onTxEnd = null, lockTimeoutMs = null } = {}) => async (callback) => {
  const client = await pool.connect();
  if (onTxStart) onTxStart();
  try {
    await client.query("BEGIN");
    if (lockTimeoutMs) {
      await client.query("SELECT set_config('lock_timeout', $1, true);", [`${lockTimeoutMs}ms`]);
    }
    const result = await callback(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Preserve original error
    }
    throw err;
  } finally {
    if (onTxEnd) onTxEnd();
    client.release();
  }
};

const createUser = async (pool, suffix, tier = TIERS.FREE) => {
  const { rows } = await pool.query(
    "INSERT INTO users (name, email, password, tier) VALUES ($1, $2, $3, $4) RETURNING id, tier",
    [`Quota User ${suffix}`, `quota_${suffix}@example.com`, "$2a$10$hashplaceholder000000000000000000000000000", tier]
  );
  return rows[0];
};

const seedUploadedResume = async (pool, userId, fileName = "Sample_CV.pdf") => {
  const { rows } = await pool.query(
    `
      INSERT INTO resumes (user_id, file_name, storage_key, mime_type, size_bytes, parsed_text, extracted_data)
      VALUES ($1, $2, $3, 'application/pdf', 2048, $4, $5::jsonb)
      RETURNING id;
    `,
    [
      userId,
      fileName,
      `test_${crypto.randomBytes(6).toString("hex")}.pdf`,
      "Jordan Patel\nSoftware Engineer\nSUMMARY\nBuilt Node.js APIs and PostgreSQL services.\nSKILLS\nLanguages: JavaScript, SQL\nFrameworks: Node.js, PostgreSQL",
      JSON.stringify({ skills: ["JavaScript", "SQL", "Node.js", "PostgreSQL"] }),
    ]
  );
  return rows[0].id;
};

console.log("--------------------------------------------------");
console.log("Running PostgreSQL Quota Concurrency Tests...");
console.log("--------------------------------------------------");

const run = async () => {
  const envFileUrl = readEnvFileDatabaseUrl(ENV_FILE_PATH);
  const protectedEnvDbName = extractDatabaseName(envFileUrl);
  const baseConnectionUrl = process.env.TEST_POSTGRES_URL || envFileUrl || process.env.DATABASE_URL;
  const dbName = `nexa_test_${Date.now()}_quota_${crypto.randomBytes(4).toString("hex")}`.toLowerCase();

  assertSafeIntegrationTarget({
    baseUrl: baseConnectionUrl,
    targetDbName: dbName,
    protectedEnvDbName,
    nodeEnv: process.env.NODE_ENV || "test",
  });

  const maintenanceUrl = buildDbUrlForDatabase(baseConnectionUrl, "postgres");
  const adminClient = new Client({ connectionString: maintenanceUrl, ssl: false });
  await adminClient.connect();

  let createdDb = false;
  const tempDirs = [];
  let passed = 0;
  const pass = (msg) => {
    passed += 1;
    console.log(`[PASS] ${msg}`);
  };

  try {
    await adminClient.query(`CREATE DATABASE "${dbName}"`);
    createdDb = true;
    const throwawayUrl = buildDbUrlForDatabase(baseConnectionUrl, dbName);

    await runMigrationsAll({
      databaseUrl: throwawayUrl,
      nodeEnv: "test",
      migrationsDir: REAL_MIGRATIONS_DIR,
      logger: silentLogger,
    });

    const pool = new Pool({ connectionString: throwawayUrl, ssl: false, max: 16 });
    const tmpUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), "nexa-quota-uploads-"));
    tempDirs.push(tmpUploadDir);

    try {
      // Pre-warm pool connections so concurrent HTTP bursts contend simultaneously
      const warmClients = await Promise.all(Array.from({ length: 12 }, () => pool.connect()));
      warmClients.forEach((c) => c.release());

      let parseDuringTx = 0;
      let geminiDuringTx = 0;
      let judgeDuringTx = 0;
      let activeTxCount = 0;
      let trackSingleOverlap = false;

      const withTx = makeTxRunner(pool, {
        onTxStart: () => {
          activeTxCount += 1;
        },
        onTxEnd: () => {
          activeTxCount -= 1;
        },
      });

      const boundInterviewModel = {
        create: (data, db = pool) => Interview.create(data, db),
        countMonthlyByUser: (uid, db = pool) => Interview.countMonthlyByUser(uid, db),
      };
      const boundResumeModel = {
        create: (data, db = pool) => Resume.create(data, db),
        countMonthlyUploadsByUser: (uid, db = pool) => Resume.countMonthlyUploadsByUser(uid, db),
        findByIdAndUser: (id, uid, db = pool) => Resume.findByIdAndUser(id, uid, db),
      };
      const boundDocModel = {
        create: (data, db = pool) => ResumeDocument.create(data, db),
        countByUser: (uid, db = pool) => ResumeDocument.countByUser(uid, db),
        countMonthlyImportEvents: (uid, db = pool) => ResumeDocument.countMonthlyImportEvents(uid, db),
        recordUsageEvent: (evt, db = pool) => ResumeDocument.recordUsageEvent(evt, db),
      };
      const boundDsaModel = {
        listProblems: () => Dsa.listProblems(pool),
        findProblemById: (id) => Dsa.findProblemById(id, pool),
        createSubmission: (data, db = pool) => Dsa.createSubmission(data, db),
        countDailyRunnerSubmissions: (uid, db = pool) => Dsa.countDailyRunnerSubmissions(uid, db),
        finishSubmission: (data) => Dsa.finishSubmission(data, withTx),
        getUserProgress: (uid) => Dsa.getUserProgress(uid, pool),
        listUserSubmissions: (uid, qid) => Dsa.listUserSubmissions(uid, qid),
      };

      const dsaService = createDsaService({
        model: boundDsaModel,
        withTransactionFn: withTx,
        config: {
          DSA_EXECUTION_ENABLED: true,
          DSA_SECURITY_REVIEW_APPROVED: true,
          JUDGE0_API_URL: "https://judge.example",
          JUDGE0_API_KEY: "test-key",
        },
        runner: async () => {
          if (trackSingleOverlap && activeTxCount > 0) judgeDuringTx += 1;
          await new Promise((r) => setTimeout(r, 15));
          if (trackSingleOverlap && activeTxCount > 0) judgeDuringTx += 1;
          return {
            verdict: "accepted",
            runnerReference: "judge-tok-1",
            results: [{ case: 1, passed: true }],
            passed: 1,
            total: 1,
            executionMs: 12,
            memoryKb: 1024,
          };
        },
      });
      const dsaHandlers = createDsaHandlers(dsaService);

      const ivHandlers = createInterviewHandlers({
        withTransactionFn: withTx,
        interviewModel: boundInterviewModel,
        resumeModel: boundResumeModel,
      });

      const resHandlers = createResumeHandlers({
        withTransactionFn: withTx,
        resumeModel: boundResumeModel,
        validateSigFn: async () => true,
        extractTextFn: async () => {
          if (trackSingleOverlap && activeTxCount > 0) parseDuringTx += 1;
          await new Promise((r) => setTimeout(r, 15));
          if (trackSingleOverlap && activeTxCount > 0) parseDuringTx += 1;
          return "Jordan Patel\nNode.js PostgreSQL React Docker";
        },
      });

      const rbHandlers = createResumeBuilderHandlers({
        withTransactionFn: withTx,
        docModel: boundDocModel,
        resumeModel: boundResumeModel,
        importFn: async () => {
          if (trackSingleOverlap && activeTxCount > 0) geminiDuringTx += 1;
          await new Promise((r) => setTimeout(r, 15));
          if (trackSingleOverlap && activeTxCount > 0) geminiDuringTx += 1;
          return {
            data: {
              personal: { name: "Jordan Patel", links: [] },
              summary: "Backend Engineer",
              experience: [],
              projects: [],
              education: [],
              skills: ["Node.js", "PostgreSQL"],
              certifications: [],
            },
            source: "gemini",
            provider: "google",
            model: "gemini-2.5-flash",
            inputTokens: 120,
            outputTokens: 80,
          };
        },
      });

      const fileRegistry = new Map();
      const userRegistry = new Map();

      const app = express();
      app.use(express.json());
      app.use((req, _res, next) => {
        const uid = req.headers["x-test-user-id"];
        req.user = userRegistry.get(uid);
        req.id = String(req.headers["x-test-req-id"] || "concurrency-req");
        const fileId = req.headers["x-test-file-id"];
        if (fileId) {
          req.file = fileRegistry.get(fileId);
        }
        next();
      });
      app.post("/api/interviews", ivHandlers.createInterviewHandler);
      app.post("/api/resumes", resHandlers.uploadResumeHandler);
      app.post("/api/resume-builder", rbHandlers.createDocumentHandler);
      app.post("/api/resume-builder/import-from-resume/:resumeId", rbHandlers.importFromUploadedResumeHandler);
      app.post("/api/dsa/submit", dsaHandlers.submitCodeHandler);
      app.get("/api/dsa/progress", dsaHandlers.getProgressHandler);
      app.use(errorHandler);

      await withServer(app, async (baseUrl) => {
        // 0. Prove slow file parsing and Gemini import occur strictly OUTSIDE DB transaction
        trackSingleOverlap = true;
        const slowUser = await createUser(pool, `slow_${crypto.randomBytes(3).toString("hex")}`);
        userRegistry.set(slowUser.id, slowUser);
        const slowResumeId = await seedUploadedResume(pool, slowUser.id);

        const slowFileId = crypto.randomBytes(4).toString("hex");
        const slowFilePath = path.join(tmpUploadDir, `${slowFileId}.pdf`);
        fs.writeFileSync(slowFilePath, "%PDF-1.4\n%test\n");
        fileRegistry.set(slowFileId, {
          originalname: "slow.pdf",
          filename: `${slowFileId}.pdf`,
          path: slowFilePath,
          mimetype: "application/pdf",
          size: 16,
        });

        const slowUpRes = await fetch(`${baseUrl}/api/resumes`, {
          method: "POST",
          headers: { "x-test-user-id": slowUser.id, "x-test-file-id": slowFileId },
        });
        assert.equal(slowUpRes.status, 201);

        const slowImpRes = await fetch(`${baseUrl}/api/resume-builder/import-from-resume/${slowResumeId}`, {
          method: "POST",
          headers: { "x-test-user-id": slowUser.id },
        });
        assert.equal(slowImpRes.status, 201);
        const { rows: problemRows } = await pool.query("SELECT id FROM coding_questions WHERE is_active = true LIMIT 1");
        assert.ok(problemRows.length > 0, "Expected seeded active problem in coding_questions");
        const sampleProblemId = problemRows[0].id;
        const slowDsaRes = await fetch(`${baseUrl}/api/dsa/submit`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-test-user-id": slowUser.id },
          body: JSON.stringify({ problemId: sampleProblemId, language: "javascript", code: "console.log(1)" }),
        });
        assert.equal(slowDsaRes.status, 200);
        assert.equal(parseDuringTx, 0, "File parsing must execute outside transaction");
        assert.equal(geminiDuringTx, 0, "Gemini call must execute outside transaction");
        assert.equal(judgeDuringTx, 0, "Judge0 call must execute outside transaction");
        trackSingleOverlap = false;
        pass("Verified slow file parsing, Gemini import, and Judge0 call never hold open DB transactions");

        const ROUNDS = 3;

        // 1. Interview creation: 3 rounds x 10 concurrent creates (free limit = 2)
        for (let round = 1; round <= ROUNDS; round += 1) {
          const user = await createUser(pool, `iv_r${round}_${crypto.randomBytes(3).toString("hex")}`);
          userRegistry.set(user.id, user);

          const responses = await Promise.all(
            Array.from({ length: 10 }, (_, idx) =>
              fetch(`${baseUrl}/api/interviews`, {
                method: "POST",
                headers: {
                  "content-type": "application/json",
                  "x-test-user-id": user.id,
                  "x-test-req-id": `iv-r${round}-${idx}`,
                },
                body: JSON.stringify({ targetRole: "Backend Engineer", questionLimit: 5 }),
              }).then(async (r) => ({ status: r.status, body: await r.json() }))
            )
          );

          const ok = responses.filter((r) => r.status === 201);
          const blocked = responses.filter((r) => r.status === 403 && r.body?.error?.code === "QUOTA_EXCEEDED");
          const dbCountRes = await pool.query("SELECT COUNT(*)::int AS cnt FROM interviews WHERE user_id = $1", [user.id]);

          assert.equal(ok.length, 2, `Interview round ${round}: expected 2 created, got ${ok.length}`);
          assert.equal(blocked.length, 8, `Interview round ${round}: expected 8 QUOTA_EXCEEDED, got ${blocked.length}`);
          assert.equal(dbCountRes.rows[0].cnt, 2, `Interview round ${round}: DB must have strictly 2 rows`);
        }
        pass(`Interview creation concurrency passed ${ROUNDS} rounds x 10 requests (strictly 2/10 created each round)`);

        // 2. Resume upload: 3 rounds x 10 concurrent uploads (free limit = 3) + temp cleanup
        for (let round = 1; round <= ROUNDS; round += 1) {
          const user = await createUser(pool, `up_r${round}_${crypto.randomBytes(3).toString("hex")}`);
          userRegistry.set(user.id, user);

          const tempPaths = [];
          const fileIds = Array.from({ length: 10 }, (_, idx) => {
            const fid = `up_${round}_${idx}_${crypto.randomBytes(3).toString("hex")}`;
            const fpath = path.join(tmpUploadDir, `${fid}.pdf`);
            fs.writeFileSync(fpath, "%PDF-1.4\n%concurrent-upload\n");
            tempPaths.push(fpath);
            fileRegistry.set(fid, {
              originalname: `resume_${idx}.pdf`,
              filename: `${fid}.pdf`,
              path: fpath,
              mimetype: "application/pdf",
              size: 32,
            });
            return fid;
          });

          const responses = await Promise.all(
            fileIds.map((fid, idx) =>
              fetch(`${baseUrl}/api/resumes`, {
                method: "POST",
                headers: {
                  "x-test-user-id": user.id,
                  "x-test-file-id": fid,
                  "x-test-req-id": `up-r${round}-${idx}`,
                },
              }).then(async (r) => ({ status: r.status, body: await r.json(), path: fileRegistry.get(fid).path }))
            )
          );

          const ok = responses.filter((r) => r.status === 201);
          const blocked = responses.filter((r) => r.status === 403 && r.body?.error?.code === "QUOTA_EXCEEDED");
          const dbCountRes = await pool.query("SELECT COUNT(*)::int AS cnt FROM resumes WHERE user_id = $1", [user.id]);

          assert.equal(ok.length, 3, `Resume upload round ${round}: expected 3 created, got ${ok.length}`);
          assert.equal(blocked.length, 7, `Resume upload round ${round}: expected 7 QUOTA_EXCEEDED, got ${blocked.length}`);
          assert.equal(dbCountRes.rows[0].cnt, 3, `Resume upload round ${round}: DB must have strictly 3 rows`);
          for (const rej of blocked) {
            assert.equal(fs.existsSync(rej.path), false, `Rejected upload temp file must be cleaned up: ${rej.path}`);
          }
          for (const win of ok) {
            assert.equal(fs.existsSync(win.path), false, `Committed upload file must be deleted right after DB parse/insert: ${win.path}`);
          }
        }
        pass(`Resume upload concurrency passed ${ROUNDS} rounds x 10 requests (strictly 3/10 created + all 10 temp/parsed files deleted each round)`);

        // 3. Builder document creation: 3 rounds x 10 concurrent creates (free limit = 2)
        for (let round = 1; round <= ROUNDS; round += 1) {
          const user = await createUser(pool, `rb_r${round}_${crypto.randomBytes(3).toString("hex")}`);
          userRegistry.set(user.id, user);

          const responses = await Promise.all(
            Array.from({ length: 10 }, (_, idx) =>
              fetch(`${baseUrl}/api/resume-builder`, {
                method: "POST",
                headers: {
                  "content-type": "application/json",
                  "x-test-user-id": user.id,
                  "x-test-req-id": `rb-r${round}-${idx}`,
                },
                body: JSON.stringify({ title: `Builder Doc ${idx}` }),
              }).then(async (r) => ({ status: r.status, body: await r.json() }))
            )
          );

          const ok = responses.filter((r) => r.status === 201);
          const blocked = responses.filter((r) => r.status === 403 && r.body?.error?.code === "QUOTA_EXCEEDED");
          const dbCountRes = await pool.query("SELECT COUNT(*)::int AS cnt FROM resume_documents WHERE user_id = $1", [user.id]);

          assert.equal(ok.length, 2, `Builder create round ${round}: expected 2 created, got ${ok.length}`);
          assert.equal(blocked.length, 8, `Builder create round ${round}: expected 8 QUOTA_EXCEEDED, got ${blocked.length}`);
          assert.equal(dbCountRes.rows[0].cnt, 2, `Builder create round ${round}: DB must have strictly 2 rows`);
        }
        pass(`Builder document creation concurrency passed ${ROUNDS} rounds x 10 requests (strictly 2/10 created each round)`);

        // 4A. Builder resume import (doc limit = 2): 3 rounds x 10 concurrent imports
        for (let round = 1; round <= ROUNDS; round += 1) {
          const user = await createUser(pool, `impA_r${round}_${crypto.randomBytes(3).toString("hex")}`);
          userRegistry.set(user.id, user);
          const srcResumeId = await seedUploadedResume(pool, user.id, `Source_${round}.pdf`);

          const responses = await Promise.all(
            Array.from({ length: 10 }, (_, idx) =>
              fetch(`${baseUrl}/api/resume-builder/import-from-resume/${srcResumeId}`, {
                method: "POST",
                headers: {
                  "x-test-user-id": user.id,
                  "x-test-req-id": `impA-r${round}-${idx}`,
                },
              }).then(async (r) => ({ status: r.status, body: await r.json() }))
            )
          );

          const ok = responses.filter((r) => r.status === 201);
          const blocked = responses.filter((r) => r.status === 403 && r.body?.error?.code === "QUOTA_EXCEEDED");
          const docsRes = await pool.query("SELECT COUNT(*)::int AS cnt FROM resume_documents WHERE user_id = $1", [user.id]);
          const evtsRes = await pool.query(
            "SELECT COUNT(*)::int AS cnt FROM ai_usage_events WHERE user_id = $1 AND feature = 'resume_import'",
            [user.id]
          );

          assert.equal(ok.length, 2, `Import doc-limit round ${round}: expected 2 created, got ${ok.length}`);
          assert.equal(blocked.length, 8, `Import doc-limit round ${round}: expected 8 QUOTA_EXCEEDED, got ${blocked.length}`);
          assert.equal(docsRes.rows[0].cnt, 2);
          assert.equal(evtsRes.rows[0].cnt, 2);
        }

        // 4B. Builder resume import (monthly anti-bypass limit = 5 when 4 prior events exist): 3 rounds x 10 requests -> strictly 1 succeeds
        for (let round = 1; round <= ROUNDS; round += 1) {
          const user = await createUser(pool, `impB_r${round}_${crypto.randomBytes(3).toString("hex")}`);
          userRegistry.set(user.id, user);
          const srcResumeId = await seedUploadedResume(pool, user.id, `AntiBypass_${round}.pdf`);

          for (let e = 0; e < 4; e += 1) {
            await pool.query(
              "INSERT INTO ai_usage_events (user_id, feature, provider, model, status) VALUES ($1, 'resume_import', 'fallback', 'deterministic', 'success')",
              [user.id]
            );
          }

          const responses = await Promise.all(
            Array.from({ length: 10 }, (_, idx) =>
              fetch(`${baseUrl}/api/resume-builder/import-from-resume/${srcResumeId}`, {
                method: "POST",
                headers: {
                  "x-test-user-id": user.id,
                  "x-test-req-id": `impB-r${round}-${idx}`,
                },
              }).then(async (r) => ({ status: r.status, body: await r.json() }))
            )
          );

          const ok = responses.filter((r) => r.status === 201);
          const blocked = responses.filter((r) => r.status === 403 && r.body?.error?.code === "QUOTA_EXCEEDED");
          const docsRes = await pool.query("SELECT COUNT(*)::int AS cnt FROM resume_documents WHERE user_id = $1", [user.id]);
          const evtsRes = await pool.query(
            "SELECT COUNT(*)::int AS cnt FROM ai_usage_events WHERE user_id = $1 AND feature = 'resume_import'",
            [user.id]
          );

          assert.equal(ok.length, 1, `Import monthly-cap round ${round}: expected 1 created, got ${ok.length}`);
          assert.equal(blocked.length, 9, `Import monthly-cap round ${round}: expected 9 QUOTA_EXCEEDED, got ${blocked.length}`);
          assert.equal(docsRes.rows[0].cnt, 1);
          assert.equal(evtsRes.rows[0].cnt, 5);
        }
        pass(`Resume import concurrency passed ${ROUNDS} rounds each for doc-limit (2/10) and monthly import-cap (1/10)`);

        // 5. Cross-user isolation: locking userA must NOT block userB across 3 rounds
        for (let round = 1; round <= ROUNDS; round += 1) {
          const userA = await createUser(pool, `lockA_r${round}_${crypto.randomBytes(3).toString("hex")}`);
          const userB = await createUser(pool, `lockB_r${round}_${crypto.randomBytes(3).toString("hex")}`);
          userRegistry.set(userA.id, userA);
          userRegistry.set(userB.id, userB);
          const userBResumeId = await seedUploadedResume(pool, userB.id, `UserB_${round}.pdf`);

          const lockHolder = await pool.connect();
          try {
            await lockHolder.query("BEGIN");
            await lockHolder.query("SELECT id FROM users WHERE id = $1 FOR UPDATE;", [userA.id]);

            // Confirm userA truly holds an exclusive row lock (another query on userA times out at 100ms)
            const probeClient = await pool.connect();
            try {
              await probeClient.query("BEGIN");
              await probeClient.query("SET LOCAL lock_timeout = '100ms'");
              await assert.rejects(
                () => probeClient.query("SELECT id FROM users WHERE id = $1 FOR UPDATE;", [userA.id]),
                (err) => err.code === "55P03"
              );
              await probeClient.query("ROLLBACK");
            } finally {
              probeClient.release();
            }

            // Meanwhile userB executes all 4 operations immediately without waiting on userA's lock
            const bUploadFileId = `userB_${round}_${crypto.randomBytes(3).toString("hex")}`;
            const bUploadPath = path.join(tmpUploadDir, `${bUploadFileId}.pdf`);
            fs.writeFileSync(bUploadPath, "%PDF-1.4\n%userB\n");
            fileRegistry.set(bUploadFileId, {
              originalname: "userB.pdf",
              filename: `${bUploadFileId}.pdf`,
              path: bUploadPath,
              mimetype: "application/pdf",
              size: 16,
            });

            const timedUserBOps = Promise.all([
              fetch(`${baseUrl}/api/interviews`, {
                method: "POST",
                headers: { "content-type": "application/json", "x-test-user-id": userB.id },
                body: JSON.stringify({ targetRole: "Backend Engineer" }),
              }),
              fetch(`${baseUrl}/api/resumes`, {
                method: "POST",
                headers: { "x-test-user-id": userB.id, "x-test-file-id": bUploadFileId },
              }),
              fetch(`${baseUrl}/api/resume-builder`, {
                method: "POST",
                headers: { "content-type": "application/json", "x-test-user-id": userB.id },
                body: JSON.stringify({ title: "User B Doc" }),
              }),
              fetch(`${baseUrl}/api/resume-builder/import-from-resume/${userBResumeId}`, {
                method: "POST",
                headers: { "x-test-user-id": userB.id },
              }),
            ]);

            const userBResults = await Promise.race([
              timedUserBOps,
              new Promise((_, reject) =>
                setTimeout(() => reject(new Error(`userB blocked by userA lock on round ${round}`)), 2500)
              ),
            ]);
            for (const res of userBResults) {
              assert.equal(res.status, 201, `userB must succeed while userA is locked (round ${round})`);
            }

            await lockHolder.query("COMMIT");

            // Once userA releases lock, userA creates cleanly
            const userARes = await fetch(`${baseUrl}/api/interviews`, {
              method: "POST",
              headers: { "content-type": "application/json", "x-test-user-id": userA.id },
              body: JSON.stringify({ targetRole: "Backend Engineer" }),
            });
            assert.equal(userARes.status, 201);
          } catch (err) {
            await lockHolder.query("ROLLBACK").catch(() => {});
            throw err;
          } finally {
            lockHolder.release();
          }
        }
        pass(`Cross-user lock isolation verified across ${ROUNDS} rounds (userB unblocked while userA holds FOR UPDATE)`);

        // 6. DSA Judge0 daily quota concurrency: 2 rounds x 22 concurrent creates (free limit = 15/day UTC)
        for (let round = 1; round <= 2; round += 1) {
          const user = await createUser(pool, `dsa_r${round}_${crypto.randomBytes(3).toString("hex")}`);
          userRegistry.set(user.id, user);

          // Seed non-counted submissions today: execution_disabled + not_dispatched + yesterday submission
          await pool.query(
            `INSERT INTO coding_submissions (question_id, user_id, language, source_code, status, runner_reference, created_at)
             VALUES
               ($1, $2, 'javascript', 'console.log(1)', 'execution_disabled', NULL, CURRENT_TIMESTAMP),
               ($1, $2, 'javascript', 'console.log(1)', 'runner_error', 'not_dispatched', CURRENT_TIMESTAMP),
               ($1, $2, 'javascript', 'console.log(1)', 'accepted', 'tok-old', (date_trunc('day', CURRENT_TIMESTAMP AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') - INTERVAL '1 hour')`,
            [sampleProblemId, user.id]
          );

          const responses = await Promise.all(
            Array.from({ length: 22 }, (_, idx) =>
              fetch(`${baseUrl}/api/dsa/submit`, {
                method: "POST",
                headers: {
                  "content-type": "application/json",
                  "x-test-user-id": user.id,
                  "x-test-req-id": `dsa-r${round}-${idx}`,
                },
                body: JSON.stringify({ problemId: sampleProblemId, language: "javascript", code: `console.log(${idx})` }),
              }).then(async (r) => ({ status: r.status, body: await r.json() }))
            )
          );

          const ok = responses.filter((r) => r.status === 200);
          const blocked = responses.filter((r) => r.status === 403 && r.body?.error?.code === "QUOTA_EXCEEDED");
          const countRes = await pool.query(
            `SELECT COUNT(*)::int AS cnt FROM coding_submissions
             WHERE user_id = $1 AND status <> 'execution_disabled' AND runner_reference IS DISTINCT FROM 'not_dispatched'
               AND created_at >= date_trunc('day', CURRENT_TIMESTAMP AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`,
            [user.id]
          );

          assert.equal(ok.length, 15, `DSA daily round ${round}: expected 15 created, got ${ok.length}`);
          assert.equal(blocked.length, 7, `DSA daily round ${round}: expected 7 QUOTA_EXCEEDED, got ${blocked.length}`);
          assert.equal(countRes.rows[0].cnt, 15, `DSA daily round ${round}: DB must persist strictly 15 counted runs today`);
        }
        pass("DSA Judge0 daily UTC quota concurrency passed 2 rounds (strictly 15/22 allowed under lock; excluded statuses preserved)");
      });
    } finally {
      await pool.end();
    }
  } finally {
    for (const dir of tempDirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    if (createdDb) {
      await adminClient.query(
        "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
        [dbName]
      );
      await adminClient.query(`DROP DATABASE IF EXISTS "${dbName}"`);
      pass(`Dropped throwaway DB cleanly: ${dbName}`);
    }
    await adminClient.end();
  }

  console.log("--------------------------------------------------");
  console.log(`Quota Concurrency Integration Tests Finished: ${passed} passed, 0 failed`);
  console.log("--------------------------------------------------");
};

if (require.main === module) {
  run().catch((err) => {
    console.error("Quota concurrency test failed:", err);
    process.exit(1);
  });
}

module.exports = { run };
