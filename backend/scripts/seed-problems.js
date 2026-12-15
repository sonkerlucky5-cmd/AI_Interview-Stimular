const { Pool } = require("pg");
const { pool, withTransaction, normalizeDatabaseUrl } = require("../config/db");
const { env } = require("../config/env");
const { loadProblemBatches } = require("./verify-problems");

const ALLOWED_TLS_SSLMODES = new Set(["require", "verify-ca", "verify-full"]);
const ALLOWED_TLS_SSL_FLAGS = new Set(["true", "1", "require"]);

const formatSeedTarget = (databaseUrl) => {
  if (!databaseUrl || !String(databaseUrl).trim()) {
    throw new Error("DATABASE_URL is required to seed DSA problems.");
  }

  let parsed;
  try {
    parsed = new URL(normalizeDatabaseUrl(String(databaseUrl).trim()));
  } catch {
    throw new Error("DATABASE_URL is not a valid PostgreSQL connection URL.");
  }

  return {
    host: parsed.host || parsed.hostname || "unknown",
    database: parsed.pathname.replace(/^\/+/, "") || "(default)",
    parsedUrl: parsed,
  };
};

const assertProductionTls = (databaseUrl, pgSslMode = "") => {
  if (String(pgSslMode || "").trim().toLowerCase() === "disable") {
    throw new Error("Refusing production seed with PGSSLMODE=disable; TLS is required.");
  }

  const { host, database, parsedUrl } = formatSeedTarget(databaseUrl);
  const sslmode = (parsedUrl.searchParams.get("sslmode") || "").trim().toLowerCase();
  const sslParam = (parsedUrl.searchParams.get("ssl") || "").trim().toLowerCase();

  if (
    sslmode === "disable" ||
    sslmode === "allow" ||
    sslmode === "prefer" ||
    sslParam === "false" ||
    sslParam === "0" ||
    (!ALLOWED_TLS_SSLMODES.has(sslmode) && !ALLOWED_TLS_SSL_FLAGS.has(sslParam))
  ) {
    throw new Error(
      "Production seeding requires a TLS database URL (e.g. sslmode=require, verify-ca, verify-full, or ssl=true)."
    );
  }

  return { host, database };
};

const buildSeedSslOption = (databaseUrl, nodeEnv, pgSslMode = process.env.PGSSLMODE ?? "") => {
  if (nodeEnv === "production") {
    assertProductionTls(databaseUrl, pgSslMode);
    return { rejectUnauthorized: true };
  }
  if (String(pgSslMode || "").trim().toLowerCase() === "disable") {
    return false;
  }
  const { parsedUrl } = formatSeedTarget(databaseUrl);
  const sslmode = (parsedUrl.searchParams.get("sslmode") || "").trim().toLowerCase();
  const sslParam = (parsedUrl.searchParams.get("ssl") || "").trim().toLowerCase();
  if (sslmode === "verify-full" || sslmode === "verify-ca") {
    return { rejectUnauthorized: true };
  }
  if (ALLOWED_TLS_SSLMODES.has(sslmode) || ALLOWED_TLS_SSL_FLAGS.has(sslParam)) {
    return { rejectUnauthorized: false };
  }
  return false;
};

const runWithCustomPool = async (customPool, callback) => {
  const client = await customPool.connect();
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
    await customPool.end();
  }
};

const seedProblems = async ({
  nodeEnv = process.env.NODE_ENV ?? env.NODE_ENV ?? "development",
  allowProductionSeed = process.env.ALLOW_PRODUCTION_SEED,
  databaseUrl = process.env.DATABASE_URL ?? env.DATABASE_URL ?? "",
  pgSslMode = process.env.PGSSLMODE ?? "",
  withTransactionFn,
  createPoolFn,
  loadBatchesFn = loadProblemBatches,
  logger = console,
} = {}) => {
  const isProduction = nodeEnv === "production";
  const prodSeedAllowed = String(allowProductionSeed || "").toLowerCase() === "true";

  if (isProduction && !prodSeedAllowed) {
    throw new Error(
      "Refusing to run seed-problems against production database. Set ALLOW_PRODUCTION_SEED=true on this command to explicitly allow production seeding."
    );
  }

  const target = isProduction
    ? assertProductionTls(databaseUrl, pgSslMode)
    : formatSeedTarget(databaseUrl);
  const sslOption = buildSeedSslOption(databaseUrl, nodeEnv, pgSslMode);

  logger.log(`[seed:problems] Target host: ${target.host} | Database: ${target.database}`);

  const batches = loadBatchesFn(null, { requireReferenceSolution: false });
  const problems = batches.flatMap((batch) => batch.problems);

  let inserted = 0;
  let skipped = 0;

  const executeTx = withTransactionFn
    ? withTransactionFn
    : createPoolFn
      ? (cb) => runWithCustomPool(createPoolFn(databaseUrl, sslOption), cb)
      : databaseUrl && databaseUrl !== env.DATABASE_URL
        ? (cb) =>
            runWithCustomPool(
              new Pool({
                connectionString: normalizeDatabaseUrl(databaseUrl),
                ssl: sslOption,
                connectionTimeoutMillis: 10000,
              }),
              cb
            )
        : withTransaction;

  await executeTx(async (client) => {
    for (const problem of problems) {
      const result = await client.query(
        `INSERT INTO coding_questions
          (slug, title, statement, difficulty, topics, constraints, examples, starter_code, test_cases, time_limit_ms, memory_limit_kb, is_active)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8::jsonb, $9::jsonb, $10, $11, $12)
         ON CONFLICT (slug) DO NOTHING
         RETURNING id`,
        [
          problem.slug,
          problem.title,
          problem.statement,
          problem.difficulty,
          JSON.stringify(problem.topics),
          JSON.stringify(problem.constraints),
          JSON.stringify(problem.examples),
          JSON.stringify({
            javascript: problem.starter_code.javascript,
            python: problem.starter_code.python,
          }),
          JSON.stringify(problem.test_cases),
          problem.time_limit_ms,
          problem.memory_limit_kb,
          problem.is_active,
        ]
      );

      if (result.rowCount > 0) {
        inserted += 1;
      } else {
        skipped += 1;
      }
    }
  });

  logger.log(`DSA seed complete: inserted=${inserted}, skipped=${skipped}, total=${problems.length}`);
  return { inserted, skipped, total: problems.length, target, sslOption };
};

if (require.main === module) {
  seedProblems()
    .catch((error) => {
      console.error("Failed to seed DSA problems:", error.message);
      process.exitCode = 1;
    })
    .finally(async () => {
      await pool.end();
    });
}

module.exports = {
  seedProblems,
  formatSeedTarget,
  assertProductionTls,
  buildSeedSslOption,
};
