const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const {
  BASE_TABLE_NAMES,
  formatTargetInfo,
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
  failOnSubstring = null,
} = {}) => {
  const executed = [];
  let released = false;
  let ended = false;
  let inTx = false;
  const committedMigrations = [];
  const recordedSet = new Set(appliedRows);

  const client = {
    query: async (sql, params = []) => {
      const normalized = String(sql).trim();
      executed.push({ sql: normalized, params });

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

      if (normalized.includes("FROM information_schema.tables")) {
        return {
          rows: existingBaseTables.map((table_name) => ({ table_name })),
        };
      }

      if (normalized.startsWith("SELECT filename FROM schema_migrations")) {
        return {
          rows: Array.from(recordedSet)
            .sort()
            .map((filename) => ({ filename })),
        };
      }

      if (normalized.startsWith("INSERT INTO schema_migrations")) {
        if (!inTx) {
          throw new Error("schema_migrations insert ran outside transaction");
        }
        committedMigrations.push(params[0]);
        recordedSet.add(params[0]);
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
    state: () => ({ executed, released, ended, committedMigrations, recordedSet }),
  };
};

test("Production guard blocks execution without --yes or CONFIRM_MIGRATE=true and prints host/DB without password", async () => {
  let poolCreated = false;
  await assert.rejects(
    () =>
      runMigrationsAll({
        databaseUrl: "postgresql://postgres:TopSecretPw99@prod.example.com:5432/nexa_prod",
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

  const logs = [];
  const logger = { log: (msg) => logs.push(msg), error: (msg) => logs.push(msg) };
  const mockFlag = createMockPoolFactory({ existingBaseTables: BASE_TABLE_NAMES });
  await runMigrationsAll({
    databaseUrl: "postgresql://postgres:TopSecretPw99@prod.example.com:5432/nexa_prod",
    nodeEnv: "production",
    argv: ["--yes"],
    confirmEnv: {},
    createPoolFn: mockFlag.createPoolFn,
    migrationsDir: fs.mkdtempSync(path.join(os.tmpdir(), "mig-prod-flag-")),
    logger,
  });

  const combinedLogs = logs.join("\n");
  assert.ok(combinedLogs.includes("prod.example.com:5432"));
  assert.ok(combinedLogs.includes("nexa_prod"));
  assert.ok(!combinedLogs.includes("TopSecretPw99"), "Password must never be logged");

  const mockEnv = createMockPoolFactory({ existingBaseTables: BASE_TABLE_NAMES });
  await runMigrationsAll({
    databaseUrl: "postgresql://postgres:TopSecretPw99@prod2.example.com/nexa_prod",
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
    assert.deepStrictEqual(state.committedMigrations, ["001_ok.sql"]);
    assert.ok(state.executed.some((q) => q.sql === "ROLLBACK"), "Failed migration must execute ROLLBACK");
    assert.ok(!state.executed.some((q) => q.sql.includes("after_tbl")), "Later migrations must not run after failure");
    assert.strictEqual(state.released, true);
    assert.strictEqual(state.ended, true);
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
