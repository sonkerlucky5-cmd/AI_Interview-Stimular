const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { Pool } = require("pg");
const { fullSchemaSql } = require("./migrate");
const { normalizeDatabaseUrl } = require("../config/db");

const computeMigrationChecksum = (rawSql) =>
  crypto
    .createHash("sha256")
    .update(String(rawSql || "").replace(/\r\n/g, "\n"), "utf8")
    .digest("hex");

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

const ALLOWED_TLS_SSLMODES = new Set(["require", "verify-ca", "verify-full"]);
const ALLOWED_TLS_SSL_FLAGS = new Set(["true", "1", "require"]);

const assertProductionTls = (databaseUrl, pgSslMode = "") => {
  if (String(pgSslMode || "").trim().toLowerCase() === "disable") {
    throw new Error("Refusing production migrations with PGSSLMODE=disable; TLS is required.");
  }

  let parsed;
  try {
    parsed = new URL(normalizeDatabaseUrl(String(databaseUrl || "").trim()));
  } catch {
    throw new Error("DATABASE_URL is not a valid PostgreSQL connection URL.");
  }

  const sslmode = (parsed.searchParams.get("sslmode") || "").trim().toLowerCase();
  const sslParam = (parsed.searchParams.get("ssl") || "").trim().toLowerCase();

  if (
    sslmode === "disable" ||
    sslmode === "allow" ||
    sslmode === "prefer" ||
    sslParam === "false" ||
    sslParam === "0" ||
    (!ALLOWED_TLS_SSLMODES.has(sslmode) && !ALLOWED_TLS_SSL_FLAGS.has(sslParam))
  ) {
    throw new Error(
      "Production migrations require a TLS database URL (e.g. sslmode=require, verify-ca, verify-full, or ssl=true)."
    );
  }
};

const buildSslOption = (databaseUrl, nodeEnv, pgSslMode = process.env.PGSSLMODE ?? "") => {
  if (nodeEnv === "production") {
    assertProductionTls(databaseUrl, pgSslMode);
    return { rejectUnauthorized: true };
  }
  if (String(pgSslMode || "").trim().toLowerCase() === "disable") {
    return false;
  }
  const parsed = new URL(normalizeDatabaseUrl(String(databaseUrl || "postgresql://localhost/db").trim()));
  const sslmode = (parsed.searchParams.get("sslmode") || "").trim().toLowerCase();
  const sslParam = (parsed.searchParams.get("ssl") || "").trim().toLowerCase();

  if (sslmode === "verify-full" || sslmode === "verify-ca") {
    return { rejectUnauthorized: true };
  }
  if (ALLOWED_TLS_SSLMODES.has(sslmode) || ALLOWED_TLS_SSL_FLAGS.has(sslParam)) {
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

const resolveMigrationsDir = ({ migrationsDir, argv = [], env = process.env } = {}) => {
  if (migrationsDir && String(migrationsDir).trim()) {
    return path.resolve(String(migrationsDir).trim());
  }

  if (Array.isArray(argv)) {
    for (let i = 0; i < argv.length; i += 1) {
      const arg = String(argv[i] || "");
      if (arg.startsWith("--migrations-dir=")) {
        const val = arg.slice("--migrations-dir=".length).trim();
        if (val) return path.resolve(val);
      } else if (arg === "--migrations-dir" && i + 1 < argv.length) {
        const val = String(argv[i + 1] || "").trim();
        if (val) return path.resolve(val);
      }
    }
  }

  if (env && env.MIGRATIONS_DIR && String(env.MIGRATIONS_DIR).trim()) {
    return path.resolve(String(env.MIGRATIONS_DIR).trim());
  }

  return path.resolve(__dirname, "../migrations");
};

const ADVISORY_LOCK_KEY_1 = 78451203;
const ADVISORY_LOCK_KEY_2 = 1001;
const DEFAULT_LOCK_TIMEOUT_MS = 15000;
const DEFAULT_STATEMENT_TIMEOUT_MS = 60000;

const parseBoundedTimeoutMs = (rawValue, fallbackMs) => {
  const num = Number(rawValue);
  if (!Number.isFinite(num) || num < 100) return fallbackMs;
  return Math.min(600000, Math.round(num));
};

const emitStructuredLog = (
  logger,
  { event, filename = null, duration = 0, status = "info", message, ...rest },
  isError = false
) => {
  const payload = {
    timestamp: new Date().toISOString(),
    event,
    filename,
    duration,
    status,
    ...(message ? { message } : {}),
    ...rest,
  };
  const line = JSON.stringify(payload);
  if (isError && typeof logger.error === "function") {
    logger.error(line);
  } else {
    logger.log(line);
  }
  return payload;
};

const runMigrationsAll = async ({
  databaseUrl = process.env.DATABASE_URL,
  nodeEnv = process.env.NODE_ENV || "development",
  argv = process.argv.slice(2),
  confirmEnv = process.env,
  migrationsDir,
  dryRun = false,
  lockTimeoutMs,
  statementTimeoutMs,
  baseSchemaSql = fullSchemaSql,
  baseTables = BASE_TABLE_NAMES,
  createPoolFn,
  logger = console,
} = {}) => {
  const runStartMs = Date.now();
  const isDryRun = Boolean(dryRun || (Array.isArray(argv) && argv.includes("--dry-run")));
  const effectiveLockTimeoutMs = parseBoundedTimeoutMs(
    lockTimeoutMs ?? confirmEnv?.MIGRATE_LOCK_TIMEOUT_MS ?? process.env.MIGRATE_LOCK_TIMEOUT_MS,
    DEFAULT_LOCK_TIMEOUT_MS
  );
  const effectiveStatementTimeoutMs = parseBoundedTimeoutMs(
    statementTimeoutMs ??
      confirmEnv?.MIGRATE_STATEMENT_TIMEOUT_MS ??
      process.env.MIGRATE_STATEMENT_TIMEOUT_MS,
    DEFAULT_STATEMENT_TIMEOUT_MS
  );

  const effectiveMigrationsDir = resolveMigrationsDir({
    migrationsDir,
    argv,
    env: confirmEnv,
  });

  if (nodeEnv === "production" && !hasExplicitProductionConfirmation({ argv, env: confirmEnv })) {
    throw new Error(
      "Production safety guard: pass --yes or set CONFIRM_MIGRATE=true when NODE_ENV=production."
    );
  }

  const target = formatTargetInfo(databaseUrl);
  const pgSslMode = confirmEnv?.PGSSLMODE ?? process.env.PGSSLMODE ?? "";
  const sslOption = buildSslOption(databaseUrl, nodeEnv, pgSslMode);
  emitStructuredLog(logger, {
    event: isDryRun ? "migration_dry_run_start" : "migration_run_start",
    filename: null,
    duration: 0,
    status: "started",
    host: target.host,
    database: target.database,
    migrationsDir: effectiveMigrationsDir,
    dryRun: isDryRun,
  });

  const pool = createPoolFn
    ? createPoolFn(databaseUrl, nodeEnv, sslOption)
    : new Pool({
        connectionString: normalizeDatabaseUrl(databaseUrl),
        ssl: sslOption,
        connectionTimeoutMillis: 10000,
      });

  const client = await pool.connect();
  let advisoryLockAcquired = false;
  let activeTransaction = false;
  let baseSchemaApplied = false;
  const applied = [];
  const skipped = [];
  const pending = [];
  const verifiedChecksums = [];
  const unverifiedHistory = [];

  try {
    await client.query(
      "SELECT set_config('lock_timeout', $1, false), set_config('statement_timeout', $2, false);",
      [`${effectiveLockTimeoutMs}ms`, `${effectiveStatementTimeoutMs}ms`]
    );

    if (!isDryRun) {
      const lockStartMs = Date.now();
      await client.query("SELECT pg_advisory_lock($1, $2);", [
        ADVISORY_LOCK_KEY_1,
        ADVISORY_LOCK_KEY_2,
      ]);
      advisoryLockAcquired = true;
      emitStructuredLog(logger, {
        event: "advisory_lock_acquired",
        filename: null,
        duration: Date.now() - lockStartMs,
        status: "locked",
        host: target.host,
        database: target.database,
      });
    }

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

    // Partial base schema guard: refuse if some base tables exist while others are missing
    if (existingTables.size > 0 && missingBaseTables.length > 0) {
      throw new Error(
        `Partial base schema detected (${existingTables.size}/${baseTables.length} base tables present; missing: ${missingBaseTables.join(", ")}). Refusing to guess; repair or restore missing base tables manually.`
      );
    }

    let recordedMap = new Map();
    if (isDryRun) {
      const tableCheck = await client.query(
        "SELECT to_regclass('public.schema_migrations') AS table_name;"
      );
      if (tableCheck.rows?.[0]?.table_name) {
        const colCheck = await client.query(
          `
            SELECT 1
            FROM information_schema.columns
            WHERE table_schema = 'public'
              AND table_name = 'schema_migrations'
              AND column_name = 'checksum';
          `
        );
        const hasChecksumCol = (colCheck.rows || []).length > 0;
        const recordedRes = await client.query(
          hasChecksumCol
            ? "SELECT filename, checksum FROM schema_migrations ORDER BY filename ASC;"
            : "SELECT filename FROM schema_migrations ORDER BY filename ASC;"
        );
        recordedMap = new Map(
          (recordedRes.rows || []).map((row) => [row.filename, row.checksum ?? null])
        );
      }
    } else {
      await client.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          filename VARCHAR(255) PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
          checksum VARCHAR(128) DEFAULT NULL
        );
        ALTER TABLE schema_migrations
          ADD COLUMN IF NOT EXISTS checksum VARCHAR(128) DEFAULT NULL;
        CREATE INDEX IF NOT EXISTS idx_schema_migrations_applied_at
          ON schema_migrations (applied_at DESC);
      `);
      const recordedRes = await client.query(
        "SELECT filename, checksum FROM schema_migrations ORDER BY filename ASC;"
      );
      recordedMap = new Map(
        (recordedRes.rows || []).map((row) => [row.filename, row.checksum ?? null])
      );
    }

    const migrationFiles = fs
      .readdirSync(effectiveMigrationsDir)
      .filter((name) => name.toLowerCase().endsWith(".sql"))
      .sort((a, b) => a.localeCompare(b, "en"));

    const adoptingExistingDb =
      existingTables.size === baseTables.length && recordedMap.size === 0;

    if (isDryRun) {
      if (missingBaseTables.length > 0) {
        emitStructuredLog(logger, {
          event: "base_schema_pending",
          filename: "migrate.js",
          duration: 0,
          status: "pending",
          missingTables: missingBaseTables.length,
        });
      } else {
        emitStructuredLog(logger, {
          event: "base_schema_present",
          filename: "migrate.js",
          duration: 0,
          status: "skipped",
        });
      }

      for (const filename of migrationFiles) {
        const t0 = Date.now();
        const rawSql = fs.readFileSync(path.join(effectiveMigrationsDir, filename), "utf8");
        const fileChecksum = computeMigrationChecksum(rawSql);

        if (recordedMap.has(filename)) {
          const storedChecksum = recordedMap.get(filename);
          if (!storedChecksum) {
            unverifiedHistory.push(filename);
            skipped.push(filename);
            emitStructuredLog(logger, {
              event: "migration_dry_run_status",
              filename,
              duration: Date.now() - t0,
              status: "history_without_checksum",
              message: "history recorded without checksum (not verified)",
            });
          } else if (storedChecksum !== fileChecksum) {
            emitStructuredLog(
              logger,
              {
                event: "migration_dry_run_status",
                filename,
                duration: Date.now() - t0,
                status: "checksum_mismatch",
                message: `Checksum mismatch for ${filename}`,
              },
              true
            );
            throw new Error(
              `Checksum mismatch for already applied migration ${filename} (recorded=${storedChecksum}, current=${fileChecksum}). Refusing to proceed.`
            );
          } else {
            verifiedChecksums.push(filename);
            skipped.push(filename);
            emitStructuredLog(logger, {
              event: "migration_dry_run_status",
              filename,
              duration: Date.now() - t0,
              status: "verified",
              checksum: storedChecksum.slice(0, 12),
            });
          }
          continue;
        }

        assertSafeMigrationSql(rawSql, filename);
        pending.push({
          filename,
          checksum: adoptingExistingDb ? null : fileChecksum,
          checksumStatus: adoptingExistingDb ? "will_adopt_without_checksum" : "pending",
        });
        emitStructuredLog(logger, {
          event: "migration_dry_run_status",
          filename,
          duration: Date.now() - t0,
          status: adoptingExistingDb ? "pending_adoption_unverified" : "pending",
          checksum: adoptingExistingDb ? null : fileChecksum.slice(0, 12),
        });
      }

      emitStructuredLog(logger, {
        event: "migration_dry_run_complete",
        filename: null,
        duration: Date.now() - runStartMs,
        status: "dry_run",
        baseSchemaPending: missingBaseTables.length > 0,
        pendingCount: pending.length,
        skippedCount: skipped.length,
        checksumVerifiedCount: verifiedChecksums.length,
        historyWithoutChecksumCount: unverifiedHistory.length,
      });

      return {
        target,
        dryRun: true,
        baseSchemaPending: missingBaseTables.length > 0,
        baseSchemaApplied: false,
        applied: [],
        pending,
        skipped,
        verifiedChecksums,
        unverifiedHistory,
      };
    }

    if (missingBaseTables.length > 0) {
      const baseStart = Date.now();
      assertSafeMigrationSql(baseSchemaSql, "base_schema (migrate.js)");
      await client.query("BEGIN");
      activeTransaction = true;
      try {
        await client.query(baseSchemaSql);
        await client.query("COMMIT");
        activeTransaction = false;
        baseSchemaApplied = true;
        emitStructuredLog(logger, {
          event: "base_schema_applied",
          filename: "migrate.js",
          duration: Date.now() - baseStart,
          status: "applied",
        });
      } catch (err) {
        if (activeTransaction) {
          try {
            await client.query("ROLLBACK");
          } catch {
            // Preserve primary error
          }
          activeTransaction = false;
        }
        emitStructuredLog(
          logger,
          {
            event: "base_schema_failed",
            filename: "migrate.js",
            duration: Date.now() - baseStart,
            status: "failed",
            message: err.message,
          },
          true
        );
        throw err;
      }
    } else {
      emitStructuredLog(logger, {
        event: "base_schema_present",
        filename: "migrate.js",
        duration: 0,
        status: "skipped",
      });
    }

    for (const filename of migrationFiles) {
      const fileStartMs = Date.now();
      const filePath = path.join(effectiveMigrationsDir, filename);
      const rawSql = fs.readFileSync(filePath, "utf8");
      const fileChecksum = computeMigrationChecksum(rawSql);

      if (recordedMap.has(filename)) {
        const storedChecksum = recordedMap.get(filename);
        if (!storedChecksum) {
          unverifiedHistory.push(filename);
          skipped.push(filename);
          emitStructuredLog(logger, {
            event: "migration_skipped",
            filename,
            duration: Date.now() - fileStartMs,
            status: "unverified_history",
            message: "history recorded without checksum (not verified)",
          });
          continue;
        }
        if (storedChecksum !== fileChecksum) {
          emitStructuredLog(
            logger,
            {
              event: "migration_checksum_mismatch",
              filename,
              duration: Date.now() - fileStartMs,
              status: "failed",
              message: `Checksum mismatch for ${filename}`,
            },
            true
          );
          throw new Error(
            `Checksum mismatch for already applied migration ${filename} (recorded=${storedChecksum}, current=${fileChecksum}). Refusing to proceed.`
          );
        }
        verifiedChecksums.push(filename);
        skipped.push(filename);
        emitStructuredLog(logger, {
          event: "migration_skipped",
          filename,
          duration: Date.now() - fileStartMs,
          status: "verified",
          checksum: storedChecksum.slice(0, 12),
        });
        continue;
      }

      assertSafeMigrationSql(rawSql, filename);
      const executableSql = stripOuterTransactionWrappers(rawSql);
      const recordedChecksum = adoptingExistingDb ? null : fileChecksum;

      await client.query("BEGIN");
      activeTransaction = true;
      try {
        if (executableSql) {
          await client.query(executableSql);
        }
        await client.query(
          "INSERT INTO schema_migrations (filename, checksum) VALUES ($1, $2) ON CONFLICT (filename) DO NOTHING;",
          [filename, recordedChecksum]
        );
        await client.query("COMMIT");
        activeTransaction = false;
        applied.push(filename);

        if (adoptingExistingDb) {
          unverifiedHistory.push(filename);
          emitStructuredLog(logger, {
            event: "migration_adopted",
            filename,
            duration: Date.now() - fileStartMs,
            status: "adopted_without_checksum",
            message: "history recorded without checksum (not verified)",
          });
        } else {
          emitStructuredLog(logger, {
            event: "migration_applied",
            filename,
            duration: Date.now() - fileStartMs,
            status: "applied",
            checksum: fileChecksum.slice(0, 12),
          });
        }
      } catch (err) {
        if (activeTransaction) {
          try {
            await client.query("ROLLBACK");
          } catch {
            // Preserve primary migration failure
          }
          activeTransaction = false;
        }
        emitStructuredLog(
          logger,
          {
            event: "migration_failed",
            filename,
            duration: Date.now() - fileStartMs,
            status: "rolled_back",
            message: err.message,
          },
          true
        );
        throw err;
      }
    }

    emitStructuredLog(logger, {
      event: "migration_run_complete",
      filename: null,
      duration: Date.now() - runStartMs,
      status: "completed",
      host: target.host,
      database: target.database,
      baseSchemaApplied,
      appliedCount: applied.length,
      skippedCount: skipped.length,
      checksumVerifiedCount: verifiedChecksums.length,
      historyWithoutChecksumCount: unverifiedHistory.length,
    });

    return {
      target,
      dryRun: false,
      baseSchemaApplied,
      applied,
      pending: [],
      skipped,
      verifiedChecksums,
      unverifiedHistory,
    };
  } catch (err) {
    if (activeTransaction) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Ignore secondary rollback error
      }
      activeTransaction = false;
    }
    throw err;
  } finally {
    if (advisoryLockAcquired) {
      try {
        await client.query("SELECT pg_advisory_unlock($1, $2);", [
          ADVISORY_LOCK_KEY_1,
          ADVISORY_LOCK_KEY_2,
        ]);
      } catch {
        // Ignore unlock errors on broken sockets before release
      }
    }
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
  ADVISORY_LOCK_KEY_1,
  ADVISORY_LOCK_KEY_2,
  computeMigrationChecksum,
  formatTargetInfo,
  assertProductionTls,
  buildSslOption,
  assertSafeMigrationSql,
  stripOuterTransactionWrappers,
  hasExplicitProductionConfirmation,
  resolveMigrationsDir,
  emitStructuredLog,
  runMigrationsAll,
};
