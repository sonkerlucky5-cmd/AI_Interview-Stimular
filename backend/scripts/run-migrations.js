const fs = require("fs");
const path = require("path");
const { Pool } = require("pg");
const { fullSchemaSql } = require("./migrate");
const { normalizeDatabaseUrl } = require("../config/db");

const BASE_TABLE_NAMES = [
  "users",
  "resumes",
  "job_descriptions",
  "resume_matches",
  "interviews",
  "interview_questions",
  "interview_answers",
  "answer_evaluations",
  "coding_questions",
  "coding_submissions",
  "coding_test_results",
  "learning_plans",
  "learning_plan_items",
  "interview_reports",
  "ai_usage_events",
];

const DESTRUCTIVE_SQL_PATTERN =
  /\b(DROP\s+(?:TABLE|DATABASE|SCHEMA|COLUMN|INDEX|CONSTRAINT|VIEW|TRIGGER|FUNCTION)|ALTER\s+TABLE\s+[a-zA-Z0-9_."]+\s+DROP\b|TRUNCATE\s+(?:TABLE\s+)?[a-zA-Z0-9_."]+|DELETE\s+FROM)\b/i;

const formatTargetInfo = (databaseUrl) => {
  if (!databaseUrl || !String(databaseUrl).trim()) {
    throw new Error("DATABASE_URL is required to run database migrations.");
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
  };
};

const buildSslOption = (databaseUrl, nodeEnv) => {
  if (process.env.PGSSLMODE === "disable") {
    return false;
  }
  if (nodeEnv === "production") {
    return { rejectUnauthorized: true };
  }
  const raw = String(databaseUrl || "");
  if (
    raw.includes("sslmode=require") ||
    raw.includes("sslmode=verify-full") ||
    raw.includes("ssl=true")
  ) {
    return { rejectUnauthorized: false };
  }
  return false;
};

/**
 * Strips comments and non-DO string literals so destructive checks inspect executable SQL
 * without false positives on seeded data (e.g. $json$...$json$ or quoted text).
 */
const extractInspectableSql = (sql) => {
  const input = String(sql || "");
  let out = "";
  let i = 0;

  while (i < input.length) {
    // Line comment
    if (input[i] === "-" && input[i + 1] === "-") {
      const nl = input.indexOf("\n", i);
      i = nl === -1 ? input.length : nl + 1;
      out += "\n";
      continue;
    }

    // Block comment
    if (input[i] === "/" && input[i + 1] === "*") {
      const end = input.indexOf("*/", i + 2);
      i = end === -1 ? input.length : end + 2;
      out += " ";
      continue;
    }

    // Single-quoted literal
    if (input[i] === "'") {
      i += 1;
      while (i < input.length) {
        if (input[i] === "'" && input[i + 1] === "'") {
          i += 2;
        } else if (input[i] === "'") {
          i += 1;
          break;
        } else {
          i += 1;
        }
      }
      out += " '' ";
      continue;
    }

    // Dollar-quoted blocks: preserve DO $$ ... END $$; internals for inspection, skip data literals like $json$...$json$
    if (input[i] === "$") {
      const match = input.slice(i).match(/^\$([a-zA-Z0-9_]*)\$/);
      if (match) {
        const tag = match[0];
        if (tag === "$$") {
          i += tag.length;
          out += " ";
          continue;
        }
        const closeIdx = input.indexOf(tag, i + tag.length);
        i = closeIdx === -1 ? input.length : closeIdx + tag.length;
        out += " '' ";
        continue;
      }
    }

    out += input[i];
    i += 1;
  }

  return out;
};

const assertSafeMigrationSql = (sql, filename = "migration") => {
  const inspectable = extractInspectableSql(sql);
  const match = inspectable.match(DESTRUCTIVE_SQL_PATTERN);
  if (match) {
    throw new Error(
      `Refusing destructive SQL statement (${match[1].trim()}) in ${filename}.`
    );
  }
};

/**
 * Strips top-level BEGIN; / COMMIT; wrapper lines outside string literals, comments,
 * and dollar-quoted blocks so each file runs cleanly inside one runner transaction.
 */
const stripOuterTransactionWrappers = (sql) => {
  const input = String(sql || "");
  let out = "";
  let i = 0;
  let dollarDepthTag = null;

  while (i < input.length) {
    // Pass comments through unchanged
    if (!dollarDepthTag && input[i] === "-" && input[i + 1] === "-") {
      const nl = input.indexOf("\n", i);
      const end = nl === -1 ? input.length : nl + 1;
      out += input.slice(i, end);
      i = end;
      continue;
    }

    if (!dollarDepthTag && input[i] === "/" && input[i + 1] === "*") {
      const close = input.indexOf("*/", i + 2);
      const end = close === -1 ? input.length : close + 2;
      out += input.slice(i, end);
      i = end;
      continue;
    }

    // Track dollar-quoted blocks verbatim so DO $$ BEGIN ... END $$; stays intact
    if (input[i] === "$") {
      const match = input.slice(i).match(/^\$([a-zA-Z0-9_]*)\$/);
      if (match) {
        const tag = match[0];
        if (!dollarDepthTag) {
          dollarDepthTag = tag;
        } else if (dollarDepthTag === tag) {
          dollarDepthTag = null;
        }
        out += tag;
        i += tag.length;
        continue;
      }
    }

    if (dollarDepthTag) {
      out += input[i];
      i += 1;
      continue;
    }

    // Track single-quoted strings verbatim
    if (input[i] === "'") {
      const start = i;
      i += 1;
      while (i < input.length) {
        if (input[i] === "'" && input[i + 1] === "'") {
          i += 2;
        } else if (input[i] === "'") {
          i += 1;
          break;
        } else {
          i += 1;
        }
      }
      out += input.slice(start, i);
      continue;
    }

    // Match top-level BEGIN; or COMMIT; statements
    const prevChar = i === 0 ? "\n" : input[i - 1];
    if (/[\s;]/.test(prevChar)) {
      const wrapperMatch = input.slice(i).match(/^(BEGIN|COMMIT)\s*;/i);
      if (wrapperMatch) {
        i += wrapperMatch[0].length;
        continue;
      }
    }

    out += input[i];
    i += 1;
  }

  return out.trim();
};

const hasExplicitProductionConfirmation = ({ argv = [], env = process.env } = {}) => {
  const hasFlag = Array.isArray(argv) && argv.includes("--yes");
  const hasEnv = String(env.CONFIRM_MIGRATE || "").toLowerCase() === "true";
  return hasFlag || hasEnv;
};

const runMigrationsAll = async ({
  databaseUrl = process.env.DATABASE_URL,
  nodeEnv = process.env.NODE_ENV || "development",
  argv = process.argv.slice(2),
  confirmEnv = process.env,
  migrationsDir = path.resolve(__dirname, "../migrations"),
  baseSchemaSql = fullSchemaSql,
  baseTables = BASE_TABLE_NAMES,
  createPoolFn,
  logger = console,
} = {}) => {
  if (nodeEnv === "production" && !hasExplicitProductionConfirmation({ argv, env: confirmEnv })) {
    throw new Error(
      "Production safety guard: pass --yes or set CONFIRM_MIGRATE=true when NODE_ENV=production."
    );
  }

  const target = formatTargetInfo(databaseUrl);
  logger.log(`[db:migrate:all] Target host: ${target.host} | Database: ${target.database}`);

  const pool = createPoolFn
    ? createPoolFn(databaseUrl, nodeEnv)
    : new Pool({
        connectionString: normalizeDatabaseUrl(databaseUrl),
        ssl: buildSslOption(databaseUrl, nodeEnv),
        connectionTimeoutMillis: 10000,
      });

  const client = await pool.connect();
  let baseSchemaApplied = false;
  const applied = [];
  const skipped = [];

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename VARCHAR(255) PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);

    const baseCheck = await client.query(
      `
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_name = ANY($1::text[]);
      `,
      [baseTables]
    );
    const existingTables = new Set((baseCheck.rows || []).map((row) => row.table_name));
    const missingBaseTables = baseTables.filter((name) => !existingTables.has(name));

    if (missingBaseTables.length > 0) {
      assertSafeMigrationSql(baseSchemaSql, "base_schema (migrate.js)");
      logger.log(
        `[db:migrate:all] Missing base tables (${missingBaseTables.join(", ")}); applying base schema...`
      );
      await client.query("BEGIN");
      try {
        await client.query(baseSchemaSql);
        await client.query("COMMIT");
        baseSchemaApplied = true;
      } catch (err) {
        try {
          await client.query("ROLLBACK");
        } catch {
          // Preserve primary error
        }
        throw err;
      }
    } else {
      logger.log("[db:migrate:all] Base schema tables already present; skipping base schema.");
    }

    const migrationFiles = fs
      .readdirSync(migrationsDir)
      .filter((name) => name.toLowerCase().endsWith(".sql"))
      .sort((a, b) => a.localeCompare(b, "en"));

    const recordedRes = await client.query(
      "SELECT filename FROM schema_migrations ORDER BY filename ASC;"
    );
    const recordedSet = new Set((recordedRes.rows || []).map((row) => row.filename));

    for (const filename of migrationFiles) {
      if (recordedSet.has(filename)) {
        logger.log(`[db:migrate:all] Skipping already recorded migration: ${filename}`);
        skipped.push(filename);
        continue;
      }

      const filePath = path.join(migrationsDir, filename);
      const rawSql = fs.readFileSync(filePath, "utf8");
      assertSafeMigrationSql(rawSql, filename);
      const executableSql = stripOuterTransactionWrappers(rawSql);

      await client.query("BEGIN");
      try {
        if (executableSql) {
          await client.query(executableSql);
        }
        await client.query(
          "INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING;",
          [filename]
        );
        await client.query("COMMIT");
        logger.log(`[db:migrate:all] Applied migration: ${filename}`);
        applied.push(filename);
      } catch (err) {
        try {
          await client.query("ROLLBACK");
        } catch {
          // Preserve primary migration failure
        }
        throw err;
      }
    }

    logger.log(
      `[db:migrate:all] Done. baseSchemaApplied=${baseSchemaApplied}, applied=${applied.length}, skipped=${skipped.length}`
    );

    return {
      target,
      baseSchemaApplied,
      applied,
      skipped,
    };
  } finally {
    if (typeof client.release === "function") {
      client.release();
    }
    if (typeof pool.end === "function") {
      await pool.end();
    }
  }
};

if (require.main === module) {
  require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
  runMigrationsAll()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error("[db:migrate:all] Failed:", err.message);
      process.exit(1);
    });
}

module.exports = {
  BASE_TABLE_NAMES,
  formatTargetInfo,
  assertSafeMigrationSql,
  stripOuterTransactionWrappers,
  hasExplicitProductionConfirmation,
  runMigrationsAll,
};
