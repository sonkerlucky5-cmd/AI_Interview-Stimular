const { pool } = require("../config/db");

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

class ResumeDocument {
  static isValidUuid(id) {
    return typeof id === "string" && UUID_RE.test(id);
  }

  static async create({ userId, title, template = "classic", data = {} }, db = pool) {
    const query = `
      INSERT INTO resume_documents (user_id, title, template, data)
      VALUES ($1, $2, $3, $4::jsonb)
      RETURNING id, user_id, title, template, data, created_at, updated_at;
    `;
    const { rows } = await db.query(query, [
      userId,
      title,
      template,
      JSON.stringify(data),
    ]);
    return rows[0];
  }

  static async findByUser(userId) {
    const query = `
      SELECT id, user_id, title, template, data, created_at, updated_at
      FROM resume_documents
      WHERE user_id = $1
      ORDER BY updated_at DESC;
    `;
    const { rows } = await pool.query(query, [userId]);
    return rows;
  }

  static async findByIdAndUser(id, userId) {
    if (!ResumeDocument.isValidUuid(id)) {
      return null;
    }
    const query = `
      SELECT id, user_id, title, template, data, created_at, updated_at
      FROM resume_documents
      WHERE id = $1 AND user_id = $2;
    `;
    const { rows } = await pool.query(query, [id, userId]);
    return rows[0] || null;
  }

  static async countByUser(userId, db = pool) {
    const query = `
      SELECT COUNT(*)::int AS count
      FROM resume_documents
      WHERE user_id = $1;
    `;
    const { rows } = await db.query(query, [userId]);
    return rows[0]?.count || 0;
  }

  static async updateByIdAndUser(id, userId, { title, template, data }) {
    if (!ResumeDocument.isValidUuid(id)) {
      return null;
    }
    const query = `
      UPDATE resume_documents
      SET title = $3,
          template = $4,
          data = $5::jsonb,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = $1 AND user_id = $2
      RETURNING id, user_id, title, template, data, created_at, updated_at;
    `;
    const { rows } = await pool.query(query, [
      id,
      userId,
      title,
      template,
      JSON.stringify(data),
    ]);
    return rows[0] || null;
  }

  static async deleteByIdAndUser(id, userId) {
    if (!ResumeDocument.isValidUuid(id)) {
      return null;
    }
    const query = `
      DELETE FROM resume_documents
      WHERE id = $1 AND user_id = $2
      RETURNING id;
    `;
    const { rows } = await pool.query(query, [id, userId]);
    return rows[0] || null;
  }

  static async countMonthlyImproveEvents(userId) {
    const query = `
      SELECT COUNT(*)::int AS count
      FROM ai_usage_events
      WHERE user_id = $1
        AND feature = 'resume_improve'
        AND created_at >= date_trunc('month', CURRENT_TIMESTAMP);
    `;
    const { rows } = await pool.query(query, [userId]);
    return rows[0]?.count || 0;
  }

  static async countMonthlyImportEvents(userId, db = pool) {
    const query = `
      SELECT COUNT(*)::int AS count
      FROM ai_usage_events
      WHERE user_id = $1
        AND feature = 'resume_import'
        AND created_at >= date_trunc('month', CURRENT_TIMESTAMP);
    `;
    const { rows } = await db.query(query, [userId]);
    return rows[0]?.count || 0;
  }

  static async recordUsageEvent(
    {
      userId,
      feature = "resume_improve",
      provider = "google",
      model = "gemini-2.5-flash",
      inputTokens = 0,
      outputTokens = 0,
      estimatedCost = 0,
      status = "success",
      requestId = null,
    },
    db = pool
  ) {
    const query = `
      INSERT INTO ai_usage_events (
        user_id, feature, provider, model, input_tokens, output_tokens, estimated_cost, status, request_id
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING id;
    `;
    const { rows } = await db.query(query, [
      userId,
      feature,
      provider,
      model,
      inputTokens,
      outputTokens,
      estimatedCost,
      status,
      requestId,
    ]);
    return rows[0];
  }
}

module.exports = ResumeDocument;
