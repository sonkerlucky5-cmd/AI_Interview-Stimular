const assert = require("node:assert/strict");
const { spawn } = require("child_process");
const crypto = require("crypto");
const dotenv = require("dotenv");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Client, Pool } = require("pg");
const Interview = require("../models/Interview");
const { createInterviewHandlers } = require("../controllers/interviewController");
const { normalizeDatabaseUrl } = require("../config/db");
const { fullSchemaSql } = require("../scripts/migrate");
const { seedProblems } = require("../scripts/seed-problems");
const {
  BASE_TABLE_NAMES,
  resolveMigrationsDir,
  runMigrationsAll,
  stripOuterTransactionWrappers,
} = require("../scripts/run-migrations");

const RUN_MIGRATIONS_SCRIPT = path.resolve(__dirname, "../scripts/run-migrations.js");

const ENV_FILE_PATH = path.resolve(__dirname, "../.env");
const REAL_MIGRATIONS_DIR = path.resolve(__dirname, "../migrations");
const EXPECTED_REAL_MIGRATIONS = fs
  .readdirSync(REAL_MIGRATIONS_DIR)
  .filter((f) => f.endsWith(".sql"))
  .sort((a, b) => a.localeCompare(b, "en"));
const EXPECTED_REAL_COUNT = EXPECTED_REAL_MIGRATIONS.length;
const PROTECTED_SYSTEM_DBS = new Set(["postgres", "template0", "template1", "ai_interview_simulator"]);

const readEnvFileDatabaseUrl = (envFilePath = ENV_FILE_PATH) => {
  if (!fs.existsSync(envFilePath)) return null;
  const parsed = dotenv.parse(fs.readFileSync(envFilePath, "utf8"));
  return parsed.DATABASE_URL ? String(parsed.DATABASE_URL).trim() : null;
};

const extractDatabaseName = (rawUrl) => {
  if (!rawUrl || !String(rawUrl).trim()) return null;
  const parsed = new URL(normalizeDatabaseUrl(String(rawUrl).trim()));
  return parsed.pathname.replace(/^\/+/, "") || null;
};

const assertSafeIntegrationTarget = ({
  baseUrl,
  targetDbName,
  protectedEnvDbName = null,
  nodeEnv = process.env.NODE_ENV || "development",
  isCi = Boolean(process.env.CI === "true" || process.env.GITHUB_ACTIONS === "true"),
  ciServiceHost = process.env.CI_POSTGRES_HOST || "postgres",
} = {}) => {
  if (nodeEnv === "production") {
    throw new Error("Refusing integration DB test when NODE_ENV=production.");
  }

  if (!baseUrl || !String(baseUrl).trim()) {
    throw new Error("Refusing integration DB test: no local/CI PostgreSQL URL is configured.");
  }

  let parsed;
  try {
    parsed = new URL(normalizeDatabaseUrl(String(baseUrl).trim()));
  } catch {
    throw new Error("Refusing integration DB test: invalid PostgreSQL URL.");
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const allowedHosts = new Set(["localhost", "127.0.0.1", "::1"]);
  if (isCi && ciServiceHost) {
    allowedHosts.add(String(ciServiceHost).toLowerCase());
  }

  if (!allowedHosts.has(host)) {
    throw new Error(`Refusing integration DB test on non-local/non-CI host: ${host}`);
  }

  if (!targetDbName || !/^nexa_test_[a-z0-9_]+$/.test(targetDbName)) {
    throw new Error(
      `Refusing integration DB test: unsafe throwaway database name '${String(targetDbName)}'.`
    );
  }

  if (PROTECTED_SYSTEM_DBS.has(targetDbName)) {
    throw new Error(`Refusing integration DB test against protected database '${targetDbName}'.`);
  }

  if (protectedEnvDbName && targetDbName === protectedEnvDbName) {
    throw new Error(
      `Refusing integration DB test: target database '${targetDbName}' matches backend/.env DATABASE_URL.`
    );
  }

  return { host, parsed };
};

const buildDbUrlForDatabase = (baseUrl, dbName) => {
  const url = new URL(normalizeDatabaseUrl(String(baseUrl).trim()));
  url.pathname = `/${dbName}`;
  return url.toString();
};

const silentLogger = { log: () => {}, error: () => {} };

const spawnMigrationProcess = (databaseUrl) =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [RUN_MIGRATIONS_SCRIPT], {
      env: {
        ...process.env,
        DATABASE_URL: databaseUrl,
        NODE_ENV: "test",
        PGSSLMODE: "disable",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      const jsonLines = stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.startsWith("{"))
        .map((line) => JSON.parse(line));
      resolve({ code, stdout, stderr, jsonLines });
    });
  });

const run = async () => {
  console.log("--------------------------------------------------");
  console.log("Running Deployment PostgreSQL Integration Tests...");
  console.log("--------------------------------------------------");
  let passedCount = 0;
  const pass = (msg) => {
    passedCount += 1;
    console.log(`[PASS] ${msg}`);
  };

  // 1. Verify safety guards refuse every disallowed condition BEFORE any DB connection
  assert.throws(
    () =>
      assertSafeIntegrationTarget({
        baseUrl: "postgresql://postgres:pw@localhost:5432/postgres",
        targetDbName: "nexa_test_abc",
        protectedEnvDbName: "ai_interview_simulator",
        nodeEnv: "production",
        isCi: false,
      }),
    /NODE_ENV=production/
  );
  pass("Safety guard refuses NODE_ENV=production");

  assert.throws(
    () =>
      assertSafeIntegrationTarget({
        baseUrl: "postgresql://postgres:pw@localhost:5432/postgres",
        targetDbName: "ai_interview_simulator",
        protectedEnvDbName: "ai_interview_simulator",
        nodeEnv: "test",
        isCi: false,
      }),
    /unsafe throwaway database name|matches backend\/\.env/
  );

  assert.throws(
    () =>
      assertSafeIntegrationTarget({
        baseUrl: "postgresql://postgres:pw@localhost:5432/postgres",
        targetDbName: "nexa_test_custom",
        protectedEnvDbName: "nexa_test_custom",
        nodeEnv: "test",
        isCi: false,
      }),
    /matches backend\/\.env DATABASE_URL/
  );
  pass("Safety guard refuses target database equal to backend/.env DATABASE_URL");

  assert.throws(
    () =>
      assertSafeIntegrationTarget({
        baseUrl: "postgresql://postgres:pw@prod-db.render.com:5432/postgres",
        targetDbName: "nexa_test_123",
        protectedEnvDbName: "ai_interview_simulator",
        nodeEnv: "test",
        isCi: false,
      }),
    /non-local\/non-CI host/
  );

  // CI service hostname ("postgres") is blocked outside CI, allowed inside CI
  assert.throws(
    () =>
      assertSafeIntegrationTarget({
        baseUrl: "postgresql://postgres:pw@postgres:5432/postgres",
        targetDbName: "nexa_test_123",
        nodeEnv: "test",
        isCi: false,
      }),
    /non-local\/non-CI host/
  );
  assertSafeIntegrationTarget({
    baseUrl: "postgresql://postgres:pw@postgres:5432/postgres",
    targetDbName: "nexa_test_123",
    nodeEnv: "test",
    isCi: true,
    ciServiceHost: "postgres",
  });
  pass("Safety guard restricts hosts strictly to localhost/127.0.0.1/CI service");

  // Configurable migrations directory resolution
  const fixtureEnvDir = resolveMigrationsDir({ env: { MIGRATIONS_DIR: os.tmpdir() }, argv: [] });
  assert.equal(fixtureEnvDir, path.resolve(os.tmpdir()));
  pass("Runner resolves configurable MIGRATIONS_DIR from env/CLI/options");

  // 2. Real PostgreSQL integration against uniquely named throwaway DBs (nexa_test_<random>)
  const envFileUrl = readEnvFileDatabaseUrl(ENV_FILE_PATH);
  const protectedEnvDbName = extractDatabaseName(envFileUrl);
  const baseConnectionUrl = process.env.TEST_POSTGRES_URL || envFileUrl || process.env.DATABASE_URL;
  const runSuffix = crypto.randomBytes(5).toString("hex");
  const primaryDbName = `nexa_test_${Date.now()}_main_${runSuffix}`;

  assertSafeIntegrationTarget({
    baseUrl: baseConnectionUrl,
    targetDbName: primaryDbName,
    protectedEnvDbName,
    nodeEnv: process.env.NODE_ENV || "test",
  });

  const maintenanceUrl = buildDbUrlForDatabase(baseConnectionUrl, "postgres");
  const adminClient = new Client({ connectionString: maintenanceUrl, ssl: false });
  await adminClient.connect();

  const createdDatabases = [];
  const tempDirs = [];

  const createThrowawayDb = async (dbName) => {
    assertSafeIntegrationTarget({
      baseUrl: baseConnectionUrl,
      targetDbName: dbName,
      protectedEnvDbName,
      nodeEnv: process.env.NODE_ENV || "test",
    });
    await adminClient.query(`CREATE DATABASE "${dbName}"`);
    createdDatabases.push(dbName);
    return buildDbUrlForDatabase(baseConnectionUrl, dbName);
  };

  try {
    const throwawayUrl = await createThrowawayDb(primaryDbName);
    pass(`Created isolated throwaway Postgres DB: ${primaryDbName}`);

    // A0. --dry-run on empty DB writes nothing and leaves tables absent
    const dryLogs = [];
    const dryRes = await runMigrationsAll({
      databaseUrl: throwawayUrl,
      nodeEnv: "test",
      argv: ["--dry-run"],
      migrationsDir: REAL_MIGRATIONS_DIR,
      logger: { log: (m) => dryLogs.push(m), error: (m) => dryLogs.push(m) },
    });
    assert.equal(dryRes.dryRun, true);
    assert.equal(dryRes.baseSchemaPending, true);
    assert.equal(dryRes.baseSchemaApplied, false);
    assert.equal(dryRes.pending.length, EXPECTED_REAL_COUNT);

    const dryVerifyClient = new Client({ connectionString: throwawayUrl, ssl: false });
    await dryVerifyClient.connect();
    try {
      const publicTbls = await dryVerifyClient.query(
        "SELECT COUNT(*)::int AS cnt FROM information_schema.tables WHERE table_schema = 'public'"
      );
      assert.equal(publicTbls.rows[0].cnt, 0, "--dry-run must write zero tables");
    } finally {
      await dryVerifyClient.end();
    }
    assert.ok(dryLogs.every((line) => JSON.parse(line).event));
    pass(`--dry-run previewed base schema + ${EXPECTED_REAL_COUNT} pending migrations without writing to Postgres`);

    // A. Run real base schema + real 001..005 against fresh empty throwaway DB
    const firstRunLogs = [];
    const firstRun = await runMigrationsAll({
      databaseUrl: throwawayUrl,
      nodeEnv: "test",
      migrationsDir: REAL_MIGRATIONS_DIR,
      logger: { log: (m) => firstRunLogs.push(m), error: (m) => firstRunLogs.push(m) },
    });
    assert.equal(firstRun.baseSchemaApplied, true);
    assert.deepEqual(firstRun.applied, EXPECTED_REAL_MIGRATIONS);
    for (const rawLine of firstRunLogs) {
      const parsed = JSON.parse(rawLine);
      assert.ok(parsed.event && "filename" in parsed && typeof parsed.duration === "number" && parsed.status);
    }

    const dbCheckClient = new Client({ connectionString: throwawayUrl, ssl: false });
    await dbCheckClient.connect();
    try {
      const tierCol = await dbCheckClient.query(
        "SELECT column_name FROM information_schema.columns WHERE table_name='users' AND column_name='tier'"
      );
      const evalCol = await dbCheckClient.query(
        "SELECT column_name FROM information_schema.columns WHERE table_name='answer_evaluations' AND column_name IN ('evaluation_source','evaluation_status')"
      );
      const smRows = await dbCheckClient.query(
        "SELECT filename, checksum FROM schema_migrations ORDER BY filename ASC"
      );
      const dsaCount = await dbCheckClient.query(
        "SELECT COUNT(*)::int AS cnt FROM coding_questions"
      );
      const dsaStubs = await dbCheckClient.query(
        "SELECT slug, starter_code->>'javascript' AS js, starter_code->>'python' AS py FROM coding_questions WHERE slug IN ('two-sum', 'valid-parentheses', 'maximum-subarray')"
      );

      assert.equal(tierCol.rows.length, 1);
      assert.equal(evalCol.rows.length, 2);
      assert.equal(smRows.rows.length, EXPECTED_REAL_COUNT);
      assert.ok(smRows.rows.every((r) => typeof r.checksum === "string" && r.checksum.length === 64));
      assert.equal(dsaCount.rows[0].cnt, 3);
      assert.equal(dsaStubs.rows.length, 3);
      assert.ok(dsaStubs.rows.every((r) => /TODO/.test(r.js) && /TODO/.test(r.py)), "006 must replace leaked starter_code with TODO stubs");
    } finally {
      await dbCheckClient.end();
    }
    pass(`Base schema + real migrations (${EXPECTED_REAL_COUNT}) applied with SHA-256 checksums on empty DB`);

    // B. Re-running real migrations verifies checksums and skips all
    const secondRun = await runMigrationsAll({
      databaseUrl: throwawayUrl,
      nodeEnv: "test",
      migrationsDir: REAL_MIGRATIONS_DIR,
      logger: silentLogger,
    });
    assert.equal(secondRun.baseSchemaApplied, false);
    assert.equal(secondRun.applied.length, 0);
    assert.equal(secondRun.verifiedChecksums.length, EXPECTED_REAL_COUNT);
    assert.equal(secondRun.unverifiedHistory.length, 0);
    pass(`Idempotent second run verified all ${EXPECTED_REAL_COUNT} real migration checksums`);

    // C. Failure rollback test using ONLY temporary fixture files via MIGRATIONS_DIR, never real 001..005
    const tmpFixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), "nexa-mig-fixture-"));
    tempDirs.push(tmpFixtureDir);
    fs.writeFileSync(
      path.join(tmpFixtureDir, "001_fixture_ok.sql"),
      "CREATE TABLE fixture_ok (id SERIAL PRIMARY KEY, label TEXT NOT NULL);"
    );
    fs.writeFileSync(
      path.join(tmpFixtureDir, "002_fixture_bad.sql"),
      "CREATE TABLE fixture_rolled_back (id INT);\nSELECT * FROM nonexistent_table_triggering_rollback;"
    );
    fs.writeFileSync(
      path.join(tmpFixtureDir, "003_fixture_after.sql"),
      "CREATE TABLE fixture_after (id INT);"
    );

    const prevEnvMigrationsDir = process.env.MIGRATIONS_DIR;
    process.env.MIGRATIONS_DIR = tmpFixtureDir;
    try {
      await assert.rejects(
        () =>
          runMigrationsAll({
            databaseUrl: throwawayUrl,
            nodeEnv: "test",
            confirmEnv: process.env,
            logger: silentLogger,
          }),
        /nonexistent_table_triggering_rollback/
      );
    } finally {
      if (prevEnvMigrationsDir === undefined) {
        delete process.env.MIGRATIONS_DIR;
      } else {
        process.env.MIGRATIONS_DIR = prevEnvMigrationsDir;
      }
    }

    const rollbackCheckClient = new Client({ connectionString: throwawayUrl, ssl: false });
    await rollbackCheckClient.connect();
    try {
      const okTbl = await rollbackCheckClient.query("SELECT to_regclass('public.fixture_ok') AS t");
      const badTbl = await rollbackCheckClient.query(
        "SELECT to_regclass('public.fixture_rolled_back') AS t"
      );
      const afterTbl = await rollbackCheckClient.query(
        "SELECT to_regclass('public.fixture_after') AS t"
      );
      const badRecorded = await rollbackCheckClient.query(
        "SELECT filename FROM schema_migrations WHERE filename IN ('001_fixture_ok.sql', '002_fixture_bad.sql', '003_fixture_after.sql') ORDER BY filename"
      );

      assert.equal(okTbl.rows[0].t, "fixture_ok");
      assert.equal(badTbl.rows[0].t, null, "Failed migration DDL must roll back completely");
      assert.equal(afterTbl.rows[0].t, null, "Subsequent migrations must not run after failure");
      assert.deepEqual(
        badRecorded.rows.map((r) => r.filename),
        ["001_fixture_ok.sql"]
      );
    } finally {
      await rollbackCheckClient.end();
    }
    pass("Failed fixture migration rolled back transaction cleanly without touching real 001..005");

    // Task 2(b): Real Postgres checksum mismatch using a copied fixture migration
    const tmpTamperDir = fs.mkdtempSync(path.join(os.tmpdir(), "nexa-mig-tamper-"));
    tempDirs.push(tmpTamperDir);
    const copiedFixturePath = path.join(tmpTamperDir, "010_copied_migration.sql");
    fs.writeFileSync(copiedFixturePath, "CREATE TABLE copied_fixture_tbl (id INT PRIMARY KEY);");
    await runMigrationsAll({
      databaseUrl: throwawayUrl,
      nodeEnv: "test",
      migrationsDir: tmpTamperDir,
      logger: silentLogger,
    });
    fs.writeFileSync(copiedFixturePath, "CREATE TABLE copied_fixture_tbl (id INT PRIMARY KEY, extra TEXT);");
    await assert.rejects(
      () =>
        runMigrationsAll({
          databaseUrl: throwawayUrl,
          nodeEnv: "test",
          migrationsDir: tmpTamperDir,
          logger: silentLogger,
        }),
      /Checksum mismatch for already applied migration 010_copied_migration\.sql/
    );
    pass("Task 2(b): Checksum mismatch detected against real Postgres using copied fixture migration");

    // Task 1(4) real Postgres test: partial base schema detection refuses before altering DB
    const partialDbName = `nexa_test_${Date.now()}_partial_${runSuffix}`;
    const partialUrl = await createThrowawayDb(partialDbName);
    const partialSetup = new Client({ connectionString: partialUrl, ssl: false });
    await partialSetup.connect();
    try {
      await partialSetup.query(
        "CREATE TABLE users (id UUID PRIMARY KEY); CREATE TABLE resumes (id UUID PRIMARY KEY);"
      );
    } finally {
      await partialSetup.end();
    }
    await assert.rejects(
      () =>
        runMigrationsAll({
          databaseUrl: partialUrl,
          nodeEnv: "test",
          migrationsDir: REAL_MIGRATIONS_DIR,
          logger: silentLogger,
        }),
      /Partial base schema detected \(2\/15 base tables present/
    );
    pass("Task 1(4): Partial base schema rejected safely against real Postgres");

    // Task 2(a): Two concurrent runner OS processes on one empty throwaway DB
    const concurrentDbName = `nexa_test_${Date.now()}_concurrent_${runSuffix}`;
    const concurrentUrl = await createThrowawayDb(concurrentDbName);
    const [procA, procB] = await Promise.all([
      spawnMigrationProcess(concurrentUrl),
      spawnMigrationProcess(concurrentUrl),
    ]);
    assert.equal(procA.code, 0, `Concurrent process A failed: ${procA.stderr}`);
    assert.equal(procB.code, 0, `Concurrent process B failed: ${procB.stderr}`);

    const summaryA = procA.jsonLines.find((e) => e.event === "migration_run_complete");
    const summaryB = procB.jsonLines.find((e) => e.event === "migration_run_complete");
    assert.ok(summaryA && summaryB, "Both concurrent runners must emit migration_run_complete JSON");

    const appliedTotals = [summaryA.appliedCount, summaryB.appliedCount].sort((a, b) => a - b);
    assert.deepEqual(
      appliedTotals,
      [0, EXPECTED_REAL_COUNT],
      `Exactly one concurrent process must apply ${EXPECTED_REAL_COUNT} migrations while the other skips ${EXPECTED_REAL_COUNT}; got ${JSON.stringify([summaryA, summaryB])}`
    );
    const concClient = new Client({ connectionString: concurrentUrl, ssl: false });
    await concClient.connect();
    try {
      const rowCheck = await concClient.query(
        "SELECT COUNT(*)::int AS cnt, COUNT(DISTINCT filename)::int AS distinct_cnt FROM schema_migrations"
      );
      assert.equal(rowCheck.rows[0].cnt, EXPECTED_REAL_COUNT);
      assert.equal(rowCheck.rows[0].distinct_cnt, EXPECTED_REAL_COUNT);
    } finally {
      await concClient.end();
    }
    pass(`Task 2(a): Two concurrent runner processes coordinated via pg_advisory_lock; schema_migrations has ${EXPECTED_REAL_COUNT} unique rows`);

    // Task 2(c): Existing database (base schema + 001..005 applied by hand, empty schema_migrations)
    const legacyDbName = `nexa_test_${Date.now()}_legacy_${runSuffix}`;
    const legacyUrl = await createThrowawayDb(legacyDbName);
    const legacySetup = new Client({ connectionString: legacyUrl, ssl: false });
    await legacySetup.connect();
    try {
      await legacySetup.query(fullSchemaSql);
      const realFiles = fs
        .readdirSync(REAL_MIGRATIONS_DIR)
        .filter((f) => f.endsWith(".sql"))
        .sort((a, b) => a.localeCompare(b, "en"));
      for (const file of realFiles) {
        const raw = fs.readFileSync(path.join(REAL_MIGRATIONS_DIR, file), "utf8");
        const stripped = stripOuterTransactionWrappers(raw);
        if (stripped) {
          await legacySetup.query(stripped);
        }
      }
      const smBefore = await legacySetup.query("SELECT to_regclass('public.schema_migrations') AS t");
      assert.equal(smBefore.rows[0].t, null);
    } finally {
      await legacySetup.end();
    }

    const legacyLogsRun1 = [];
    const adoptRun = await runMigrationsAll({
      databaseUrl: legacyUrl,
      nodeEnv: "test",
      migrationsDir: REAL_MIGRATIONS_DIR,
      logger: { log: (m) => legacyLogsRun1.push(m), error: (m) => legacyLogsRun1.push(m) },
    });
    assert.equal(adoptRun.baseSchemaApplied, false);
    assert.equal(adoptRun.applied.length, EXPECTED_REAL_COUNT);
    assert.equal(adoptRun.verifiedChecksums.length, 0);
    assert.equal(adoptRun.unverifiedHistory.length, EXPECTED_REAL_COUNT);

    const parsedAdoptLogs = legacyLogsRun1.map((l) => JSON.parse(l));
    const adoptedEvents = parsedAdoptLogs.filter((e) => e.event === "migration_adopted");
    assert.equal(adoptedEvents.length, EXPECTED_REAL_COUNT);
    assert.ok(
      adoptedEvents.every(
        (e) =>
          e.status === "adopted_without_checksum" &&
          e.message === "history recorded without checksum (not verified)"
      )
    );

    const legacyCheck = new Client({ connectionString: legacyUrl, ssl: false });
    await legacyCheck.connect();
    try {
      const legacyRows = await legacyCheck.query(
        "SELECT filename, checksum FROM schema_migrations ORDER BY filename ASC"
      );
      assert.equal(legacyRows.rows.length, EXPECTED_REAL_COUNT);
      assert.ok(legacyRows.rows.every((r) => r.checksum === null), "Adopted rows must keep checksum=NULL");
    } finally {
      await legacyCheck.end();
    }

    const legacyLogsRun2 = [];
    const postAdoptRun = await runMigrationsAll({
      databaseUrl: legacyUrl,
      nodeEnv: "test",
      migrationsDir: REAL_MIGRATIONS_DIR,
      logger: { log: (m) => legacyLogsRun2.push(m), error: (m) => legacyLogsRun2.push(m) },
    });
    assert.equal(postAdoptRun.applied.length, 0);
    assert.equal(postAdoptRun.skipped.length, EXPECTED_REAL_COUNT);
    assert.equal(postAdoptRun.verifiedChecksums.length, 0);
    assert.equal(postAdoptRun.unverifiedHistory.length, EXPECTED_REAL_COUNT);
    const parsedLegacyRun2 = legacyLogsRun2.map((l) => JSON.parse(l));
    assert.ok(
      parsedLegacyRun2
        .filter((e) => e.event === "migration_skipped")
        .every((e) => e.message === "history recorded without checksum (not verified)")
    );
    pass("Task 2(c): Hand-migrated DB adopted safely with checksum=NULL and logged as unverified history");

    // Task 2(d): Real Postgres FK, unique index, and CHECK constraint enforcement
    const constraintClient = new Client({ connectionString: throwawayUrl, ssl: false });
    await constraintClient.connect();
    let testUserId;
    try {
      const userInsert = await constraintClient.query(
        "INSERT INTO users (name, email, password) VALUES ($1, $2, $3) RETURNING id",
        ["Constraint User", "ConstraintTest@Example.com", "$2a$10$hashplaceholdervalue00000000000000000000000000000"]
      );
      testUserId = userInsert.rows[0].id;

      // Case-insensitive unique index idx_users_email_unique
      await assert.rejects(
        () =>
          constraintClient.query(
            "INSERT INTO users (name, email, password) VALUES ($1, $2, $3)",
            ["Dup User", "constrainttest@example.com", "pw"]
          ),
        (err) => err.code === "23505"
      );

      // FK violation: orphan interview_answers.question_id
      const badQuestionUuid = crypto.randomUUID();
      await assert.rejects(
        () =>
          constraintClient.query(
            "INSERT INTO interview_answers (question_id, answer_text) VALUES ($1, $2)",
            [badQuestionUuid, "orphan answer"]
          ),
        (err) => err.code === "23503"
      );

      // Create valid interview -> question -> answer for answer_evaluations CHECK constraint verification
      const ivRes = await constraintClient.query(
        "INSERT INTO interviews (user_id, target_role, question_limit) VALUES ($1, $2, $3) RETURNING id",
        [testUserId, "Backend Engineer", 3]
      );
      const qRes = await constraintClient.query(
        "INSERT INTO interview_questions (interview_id, position, question_text) VALUES ($1, 1, 'Explain indexes') RETURNING id",
        [ivRes.rows[0].id]
      );
      const aRes = await constraintClient.query(
        "INSERT INTO interview_answers (question_id, answer_text) VALUES ($1, 'B-tree index explanation') RETURNING id",
        [qRes.rows[0].id]
      );
      const answerId = aRes.rows[0].id;

      // Invalid evaluation_source -> CHECK violation (23514)
      await assert.rejects(
        () =>
          constraintClient.query(
            "INSERT INTO answer_evaluations (answer_id, scores, evaluation_source, evaluation_status) VALUES ($1, '{}'::jsonb, 'invalid_source', 'completed')",
            [answerId]
          ),
        (err) => err.code === "23514"
      );

      // Invalid evaluation_status -> CHECK violation (23514)
      await assert.rejects(
        () =>
          constraintClient.query(
            "INSERT INTO answer_evaluations (answer_id, scores, evaluation_source, evaluation_status) VALUES ($1, '{}'::jsonb, 'ai', 'invalid_status')",
            [answerId]
          ),
        (err) => err.code === "23514"
      );

      // Valid constrained row succeeds
      await constraintClient.query(
        "INSERT INTO answer_evaluations (answer_id, scores, evaluation_source, evaluation_status) VALUES ($1, '{\"overall\": 80}'::jsonb, 'ai', 'completed')",
        [answerId]
      );
    } finally {
      await constraintClient.end();
    }
    pass("Task 2(d): Real Postgres enforced case-insensitive users.email unique, interview_answers FK, and answer_evaluations CHECK constraints");

    // Task 2(e): Serialized user-row lock keeps concurrent quota enforcement strictly atomic
    const quotaPool = new Pool({ connectionString: throwawayUrl, ssl: false, max: 10 });
    let quotaUserId;
    try {
      const qUserRes = await quotaPool.query(
        "INSERT INTO users (name, email, password, tier) VALUES ($1, $2, $3, 'free') RETURNING id",
        ["Quota Race User", "quotarace@example.com", "pw_hash_placeholder"]
      );
      quotaUserId = qUserRes.rows[0].id;

      const warmupClients = await Promise.all(Array.from({ length: 6 }, () => quotaPool.connect()));
      warmupClients.forEach((c) => c.release());

      const withThrowawayTx = async (callback) => {
        const client = await quotaPool.connect();
        try {
          await client.query("BEGIN");
          const result = await callback(client);
          await client.query("COMMIT");
          return result;
        } catch (err) {
          await client.query("ROLLBACK");
          throw err;
        } finally {
          client.release();
        }
      };

      const handlers = createInterviewHandlers({
        withTransactionFn: withThrowawayTx,
        interviewModel: {
          countMonthlyByUser: (uid, db = quotaPool) => Interview.countMonthlyByUser(uid, db),
          create: (payload, db = quotaPool) => Interview.create(payload, db),
        },
      });

      const invokeCreate = () =>
        new Promise((resolve) => {
          let settled = false;
          const req = {
            user: { id: quotaUserId, tier: "free" },
            body: { targetRole: "Backend Engineer", questionLimit: 3 },
          };
          const res = {
            statusCode: 200,
            status(code) {
              this.statusCode = code;
              return this;
            },
            json(payload) {
              if (!settled) {
                settled = true;
                resolve({ status: this.statusCode, body: payload });
              }
            },
          };
          handlers.createInterviewHandler(req, res, (err) => {
            if (!settled) {
              settled = true;
              resolve({ status: err.statusCode || 500, code: err.code || "ERR" });
            }
          });
        });

      const concurrentAttempts = await Promise.all(Array.from({ length: 6 }, () => invokeCreate()));
      const succeeded = concurrentAttempts.filter((r) => r.status === 201).length;
      const quotaBlocked = concurrentAttempts.filter((r) => r.status === 403 && r.code === "QUOTA_EXCEEDED").length;
      const persistedRes = await quotaPool.query(
        "SELECT COUNT(*)::int AS cnt FROM interviews WHERE user_id = $1",
        [quotaUserId]
      );
      assert.equal(succeeded, 2, `Expected exactly 2 interviews created, got ${succeeded}`);
      assert.equal(quotaBlocked, 4, `Expected 4 quota rejections, got ${quotaBlocked}`);
      assert.equal(persistedRes.rows[0].cnt, 2, "Free-tier quota must strictly persist 2 rows under concurrency");
      pass("Task 2(e): Serialized FOR UPDATE quota lock strictly enforced 2/6 interview creates on real Postgres");
    } finally {
      await quotaPool.end();
    }

    // Task 2(f): Real Postgres seeding (run twice, verify 50 active, no duplicates, custom edits preserved)
    const firstSeed = await seedProblems({
      databaseUrl: throwawayUrl,
      nodeEnv: "test",
      logger: silentLogger,
    });
    assert.equal(firstSeed.inserted, 47);
    assert.equal(firstSeed.skipped, 0);

    const seedCheckClient = new Client({ connectionString: throwawayUrl, ssl: false });
    await seedCheckClient.connect();
    try {
      const stats1 = await seedCheckClient.query(
        "SELECT COUNT(*)::int AS total, COUNT(DISTINCT slug)::int AS distinct_slugs FROM coding_questions WHERE is_active = true"
      );
      assert.equal(stats1.rows[0].total, 50);
      assert.equal(stats1.rows[0].distinct_slugs, 50);

      // Mutate an existing row title and verify a second seed run does NOT overwrite it
      await seedCheckClient.query(
        "UPDATE coding_questions SET title = 'Preserved Custom Two Sum Title' WHERE slug = 'two-sum'"
      );
      await seedCheckClient.query(
        "UPDATE coding_questions SET title = 'Preserved Contains Duplicate Title' WHERE slug = 'contains-duplicate'"
      );
    } finally {
      await seedCheckClient.end();
    }

    const secondSeed = await seedProblems({
      databaseUrl: throwawayUrl,
      nodeEnv: "test",
      logger: silentLogger,
    });
    assert.equal(secondSeed.inserted, 0);
    assert.equal(secondSeed.skipped, 47);

    const seedRecheckClient = new Client({ connectionString: throwawayUrl, ssl: false });
    await seedRecheckClient.connect();
    try {
      const stats2 = await seedRecheckClient.query(
        "SELECT COUNT(*)::int AS total, COUNT(DISTINCT slug)::int AS distinct_slugs FROM coding_questions WHERE is_active = true"
      );
      assert.equal(stats2.rows[0].total, 50);
      assert.equal(stats2.rows[0].distinct_slugs, 50);

      const preservedRows = await seedRecheckClient.query(
        "SELECT slug, title FROM coding_questions WHERE slug IN ('two-sum', 'contains-duplicate') ORDER BY slug ASC"
      );
      assert.deepEqual(preservedRows.rows, [
        { slug: "contains-duplicate", title: "Preserved Contains Duplicate Title" },
        { slug: "two-sum", title: "Preserved Custom Two Sum Title" },
      ]);
    } finally {
      await seedRecheckClient.end();
    }
    pass("Task 2(f): Double seed on real Postgres left 50 active problems with 0 duplicates and preserved custom DB titles");
  } finally {
    for (const dir of tempDirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    for (const dbName of createdDatabases) {
      await adminClient.query(
        "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
        [dbName]
      );
      await adminClient.query(`DROP DATABASE IF EXISTS "${dbName}"`);
      pass(`Dropped only throwaway DB created by this test: ${dbName}`);
    }
    await adminClient.end();
  }

  console.log("--------------------------------------------------");
  console.log(`Integration Migration Tests Finished: ${passedCount} passed, 0 failed`);
  console.log("--------------------------------------------------");
};

if (require.main === module) {
  run().catch((err) => {
    console.error("Integration test failed:", err.message);
    process.exit(1);
  });
}

module.exports = {
  readEnvFileDatabaseUrl,
  extractDatabaseName,
  assertSafeIntegrationTarget,
  buildDbUrlForDatabase,
  run,
};
