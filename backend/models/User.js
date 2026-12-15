const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const { pool, withTransaction } = require("../config/db");
const ApiError = require("../utils/ApiError");

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USER_COLUMNS =
  "id, name, email, password, role, tier, target_role, experience_years, bio, email_verified, email_verified_at, token_version, created_at, updated_at";

class User {
  constructor(row) {
    this.id = row.id;
    this._id = row.id;
    this.name = row.name;
    this.email = row.email;
    this.password = row.password;
    this.role = row.role || "candidate";
    this.tier = row.tier || "free";
    this.targetRole = row.target_role || row.targetRole || "";
    this.experienceYears = row.experience_years ?? row.experienceYears ?? null;
    this.bio = row.bio || "";
    this.emailVerified = Boolean(row.email_verified ?? row.emailVerified ?? false);
    this.emailVerifiedAt = row.email_verified_at || row.emailVerifiedAt || null;
    this.tokenVersion = Number(row.token_version ?? row.tokenVersion ?? 1);
    this.createdAt = row.created_at || row.createdAt;
    this.updatedAt = row.updated_at || row.updatedAt;
  }

  async comparePassword(candidatePassword) {
    if (!this.password || !candidatePassword) {
      return false;
    }
    return bcrypt.compare(candidatePassword, this.password);
  }

  toSafeObject() {
    return {
      id: this.id,
      name: this.name,
      email: this.email,
      role: this.role,
      tier: this.tier || "free",
      targetRole: this.targetRole || "",
      experienceYears: this.experienceYears,
      bio: this.bio || "",
      emailVerified: this.emailVerified,
      emailVerifiedAt: this.emailVerifiedAt,
      createdAt: this.createdAt,
    };
  }

  static findOne(criteria = {}) {
    const promise = (async () => {
      const clauses = [];
      const values = [];

      if (criteria.email) {
        values.push(criteria.email.toLowerCase().trim());
        clauses.push(`LOWER(email) = LOWER($${values.length})`);
      }

      if (criteria.id) {
        values.push(criteria.id);
        clauses.push(`id = $${values.length}`);
      }

      const whereClause = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
      const queryText = `
        SELECT ${USER_COLUMNS}
        FROM users
        ${whereClause}
        LIMIT 1
      `;

      const { rows } = await pool.query(queryText, values);
      if (rows.length === 0) {
        return null;
      }

      return new User(rows[0]);
    })();

    promise.select = function () {
      return promise;
    };

    return promise;
  }

  static async findById(id) {
    if (!id) {
      return null;
    }

    const queryText = `
      SELECT ${USER_COLUMNS}
      FROM users
      WHERE id = $1
      LIMIT 1
    `;

    const { rows } = await pool.query(queryText, [id]);
    if (rows.length === 0) {
      return null;
    }

    return new User(rows[0]);
  }

  static async create({ name, email, password, role = "candidate", tier = "free", targetRole = "" }) {
    if (!name || name.trim().length < 2) {
      throw new ApiError(400, "Name must be at least 2 characters long.");
    }

    if (name.trim().length > 60) {
      throw new ApiError(400, "Name must be at most 60 characters long.");
    }

    const normalizedEmail = (email || "").toLowerCase().trim();
    if (!normalizedEmail || !emailPattern.test(normalizedEmail)) {
      throw new ApiError(400, "Please provide a valid email address.");
    }

    if (!password || password.length < 8) {
      throw new ApiError(400, "Password must be at least 8 characters long.");
    }

    const validRoles = ["candidate", "admin"];
    const userRole = validRoles.includes(role) ? role : "candidate";
    const validTiers = ["free", "pro", "team"];
    const userTier = validTiers.includes(tier) ? tier : "free";
    const trimmedTargetRole = (targetRole || "").trim().slice(0, 100);

    const salt = await bcrypt.genSalt(12);
    const hashedPassword = await bcrypt.hash(password, salt);
    const id = crypto.randomUUID();

    const insertText = `
      INSERT INTO users (id, name, email, password, role, tier, target_role, created_at, updated_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW())
      RETURNING ${USER_COLUMNS}
    `;

    const { rows } = await pool.query(insertText, [
      id,
      name.trim(),
      normalizedEmail,
      hashedPassword,
      userRole,
      userTier,
      trimmedTargetRole || null,
    ]);

    return new User(rows[0]);
  }

  static async updateById(id, { name, targetRole, experienceYears, bio }) {
    const user = await User.findById(id);
    if (!user) {
      throw new ApiError(404, "User not found.");
    }

    const nextName = name !== undefined ? String(name).trim() : user.name;
    if (!nextName || nextName.length < 2) {
      throw new ApiError(400, "Name must be at least 2 characters long.");
    }
    if (nextName.length > 60) {
      throw new ApiError(400, "Name must be at most 60 characters long.");
    }

    const nextTargetRole =
      targetRole !== undefined ? String(targetRole).trim().slice(0, 100) : user.targetRole;

    let nextExperience = user.experienceYears;
    if (experienceYears !== undefined && experienceYears !== null && experienceYears !== "") {
      const parsed = Number(experienceYears);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 50) {
        throw new ApiError(400, "Experience years must be between 0 and 50.");
      }
      nextExperience = Math.round(parsed);
    } else if (experienceYears === null || experienceYears === "") {
      nextExperience = null;
    }

    const nextBio =
      bio !== undefined ? String(bio).trim().slice(0, 1000) : user.bio;

    const { rows } = await pool.query(
      `
        UPDATE users
        SET name = $2,
            target_role = $3,
            experience_years = $4,
            bio = $5,
            updated_at = NOW()
        WHERE id = $1
        RETURNING ${USER_COLUMNS}
      `,
      [id, nextName, nextTargetRole || null, nextExperience, nextBio || null]
    );

    return new User(rows[0]);
  }

  static async deleteAccountAndData(userId, { confirmationText, currentPassword } = {}) {
    if (confirmationText !== "DELETE") {
      throw new ApiError(
        400,
        'Please type "DELETE" exactly to confirm account deletion.',
        "DELETE_CONFIRMATION_REQUIRED"
      );
    }

    if (typeof currentPassword !== "string" || currentPassword.length === 0) {
      throw new ApiError(
        400,
        "Current password is required to delete your account.",
        "CURRENT_PASSWORD_REQUIRED"
      );
    }

    const user = await User.findOne({ id: userId }).select("+password");
    if (!user) {
      throw new ApiError(404, "User not found.");
    }

    const matches = await user.comparePassword(currentPassword);
    if (!matches) {
      throw new ApiError(401, "Current password is incorrect.", "INVALID_CURRENT_PASSWORD");
    }

    return withTransaction(async (client) => {
      const { rows: resumeRows } = await client.query(
        "SELECT storage_key FROM resumes WHERE user_id = $1 AND storage_key IS NOT NULL",
        [userId]
      );

      await client.query("DELETE FROM ai_usage_events WHERE user_id = $1", [userId]);
      await client.query(
        "DELETE FROM coding_test_results WHERE submission_id IN (SELECT id FROM coding_submissions WHERE user_id = $1)",
        [userId]
      );
      await client.query("DELETE FROM coding_submissions WHERE user_id = $1", [userId]);
      await client.query(
        "DELETE FROM learning_plan_items WHERE plan_id IN (SELECT id FROM learning_plans WHERE user_id = $1)",
        [userId]
      );
      await client.query("DELETE FROM learning_plans WHERE user_id = $1", [userId]);
      await client.query("DELETE FROM interview_reports WHERE user_id = $1", [userId]);
      await client.query(
        `DELETE FROM answer_evaluations
         WHERE answer_id IN (
           SELECT ia.id FROM interview_answers ia
           INNER JOIN interview_questions iq ON iq.id = ia.question_id
           INNER JOIN interviews i ON i.id = iq.interview_id
           WHERE i.user_id = $1
         )`,
        [userId]
      );
      await client.query(
        `DELETE FROM interview_answers
         WHERE question_id IN (
           SELECT iq.id FROM interview_questions iq
           INNER JOIN interviews i ON i.id = iq.interview_id
           WHERE i.user_id = $1
         )`,
        [userId]
      );
      await client.query(
        "DELETE FROM interview_questions WHERE interview_id IN (SELECT id FROM interviews WHERE user_id = $1)",
        [userId]
      );
      await client.query("DELETE FROM interviews WHERE user_id = $1", [userId]);
      await client.query("DELETE FROM resume_matches WHERE user_id = $1", [userId]);
      await client.query("DELETE FROM resume_documents WHERE user_id = $1", [userId]);
      await client.query("DELETE FROM resumes WHERE user_id = $1", [userId]);
      await client.query("DELETE FROM job_descriptions WHERE user_id = $1", [userId]);
      await client.query("DELETE FROM auth_tokens WHERE user_id = $1", [userId]);
      await client.query("DELETE FROM users WHERE id = $1", [userId]);

      return {
        deletedUserId: userId,
        storageKeys: resumeRows.map((row) => row.storage_key).filter(Boolean),
      };
    });
  }

  static hashAuthToken(rawToken) {
    return crypto.createHash("sha256").update(String(rawToken || "")).digest("hex");
  }

  static async issueAuthToken({ userId, purpose, ttlMs = 30 * 60 * 1000 }) {
    if (!userId || !["password_reset", "email_verify"].includes(purpose)) {
      throw new ApiError(400, "Invalid token purpose or user.");
    }

    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = User.hashAuthToken(rawToken);
    const expiresAt = new Date(Date.now() + ttlMs);

    await pool.query(
      `INSERT INTO auth_tokens (user_id, token_hash, purpose, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [userId, tokenHash, purpose, expiresAt]
    );

    return { rawToken, expiresAt };
  }

  static async resetPasswordWithToken({ rawToken, newPassword }) {
    if (typeof rawToken !== "string" || !rawToken.trim()) {
      throw new ApiError(400, "Reset token is required.", "RESET_TOKEN_REQUIRED");
    }

    if (typeof newPassword !== "string" || newPassword.trim().length === 0) {
      throw new ApiError(400, "New password is required.", "PASSWORD_REQUIRED");
    }

    if (newPassword.length < 8) {
      throw new ApiError(400, "Password must be at least 8 characters long.", "PASSWORD_TOO_SHORT");
    }

    const tokenHash = User.hashAuthToken(rawToken.trim());
    const salt = await bcrypt.genSalt(12);
    const hashedPassword = await bcrypt.hash(newPassword, salt);

    return withTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT id, user_id, purpose, expires_at, used_at
         FROM auth_tokens
         WHERE token_hash = $1
         FOR UPDATE`,
        [tokenHash]
      );

      const record = rows[0];
      if (!record || record.purpose !== "password_reset") {
        throw new ApiError(400, "Invalid or expired password reset link.", "INVALID_RESET_TOKEN");
      }

      if (record.used_at) {
        throw new ApiError(400, "This password reset link has already been used.", "RESET_TOKEN_USED");
      }

      if (new Date(record.expires_at).getTime() <= Date.now()) {
        throw new ApiError(400, "This password reset link has expired. Please request a new one.", "RESET_TOKEN_EXPIRED");
      }

      await client.query(
        `UPDATE users
         SET password = $2, token_version = token_version + 1, updated_at = NOW()
         WHERE id = $1`,
        [record.user_id, hashedPassword]
      );

      // Single-use token plus invalidation of all other unused tokens for this user
      await client.query(
        `UPDATE auth_tokens
         SET used_at = COALESCE(used_at, NOW())
         WHERE user_id = $1 AND used_at IS NULL`,
        [record.user_id]
      );

      return { userId: record.user_id };
    });
  }

  static async verifyEmailWithToken({ rawToken }) {
    if (typeof rawToken !== "string" || !rawToken.trim()) {
      throw new ApiError(400, "Verification token is required.", "VERIFY_TOKEN_REQUIRED");
    }

    const tokenHash = User.hashAuthToken(rawToken.trim());

    return withTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT id, user_id, purpose, expires_at, used_at
         FROM auth_tokens
         WHERE token_hash = $1
         FOR UPDATE`,
        [tokenHash]
      );

      const record = rows[0];
      if (!record || record.purpose !== "email_verify") {
        throw new ApiError(400, "Invalid or expired verification link.", "INVALID_VERIFY_TOKEN");
      }

      if (record.used_at) {
        throw new ApiError(400, "This verification link has already been used.", "VERIFY_TOKEN_USED");
      }

      if (new Date(record.expires_at).getTime() <= Date.now()) {
        throw new ApiError(400, "This verification link has expired. Request a new one from your profile.", "VERIFY_TOKEN_EXPIRED");
      }

      await client.query(
        `UPDATE users
         SET email_verified = true,
             email_verified_at = COALESCE(email_verified_at, NOW()),
             updated_at = NOW()
         WHERE id = $1`,
        [record.user_id]
      );

      await client.query(
        `UPDATE auth_tokens
         SET used_at = COALESCE(used_at, NOW())
         WHERE user_id = $1 AND purpose = 'email_verify' AND used_at IS NULL`,
        [record.user_id]
      );

      const userResult = await client.query(
        `SELECT ${USER_COLUMNS} FROM users WHERE id = $1`,
        [record.user_id]
      );

      return userResult.rows[0] ? new User(userResult.rows[0]) : null;
    });
  }
}

module.exports = User;
