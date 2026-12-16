const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const {
  BASE_TABLE_NAMES,
  ADVISORY_LOCK_KEY_1,
  ADVISORY_LOCK_KEY_2,
  computeMigrationChecksum,
  formatTargetInfo,
  buildSslOption,
  assertSafeMigrationSql,
  stripOuterTransactionWrappers,
  runMigrationsAll,
} = require("../scripts/run-migrations");

console.log("--------------------------------------------------");
console.log("Running Deployment Migration Runner Tests...");
console.log("--------------------------------------------------");

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

const createMockPoolFactory = ({
  existingBaseTables = [],
  appliedRows = [],
  hasSchemaMigrationsTable = appliedRows.length > 0,
  hasChecksumColumn = true,
  failOnSubstring = null,
} = {}) => {
  const executed = [];
  let released = false;
  let ended = false;
  let inTx = false;
  let schemaMigrationsExists = hasSchemaMigrationsTable;
  let schemaMigrationsCreated = false;
  let lockAcquiredCount = 0;
  let lockReleasedCount = 0;
  const lockTimeouts = [];
  const lockKeys = [];
  const committedMigrations = [];
  const recordedMap = new Map(
    appliedRows.map((entry) =>
      typeof entry === "string" ? [entry, null] : [entry.filename, entry.checksum ?? null]
    )
  );

  const client = {
    query: async (sql, params = []) => {
      const normalized = String(sql).trim();
      executed.push({ sql: normalized, params });

      if (normalized.includes("set_config('lock_timeout'")) {
        lockTimeouts.push({ lockTimeout: params[0], statementTimeout: params[1] });
        return { rows: [] };
      }

      if (normalized.includes("pg_advisory_lock(")) {
        lockAcquiredCount += 1;
        lockKeys.push(params);
        return { rows: [] };
      }

      if (normalized.includes("pg_advisory_unlock(")) {
        lockReleasedCount += 1;
        return { rows: [] };
      }

      if (normalized === "BEGIN") {
        inTx = true;
        return { rows: [] };
      }
      if (normalized === "COMMIT") {
        inTx = false;
        return { rows: [] };
      }
      if (normalized === "ROLLBACK") {
        inTx = false;
        return { rows: [] };
      }

      if (normalized.includes("to_regclass('public.schema_migrations')")) {
        return {
          rows: [{ table_name: schemaMigrationsExists ? "schema_migrations" : null }],
        };
      }

      if (normalized.includes("FROM information_schema.columns")) {
        return {
          rows: hasChecksumColumn ? [{ "?column?": 1 }] : [],
        };
      }

      if (normalized.includes("CREATE TABLE IF NOT EXISTS schema_migrations")) {
        schemaMigrationsExists = true;
        schemaMigrationsCreated = true;
        return { rows: [] };
      }

      if (normalized.includes("FROM information_schema.tables")) {
        return {
          rows: existingBaseTables.map((table_name) => ({ table_name })),
        };
      }

      if (
        normalized.startsWith("SELECT filename, checksum FROM schema_migrations") ||
        normalized.startsWith("SELECT filename FROM schema_migrations")
      ) {
        return {
          rows: Array.from(recordedMap.entries())
            .sort(([a], [b]) => a.localeCompare(b, "en"))
            .map(([filename, checksum]) => ({ filename, checksum })),
        };
      }

      if (normalized.startsWith("INSERT INTO schema_migrations")) {
        if (!inTx) {
          throw new Error("schema_migrations insert ran outside transaction");
        }
        committedMigrations.push({ filename: params[0], checksum: params[1] ?? null });
        if (!recordedMap.has(params[0])) {
          recordedMap.set(params[0], params[1] ?? null);
        }
        return { rows: [] };
      }

      if (failOnSubstring && normalized.includes(failOnSubstring)) {
        throw new Error(`Simulated SQL failure at ${failOnSubstring}`);
      }

      return { rows: [] };
    },
    release: () => {
      released = true;
    },
  };

  const pool = {
    connect: async () => client,
    end: async () => {
      ended = true;
    },
  };

  return {
    createPoolFn: () => pool,
    state: () => ({
      executed,
      released,
      ended,
      inTx,
      schemaMigrationsCreated,
      lockAcquiredCount,
      lockReleasedCount,
      lockTimeouts,
      lockKeys,
      committedMigrations,
      recordedMap,
    }),
  };
};

test("Production guard blocks execution without --yes or CONFIRM_MIGRATE=true, requires TLS, builds SSL options, and prints host/DB without password", async () => {
  let poolCreated = false;
  await assert.rejects(
    () =>
      runMigrationsAll({
        databaseUrl: "postgresql://postgres:TopSecretPw99@prod.example.com:5432/nexa_prod?sslmode=require",
        nodeEnv: "production",
        argv: [],
        confirmEnv: {},
        createPoolFn: () => {
          poolCreated = true;
          return {};
        },
      }),
    /Production safety guard/
  );
  assert.strictEqual(poolCreated, false, "Pool must never be created without production confirmation");

  // Non-TLS URLs must be rejected in production even when --yes is supplied
  for (const insecureUrl of [
    "postgresql://postgres:TopSecretPw99@prod.example.com:5432/nexa_prod",
    "postgresql://postgres:TopSecretPw99@prod.example.com:5432/nexa_prod?sslmode=disable",
    "postgresql://postgres:TopSecretPw99@prod.example.com:5432/nexa_prod?sslmode=prefer",
    "postgresql://postgres:TopSecretPw99@prod.example.com:5432/nexa_prod?ssl=false",
  ]) {
    await assert.rejects(
      () =>
        runMigrationsAll({
          databaseUrl: insecureUrl,
          nodeEnv: "production",
          argv: ["--yes"],
          confirmEnv: {},
          createPoolFn: () => {
            poolCreated = true;
            return {};
          },
        }),
      /require a TLS database URL/
    );
  }
  await assert.rejects(
    () =>
      runMigrationsAll({
        databaseUrl: "postgresql://postgres:TopSecretPw99@prod.example.com:5432/nexa_prod?sslmode=require",
        nodeEnv: "production",
        argv: ["--yes"],
        confirmEnv: { PGSSLMODE: "disable" },
        createPoolFn: () => {
          poolCreated = true;
          return {};
        },
      }),
    /PGSSLMODE=disable/
  );
  assert.strictEqual(poolCreated, false, "Pool must never be created when TLS is missing or disabled");

  // Verify SSL options built cleanly
  assert.deepStrictEqual(
    buildSslOption("postgresql://u:p@prod.example.com:5432/db?sslmode=require", "production", ""),
    { rejectUnauthorized: true }
  );
  assert.deepStrictEqual(
    buildSslOption("postgresql://u:p@prod.example.com:5432/db?sslmode=verify-full", "development", ""),
    { rejectUnauthorized: true }
  );
  assert.strictEqual(buildSslOption("postgresql://u:p@localhost:5432/db", "development", ""), false);

  const logs = [];
  const logger = { log: (msg) => logs.push(msg), error: (msg) => logs.push(msg) };
  const mockFlag = createMockPoolFactory({ existingBaseTables: BASE_TABLE_NAMES });
  let capturedSsl = null;
  await runMigrationsAll({
    databaseUrl: "postgresql://postgres:TopSecretPw99@prod.example.com:5432/nexa_prod?sslmode=require",
    nodeEnv: "production",
    argv: ["--yes"],
    confirmEnv: {},
    createPoolFn: (_url, _env, sslOpt) => {
      capturedSsl = sslOpt;
      return mockFlag.createPoolFn();
    },
    migrationsDir: fs.mkdtempSync(path.join(os.tmpdir(), "mig-prod-flag-")),
    logger,
  });

  assert.deepStrictEqual(capturedSsl, { rejectUnauthorized: true });
  const combinedLogs = logs.join("\n");
  assert.ok(combinedLogs.includes("prod.example.com:5432"));
  assert.ok(combinedLogs.includes("nexa_prod"));
  assert.ok(!combinedLogs.includes("TopSecretPw99"), "Password must never be logged");

  const mockEnv = createMockPoolFactory({ existingBaseTables: BASE_TABLE_NAMES });
  await runMigrationsAll({
    databaseUrl: "postgresql://postgres:TopSecretPw99@prod2.example.com/nexa_prod?ssl=true",
    nodeEnv: "production",
    argv: [],
    confirmEnv: { CONFIRM_MIGRATE: "true" },
    createPoolFn: mockEnv.createPoolFn,
    migrationsDir: fs.mkdtempSync(path.join(os.tmpdir(), "mig-prod-env-")),
    logger: { log: () => {}, error: () => {} },
  });
  assert.strictEqual(mockEnv.state().released, true);
  assert.strictEqual(mockEnv.state().ended, true);
});

test("Applies base schema only when missing, sorts migration files, and skips already recorded migrations", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mig-order-"));
  try {
    fs.writeFileSync(path.join(tmpDir, "010_third.sql"), "BEGIN;\nCREATE TABLE t_third (id INT);\nCOMMIT;");
    fs.writeFileSync(path.join(tmpDir, "001_first.sql"), "BEGIN;\nCREATE TABLE t_first (id INT);\nCOMMIT;");
    fs.writeFileSync(path.join(tmpDir, "002_second.sql"), "BEGIN;\nCREATE TABLE t_second (id INT);\nCOMMIT;");

    // Case 1: Empty DB (missing base tables), 001_first.sql already recorded
    const emptyMock = createMockPoolFactory({
      existingBaseTables: [],
      appliedRows: ["001_first.sql"],
    });
    const res1 = await runMigrationsAll({
      databaseUrl: "postgresql://user:pass@localhost:5432/local_db",
      nodeEnv: "development",
      migrationsDir: tmpDir,
      baseSchemaSql: "CREATE TABLE IF NOT EXISTS users (id UUID PRIMARY KEY);",
      createPoolFn: emptyMock.createPoolFn,
      logger: { log: () => {}, error: () => {} },
    });

    assert.strictEqual(res1.baseSchemaApplied, true);
    assert.deepStrictEqual(res1.skipped, ["001_first.sql"]);
    assert.deepStrictEqual(res1.applied, ["002_second.sql", "010_third.sql"]);

    const state1 = emptyMock.state();
    assert.strictEqual(state1.released, true);
    assert.strictEqual(state1.ended, true);
    const secondIdx = state1.executed.findIndex((q) => q.sql.includes("t_second"));
    const thirdIdx = state1.executed.findIndex((q) => q.sql.includes("t_third"));
    assert.ok(secondIdx > 0 && thirdIdx > secondIdx, "002 must execute before 010");
    assert.ok(!state1.executed.some((q) => q.sql.includes("t_first")), "001 must not re-execute when already recorded");

    // Case 2: All base tables exist -> skip base schema
    const populatedMock = createMockPoolFactory({
      existingBaseTables: BASE_TABLE_NAMES,
      appliedRows: ["001_first.sql", "002_second.sql", "010_third.sql"],
    });
    const res2 = await runMigrationsAll({
      databaseUrl: "postgresql://user:pass@localhost:5432/local_db",
      nodeEnv: "development",
      migrationsDir: tmpDir,
      baseSchemaSql: "CREATE TABLE IF NOT EXISTS users (id UUID PRIMARY KEY);",
      createPoolFn: populatedMock.createPoolFn,
      logger: { log: () => {}, error: () => {} },
    });

    assert.strictEqual(res2.baseSchemaApplied, false);
    assert.deepStrictEqual(res2.applied, []);
    assert.strictEqual(res2.skipped.length, 3);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Rolls back active transaction on migration failure and releases/ends pool cleanly", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mig-rollback-"));
  try {
    fs.writeFileSync(path.join(tmpDir, "001_ok.sql"), "CREATE TABLE ok_tbl (id INT);");
    fs.writeFileSync(path.join(tmpDir, "002_boom.sql"), "CREATE TABLE boom_tbl (id INT);");
    fs.writeFileSync(path.join(tmpDir, "003_after.sql"), "CREATE TABLE after_tbl (id INT);");

    const failMock = createMockPoolFactory({
      existingBaseTables: BASE_TABLE_NAMES,
      appliedRows: [],
      failOnSubstring: "boom_tbl",
    });

    await assert.rejects(
      () =>
        runMigrationsAll({
          databaseUrl: "postgresql://user:pass@localhost:5432/local_db",
          nodeEnv: "development",
          migrationsDir: tmpDir,
          createPoolFn: failMock.createPoolFn,
          logger: { log: () => {}, error: () => {} },
        }),
      /Simulated SQL failure at boom_tbl/
    );

    const state = failMock.state();
    assert.deepStrictEqual(
      state.committedMigrations.map((c) => c.filename),
      ["001_ok.sql"]
    );
    assert.ok(state.executed.some((q) => q.sql === "ROLLBACK"), "Failed migration must execute ROLLBACK");
    assert.ok(!state.executed.some((q) => q.sql.includes("after_tbl")), "Later migrations must not run after failure");
    assert.strictEqual(state.lockAcquiredCount, 1);
    assert.strictEqual(state.lockReleasedCount, 1, "Advisory lock must unlock in finally on failure");
    assert.strictEqual(state.released, true);
    assert.strictEqual(state.ended, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Hardening checks: advisory lock, session timeouts, structured JSON logs, partial-schema guard, and --dry-run", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mig-hardening-"));
  try {
    const sqlOne = "CREATE TABLE t_h1 (id INT);";
    const sqlTwo = "CREATE TABLE t_h2 (id INT);";
    fs.writeFileSync(path.join(tmpDir, "001_one.sql"), sqlOne);
    fs.writeFileSync(path.join(tmpDir, "002_two.sql"), sqlTwo);

    // 1. Partial base schema refusal (some base tables present, others missing)
    const partialMock = createMockPoolFactory({
      existingBaseTables: BASE_TABLE_NAMES.slice(0, 5),
    });
    await assert.rejects(
      () =>
        runMigrationsAll({
          databaseUrl: "postgresql://user:SecretPw@localhost:5432/local_db",
          nodeEnv: "development",
          migrationsDir: tmpDir,
          createPoolFn: partialMock.createPoolFn,
          logger: { log: () => {}, error: () => {} },
        }),
      /Partial base schema detected/
    );
    const partialState = partialMock.state();
    assert.strictEqual(partialState.lockAcquiredCount, 1);
    assert.strictEqual(partialState.lockReleasedCount, 1);
    assert.strictEqual(partialState.released, true);
    assert.strictEqual(partialState.ended, true);
    assert.strictEqual(partialState.schemaMigrationsCreated, false);

    // 2. --dry-run writes nothing (no CREATE TABLE, INSERT, BEGIN, COMMIT, or advisory lock)
    const dryLogs = [];
    const dryMock = createMockPoolFactory({
      existingBaseTables: BASE_TABLE_NAMES,
      appliedRows: [{ filename: "001_one.sql", checksum: computeMigrationChecksum(sqlOne) }],
      hasSchemaMigrationsTable: true,
    });
    const dryRes = await runMigrationsAll({
      databaseUrl: "postgresql://user:SecretPw@localhost:5432/local_db",
      nodeEnv: "development",
      argv: ["--dry-run"],
      migrationsDir: tmpDir,
      lockTimeoutMs: 5000,
      statementTimeoutMs: 25000,
      createPoolFn: dryMock.createPoolFn,
      logger: { log: (msg) => dryLogs.push(msg), error: (msg) => dryLogs.push(msg) },
    });

    assert.strictEqual(dryRes.dryRun, true);
    assert.strictEqual(dryRes.baseSchemaApplied, false);
    assert.strictEqual(dryRes.applied.length, 0);
    assert.deepStrictEqual(dryRes.verifiedChecksums, ["001_one.sql"]);
    assert.strictEqual(dryRes.pending.length, 1);
    assert.strictEqual(dryRes.pending[0].filename, "002_two.sql");

    const dryState = dryMock.state();
    assert.strictEqual(dryState.lockAcquiredCount, 0, "--dry-run must not acquire advisory lock");
    assert.strictEqual(dryState.schemaMigrationsCreated, false, "--dry-run must not create schema_migrations");
    assert.ok(
      !dryState.executed.some((q) => /^(BEGIN|COMMIT|INSERT|CREATE|ALTER)\b/i.test(q.sql)),
      "--dry-run must execute read-only queries only"
    );
    assert.deepStrictEqual(dryState.lockTimeouts, [{ lockTimeout: "5000ms", statementTimeout: "25000ms" }]);

    // 3. Structured JSON logs on full run with lock keys and no credentials
    const runLogs = [];
    const runMock = createMockPoolFactory({
      existingBaseTables: [],
      hasSchemaMigrationsTable: false,
    });
    await runMigrationsAll({
      databaseUrl: "postgresql://user:SuperSecretPw99@localhost:5432/local_db",
      nodeEnv: "development",
      migrationsDir: tmpDir,
      baseSchemaSql: "CREATE TABLE IF NOT EXISTS users (id UUID PRIMARY KEY);",
      lockTimeoutMs: 4200,
      statementTimeoutMs: 12000,
      createPoolFn: runMock.createPoolFn,
      logger: { log: (msg) => runLogs.push(msg), error: (msg) => runLogs.push(msg) },
    });

    const runState = runMock.state();
    assert.deepStrictEqual(runState.lockKeys, [[ADVISORY_LOCK_KEY_1, ADVISORY_LOCK_KEY_2]]);
    assert.strictEqual(runState.lockAcquiredCount, 1);
    assert.strictEqual(runState.lockReleasedCount, 1);
    assert.deepStrictEqual(runState.lockTimeouts, [{ lockTimeout: "4200ms", statementTimeout: "12000ms" }]);

    assert.ok(runLogs.length >= 4);
    for (const rawLine of runLogs) {
      assert.ok(!rawLine.includes("SuperSecretPw99"), "Structured logs must never contain credentials");
      const parsed = JSON.parse(rawLine);
      assert.ok(typeof parsed.event === "string" && parsed.event.length > 0);
      assert.ok("filename" in parsed);
      assert.ok(typeof parsed.duration === "number");
      assert.ok(typeof parsed.status === "string" && parsed.status.length > 0);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Tracks checksums for new migrations, keeps legacy NULL checksums unverified, and detects tampered checksums", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mig-checksum-"));
  try {
    const legacySql = "BEGIN;\nCREATE TABLE t_legacy (id INT);\nCOMMIT;";
    const newSql = "BEGIN;\nCREATE TABLE t_new (id INT);\nCOMMIT;";
    fs.writeFileSync(path.join(tmpDir, "001_legacy.sql"), legacySql);
    fs.writeFileSync(path.join(tmpDir, "002_new.sql"), newSql);

    const logsFirst = [];
    const mock = createMockPoolFactory({
      existingBaseTables: BASE_TABLE_NAMES,
      appliedRows: [{ filename: "001_legacy.sql", checksum: null }],
    });

    const firstRun = await runMigrationsAll({
      databaseUrl: "postgresql://user:pass@localhost:5432/local_db",
      nodeEnv: "development",
      migrationsDir: tmpDir,
      createPoolFn: mock.createPoolFn,
      logger: { log: (msg) => logsFirst.push(msg), error: (msg) => logsFirst.push(msg) },
    });

    const ddlStmt = mock.state().executed.find((q) => q.sql.includes("CREATE TABLE IF NOT EXISTS schema_migrations"));
    assert.ok(ddlStmt && ddlStmt.sql.includes("ADD COLUMN IF NOT EXISTS checksum"));
    assert.ok(ddlStmt && ddlStmt.sql.includes("CREATE INDEX IF NOT EXISTS idx_schema_migrations_applied_at"));

    // Legacy row stays NULL and is logged as unverified history, never verified
    assert.strictEqual(mock.state().recordedMap.get("001_legacy.sql"), null);
    assert.deepStrictEqual(firstRun.unverifiedHistory, ["001_legacy.sql"]);
    assert.deepStrictEqual(firstRun.applied, ["002_new.sql"]);
    const legacyLog = logsFirst.find((line) => line.includes("001_legacy.sql"));
    assert.ok(legacyLog && legacyLog.includes("history recorded without checksum (not verified)"));
    assert.ok(!legacyLog.includes("checksum verified"));

    // New migration gets SHA-256 checksum recorded
    const expectedNewChecksum = computeMigrationChecksum(newSql);
    assert.strictEqual(mock.state().recordedMap.get("002_new.sql"), expectedNewChecksum);

    // Re-running verifies 002_new.sql while still logging 001_legacy.sql as without checksum (not verified)
    const logsSecond = [];
    const secondRun = await runMigrationsAll({
      databaseUrl: "postgresql://user:pass@localhost:5432/local_db",
      nodeEnv: "development",
      migrationsDir: tmpDir,
      createPoolFn: mock.createPoolFn,
      logger: { log: (msg) => logsSecond.push(msg), error: (msg) => logsSecond.push(msg) },
    });
    assert.deepStrictEqual(secondRun.verifiedChecksums, ["002_new.sql"]);
    assert.deepStrictEqual(secondRun.unverifiedHistory, ["001_legacy.sql"]);
    const secondLegacyLog = logsSecond.find((line) => line.includes("001_legacy.sql"));
    assert.ok(secondLegacyLog && secondLegacyLog.includes("history recorded without checksum (not verified)"));

    // Modifying 002_new.sql triggers checksum mismatch error
    fs.writeFileSync(path.join(tmpDir, "002_new.sql"), "CREATE TABLE t_new_tampered (id INT);");
    await assert.rejects(
      () =>
        runMigrationsAll({
          databaseUrl: "postgresql://user:pass@localhost:5432/local_db",
          nodeEnv: "development",
          migrationsDir: tmpDir,
          createPoolFn: mock.createPoolFn,
          logger: { log: () => {}, error: () => {} },
        }),
      /Checksum mismatch for already applied migration 002_new\.sql/
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Blocks destructive SQL, preserves DO $$ blocks, and validates all real repo migrations 001..005", () => {
  assert.throws(() => assertSafeMigrationSql("DROP TABLE users;", "bad.sql"), /destructive SQL/i);
  assert.throws(() => assertSafeMigrationSql("DO $$ BEGIN DELETE FROM users; END $$;", "bad2.sql"), /destructive SQL/i);
  assert.throws(() => assertSafeMigrationSql("TRUNCATE TABLE interviews;", "bad3.sql"), /destructive SQL/i);

  const info = formatTargetInfo("postgresql://user:pw@db.internal:5432/prod_db");
  assert.deepStrictEqual(info, { host: "db.internal:5432", database: "prod_db" });

  const realDir = path.resolve(__dirname, "../migrations");
  const files = fs
    .readdirSync(realDir)
    .filter((f) => f.endsWith(".sql"))
    .sort((a, b) => a.localeCompare(b, "en"));

  assert.ok(files.includes("001_dsa_runner.sql"));
  assert.ok(files.includes("005_evaluation_provenance.sql"));
  assert.ok(files.includes("006_dsa_starter_code_cleanup.sql"));

  for (const file of files) {
    const raw = fs.readFileSync(path.join(realDir, file), "utf8");
    assertSafeMigrationSql(raw, file);
    const stripped = stripOuterTransactionWrappers(raw);
    assert.ok(!/^\s*BEGIN\s*;/im.test(stripped), `${file}: outer BEGIN; must be stripped`);
    assert.ok(!/^\s*COMMIT\s*;/im.test(stripped), `${file}: outer COMMIT; must be stripped`);
    if (file === "005_evaluation_provenance.sql") {
      assert.ok(stripped.includes("DO $$\nBEGIN"), "005 DO $$ BEGIN block must remain intact");
    }
  }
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
  console.log(`Migration Runner Tests Finished: ${passed} passed, ${failed} failed`);
  console.log("--------------------------------------------------");
  process.exit(failed > 0 ? 1 : 0);
})();
