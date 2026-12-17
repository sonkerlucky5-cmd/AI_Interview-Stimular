const assert = require("node:assert/strict");
const crypto = require("crypto");
const path = require("path");
const { Client, Pool } = require("pg");
const { createAnalyticsHandlers } = require("../controllers/analyticsController");
const { runMigrationsAll } = require("../scripts/run-migrations");
const {
  readEnvFileDatabaseUrl,
  extractDatabaseName,
  assertSafeIntegrationTarget,
  buildDbUrlForDatabase,
} = require("./migrations-integration.test");

const ENV_FILE_PATH = path.resolve(__dirname, "../.env");
const REAL_MIGRATIONS_DIR = path.resolve(__dirname, "../migrations");
const silentLogger = { log: () => {}, error: () => {} };

console.log("--------------------------------------------------");
console.log("Running PostgreSQL Analytics Timezone Integration Tests...");
console.log("--------------------------------------------------");

const run = async () => {
  const envFileUrl = readEnvFileDatabaseUrl(ENV_FILE_PATH);
  const protectedEnvDbName = extractDatabaseName(envFileUrl);
  const baseConnectionUrl = process.env.TEST_POSTGRES_URL || envFileUrl || process.env.DATABASE_URL;
  const dbName = `nexa_test_${Date.now()}_tz_${crypto.randomBytes(4).toString("hex")}`.toLowerCase();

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

    const pool = new Pool({ connectionString: throwawayUrl, ssl: false });
    try {
      const userRes = await pool.query(
        "INSERT INTO users (name, email, password, tier) VALUES ($1, $2, $3, 'free') RETURNING id",
        ["IST User", `ist_${Date.now()}@example.test`, "$2a$10$hashplaceholder000000000000000000000000000"]
      );
      const userId = userRes.rows[0].id;

      // Insert one session at 01:00 IST on Thursday 2026-12-17 (2026-12-16T19:30:00Z in UTC)
      // and one session at 23:30 IST on Thursday 2026-12-17 (2026-12-17T18:00:00Z in UTC).
      await pool.query(
        `
          INSERT INTO interviews (user_id, interview_type, target_role, status, created_at)
          VALUES
            ($1, 'technical', 'Backend Engineer', 'completed', '2026-12-17T01:00:00+05:30'::timestamptz),
            ($1, 'technical', 'Full Stack Engineer', 'completed', '2026-12-17T23:30:00+05:30'::timestamptz)
        `,
        [userId]
      );

      // Simulate querying at 23:45 IST on Thursday 2026-12-17 (2026-12-17T18:15:00Z)
      const handlers = createAnalyticsHandlers({
        db: pool,
        getNow: () => new Date("2026-12-17T18:15:00Z").getTime(),
      });

      const callOverview = async (query = {}) => {
        let payload = null;
        let status = 0;
        await handlers.getAnalyticsOverview(
          { user: { id: userId }, query },
          {
            status: (code) => {
              status = code;
              return { json: (body) => { payload = body; } };
            },
          },
          (err) => { throw err; }
        );
        return { status, payload };
      };

      // In Asia/Kolkata, BOTH 01:00 IST and 23:30 IST belong to Thursday 2026-12-17
      const istResult = await callOverview({ tz: "Asia/Kolkata" });
      assert.strictEqual(istResult.status, 200);
      assert.strictEqual(istResult.payload.data.metrics.timezone, "Asia/Kolkata");
      const istThu = istResult.payload.data.weeklyActivity.find((d) => d.date === "2026-12-17");
      const istWed = istResult.payload.data.weeklyActivity.find((d) => d.date === "2026-12-16");
      assert.strictEqual(istThu.day, "Thu");
      assert.strictEqual(istThu.count, 2, "01:00 IST and 23:30 IST must both bucket on Thu 2026-12-17 in Asia/Kolkata");
      assert.strictEqual(istWed.count, 0, "Wednesday must have 0 sessions in Asia/Kolkata");
      pass("01:00 IST and 23:30 IST Thursday sessions both bucket into Thu 2026-12-17 when tz=Asia/Kolkata");

      // In UTC (missing or explicit), 01:00 IST is 2026-12-16T19:30Z (Wed) and 23:30 IST is 2026-12-17T18:00Z (Thu)
      const utcResult = await callOverview({});
      assert.strictEqual(utcResult.status, 200);
      assert.strictEqual(utcResult.payload.data.metrics.timezone, "UTC");
      const utcWed = utcResult.payload.data.weeklyActivity.find((d) => d.date === "2026-12-16");
      const utcThu = utcResult.payload.data.weeklyActivity.find((d) => d.date === "2026-12-17");
      assert.strictEqual(utcWed.day, "Wed");
      assert.strictEqual(utcWed.count, 1);
      assert.strictEqual(utcThu.day, "Thu");
      assert.strictEqual(utcThu.count, 1);
      pass("Missing tz falls back to UTC where 01:00 IST -> Wed 2026-12-16 and 23:30 IST -> Thu 2026-12-17");

      // Invalid timezone falls back safely to UTC without SQL errors
      const invalidResult = await callOverview({ tz: "Not/A_Real_Zone" });
      assert.strictEqual(invalidResult.status, 200);
      assert.strictEqual(invalidResult.payload.data.metrics.timezone, "UTC");
      pass("Invalid IANA timezone defaults cleanly to UTC on real PostgreSQL");
    } finally {
      await pool.end();
    }
  } finally {
    if (createdDb) {
      await adminClient.query(
        "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
        [dbName]
      );
      await adminClient.query(`DROP DATABASE IF EXISTS "${dbName}"`);
    }
    await adminClient.end();
  }

  console.log("--------------------------------------------------");
  console.log(`Analytics Integration Tests Finished: ${passed} passed, 0 failed`);
  console.log("--------------------------------------------------");
};

run().catch((err) => {
  console.error("Analytics integration test error:", err);
  process.exit(1);
});
