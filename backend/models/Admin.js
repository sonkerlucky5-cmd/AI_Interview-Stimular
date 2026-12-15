const { pool, withTransaction } = require("../config/db");
const ApiError = require("../utils/ApiError");

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ALLOWED_ROLES = new Set(["candidate", "admin"]);

class Admin {
  /**
   * Returns numeric aggregates only. Never returns raw user text, answers, resumes, or code.
   */
  static async getOverview() {
    const { rows } = await pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM users) AS total_users,
        (SELECT COUNT(*)::int FROM users WHERE role = 'admin') AS admin_count,
        (SELECT COUNT(*)::int FROM interviews) AS total_interviews,
        (SELECT COUNT(*)::int FROM interviews WHERE status = 'completed') AS completed_interviews,
        (SELECT COUNT(*)::int FROM resumes WHERE deleted_at IS NULL) AS total_resumes,
        (SELECT COUNT(*)::int FROM resume_documents) AS total_resume_builder_docs,
        (SELECT COUNT(*)::int FROM coding_submissions) AS total_coding_submissions,
        (SELECT COUNT(*)::int FROM ai_usage_events) AS total_ai_usage_events,
        (
          SELECT COALESCE(ROUND(AVG((scores->>'overall')::numeric), 1), 0)::float
          FROM answer_evaluations
          WHERE evaluation_source = 'ai'
            AND evaluation_status = 'completed'
            AND (scores->>'overall') ~ '^[0-9]+(\\.[0-9]+)?$'
        ) AS average_score
    `);

    const row = rows[0] || {};
    return {
      totalUsers: row.total_users || 0,
      adminCount: row.admin_count || 0,
      totalInterviews: row.total_interviews || 0,
      completedInterviews: row.completed_interviews || 0,
      averageScore: Number(row.average_score || 0),
      totalResumes: row.total_resumes || 0,
      totalResumeBuilderDocs: row.total_resume_builder_docs || 0,
      totalCodingSubmissions: row.total_coding_submissions || 0,
      totalAiUsageEvents: row.total_ai_usage_events || 0,
    };
  }

  /**
   * Returns paginated safe user summaries (id, name, email, role, tier, created_at, and counts).
   * Explicitly excludes password hashes and any user-authored text or uploaded data.
   */
  static async listUsers({ search = "", page = 1, limit = 20 } = {}) {
    const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 100);
    const safePage = Math.max(Number(page) || 1, 1);
    const offset = (safePage - 1) * safeLimit;
    const trimmedSearch = String(search || "").trim();

    const params = [];
    let whereClause = "";
    if (trimmedSearch) {
      params.push(`%${trimmedSearch}%`);
      whereClause = `WHERE u.name ILIKE $1 OR u.email ILIKE $1`;
    }

    const countResult = await pool.query(
      `SELECT COUNT(*)::int AS total FROM users u ${whereClause}`,
      params
    );
    const total = countResult.rows[0]?.total || 0;

    const listParams = [...params, safeLimit, offset];
    const limitIdx = params.length + 1;
    const offsetIdx = params.length + 2;

    const { rows } = await pool.query(
      `
        SELECT
          u.id,
          u.name,
          u.email,
          u.role,
          COALESCE(u.tier, 'free')::varchar AS tier,
          u.created_at,
          (SELECT COUNT(*)::int FROM interviews i WHERE i.user_id = u.id) AS interviews_count,
          (SELECT COUNT(*)::int FROM resumes r WHERE r.user_id = u.id AND r.deleted_at IS NULL) AS resumes_count,
          (SELECT COUNT(*)::int FROM coding_submissions cs WHERE cs.user_id = u.id) AS coding_submissions_count
        FROM users u
        ${whereClause}
        ORDER BY u.created_at DESC
        LIMIT $${limitIdx} OFFSET $${offsetIdx}
      `,
      listParams
    );

    return {
      users: rows,
      total,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    };
  }

  /**
   * Updates a user's role atomically with self-demotion and last-admin protections.
   */
  static async updateUserRole({ targetUserId, nextRole, actingAdminId }) {
    if (typeof targetUserId !== "string" || !UUID_RE.test(targetUserId)) {
      throw new ApiError(400, "Invalid user ID format.", "INVALID_USER_ID");
    }

    const cleanRole = typeof nextRole === "string" ? nextRole.trim().toLowerCase() : "";
    if (!ALLOWED_ROLES.has(cleanRole)) {
      throw new ApiError(400, "role must be 'candidate' or 'admin'.", "INVALID_ROLE");
    }

    if (targetUserId === actingAdminId && cleanRole !== "admin") {
      throw new ApiError(400, "You cannot remove your own admin role.", "SELF_DEMOTION_FORBIDDEN");
    }

    return withTransaction(async (client) => {
      const targetResult = await client.query(
        "SELECT id, role FROM users WHERE id = $1 FOR UPDATE",
        [targetUserId]
      );
      const existing = targetResult.rows[0];
      if (!existing) {
        throw new ApiError(404, "User not found.", "USER_NOT_FOUND");
      }

      if (existing.role === "admin" && cleanRole !== "admin") {
        const adminsResult = await client.query(
          "SELECT id FROM users WHERE role = 'admin' FOR UPDATE"
        );
        if (adminsResult.rows.length <= 1) {
          throw new ApiError(
            400,
            "Cannot demote the last remaining admin.",
            "LAST_ADMIN_PROTECTED"
          );
        }
      }

      const { rows } = await client.query(
        `
          UPDATE users
          SET role = $2, updated_at = NOW()
          WHERE id = $1
          RETURNING id, name, email, role, 'free'::varchar AS tier, created_at
        `,
        [targetUserId, cleanRole]
      );
      return rows[0];
    });
  }
}

module.exports = Admin;
