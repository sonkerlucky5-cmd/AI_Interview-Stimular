const { pool, withTransaction } = require("../config/db");

class Dsa {
  static async listProblems() {
    const { rows } = await pool.query(
      `SELECT id, slug, title, statement, difficulty, topics, constraints, examples,
              starter_code, time_limit_ms, memory_limit_kb
       FROM coding_questions WHERE is_active = true ORDER BY title ASC`
    );
    return rows;
  }

  static async findProblemById(id, db = pool) {
    const { rows } = await db.query(
      `SELECT * FROM coding_questions WHERE id = $1 AND is_active = true`, [id]
    );
    return rows[0] || null;
  }

  static async createSubmission({ userId, problemId, language, code, status }, db = pool) {
    const finishedAt = status === "running" ? null : new Date();
    const { rows } = await db.query(
      `INSERT INTO coding_submissions (question_id, user_id, language, source_code, status, finished_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, created_at`,
      [problemId, userId, language, code, status, finishedAt]
    );
    return rows[0];
  }

  static async countDailyRunnerSubmissions(userId, db = pool) {
    const { rows } = await db.query(
      `SELECT COUNT(*)::int AS count
       FROM coding_submissions
       WHERE user_id = $1
         AND status <> 'execution_disabled'
         AND runner_reference IS DISTINCT FROM 'not_dispatched'
         AND created_at >= date_trunc('day', CURRENT_TIMESTAMP AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`,
      [userId]
    );
    return rows[0]?.count || 0;
  }

  static async finishSubmission({ submissionId, verdict, runnerReference, results, passed, total, executionMs, memoryKb }, transactionFn = withTransaction) {
    await transactionFn(async (client) => {
      await client.query(
        `UPDATE coding_submissions SET status = $2, runner_reference = $3, finished_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [submissionId, verdict, runnerReference || null]
      );
      await client.query(
        `INSERT INTO coding_test_results (submission_id, passed_count, total_count, execution_ms, memory_kb, summary, verdict, test_results)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
        [submissionId, passed, total, executionMs, memoryKb, `${passed}/${total} tests passed`, verdict, JSON.stringify(results)]
      );
    });
  }

  static async getUserProgress(userId, db = pool) {
    const { rows } = await db.query(
      `SELECT
         cs.question_id,
         BOOL_OR(cs.status = 'accepted') AS solved,
         COUNT(*)::int AS attempts,
         MAX(cs.created_at) AS last_submitted_at
       FROM coding_submissions cs
       INNER JOIN coding_questions cq ON cq.id = cs.question_id AND cq.is_active = true
       WHERE cs.user_id = $1 AND cs.status <> 'execution_disabled'
       GROUP BY cs.question_id`,
      [userId]
    );
    return rows;
  }

  static async listUserSubmissions(userId, questionId, limit = 20) {
    const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 50);
    const { rows } = await pool.query(
      `SELECT
         cs.id,
         cs.question_id,
         cs.language,
         cs.status,
         cs.created_at,
         cs.finished_at,
         ctr.passed_count,
         ctr.total_count,
         ctr.execution_ms,
         ctr.memory_kb,
         ctr.summary,
         ctr.verdict
       FROM coding_submissions cs
       LEFT JOIN coding_test_results ctr ON ctr.submission_id = cs.id
       WHERE cs.user_id = $1 AND cs.question_id = $2
       ORDER BY cs.created_at DESC
       LIMIT $3`,
      [userId, questionId, safeLimit]
    );
    return rows;
  }
}

module.exports = Dsa;
