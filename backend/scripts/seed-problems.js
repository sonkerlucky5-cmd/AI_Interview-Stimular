const { pool, withTransaction } = require("../config/db");
const { env, validateEnv } = require("../config/env");
const { loadProblemBatches } = require("./verify-problems");

const seedProblems = async () => {
  validateEnv();

  if (env.NODE_ENV === "production") {
    throw new Error("Refusing to run seed-problems against production database.");
  }

  const batches = loadProblemBatches(null, { requireReferenceSolution: false });
  const problems = batches.flatMap((batch) => batch.problems);

  let inserted = 0;
  let skipped = 0;

  await withTransaction(async (client) => {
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

  console.log(`DSA seed complete: inserted=${inserted}, skipped=${skipped}, total=${problems.length}`);
  return { inserted, skipped, total: problems.length };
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

module.exports = { seedProblems };
