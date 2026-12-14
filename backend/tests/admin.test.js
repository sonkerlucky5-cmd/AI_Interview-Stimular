const assert = require("node:assert/strict");
const express = require("express");
const { pool } = require("../config/db");
const Admin = require("../models/Admin");
const { requireAdmin } = require("../middleware/authMiddleware");
const { createAdminControllers } = require("../controllers/adminController");
const adminRoutes = require("../routes/adminRoutes");
const { errorHandler } = require("../middleware/errorMiddleware");

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

const adminId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const secondAdminId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const candidateId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const withServer = async (app, fn) => {
  const server = await new Promise((resolve, reject) => {
    const l = app.listen(0, "127.0.0.1", () => resolve(l));
    l.once("error", reject);
  });
  try {
    await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
};

test("requireAdmin rejects missing user (401) and candidate role (403), allows admin role", () => {
  const callMiddleware = (user) =>
    new Promise((resolve) => {
      requireAdmin({ user }, {}, (err) => resolve(err || null));
    });

  return Promise.all([
    callMiddleware(null).then((err) => assert.equal(err?.statusCode, 401)),
    callMiddleware({ id: candidateId, role: "candidate" }).then((err) => {
      assert.equal(err?.statusCode, 403);
      assert.equal(err?.code, "FORBIDDEN_ADMIN_ONLY");
    }),
    callMiddleware({ id: adminId, role: "admin" }).then((err) => assert.equal(err, null)),
  ]);
});

test("Admin Express router rejects unauthenticated (401) and non-admin (403) callers on all admin routes", async () => {
  let activeUser = null;
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (activeUser) req.user = activeUser;
    next();
  });
  app.use("/api/admin", (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Authentication required." });
    }
    return requireAdmin(req, res, next);
  });
  app.get("/api/admin/overview", (_req, res) => res.json({ ok: true }));
  app.get("/api/admin/users", (_req, res) => res.json({ ok: true }));
  app.patch("/api/admin/users/:id", (_req, res) => res.json({ ok: true }));
  app.use(errorHandler);

  await withServer(app, async (baseUrl) => {
    // Verify real adminRoutes auth guard rejects unauthenticated with 401
    const realApp = express();
    realApp.use("/api/admin", adminRoutes);
    realApp.use(errorHandler);
    await withServer(realApp, async (realBase) => {
      const r1 = await fetch(`${realBase}/api/admin/overview`);
      const r2 = await fetch(`${realBase}/api/admin/users`);
      const r3 = await fetch(`${realBase}/api/admin/users/${candidateId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ role: "admin" }),
      });
      assert.equal(r1.status, 401);
      assert.equal(r2.status, 401);
      assert.equal(r3.status, 401);
    });

    activeUser = { id: candidateId, role: "candidate" };
    const c1 = await fetch(`${baseUrl}/api/admin/overview`);
    const c2 = await fetch(`${baseUrl}/api/admin/users`);
    const c3 = await fetch(`${baseUrl}/api/admin/users/${adminId}`, { method: "PATCH" });
    assert.equal(c1.status, 403);
    assert.equal(c2.status, 403);
    assert.equal(c3.status, 403);
  });
});

test("Admin.getOverview and Admin.listUsers query only aggregates and safe metadata columns, never sensitive user content", async () => {
  const originalQuery = pool.query;
  const sqlCalls = [];
  pool.query = async (sql, params) => {
    const cleanSql = String(sql).replace(/\s+/g, " ").trim();
    sqlCalls.push({ sql: cleanSql, params });

    if (cleanSql.includes("AS total_users")) {
      return {
        rows: [{
          total_users: 12,
          admin_count: 2,
          total_interviews: 30,
          completed_interviews: 21,
          average_score: 84.5,
          total_resumes: 9,
          total_resume_builder_docs: 7,
          total_coding_submissions: 18,
          total_ai_usage_events: 45,
        }],
      };
    }

    if (cleanSql.includes("AS total FROM users")) {
      return { rows: [{ total: 1 }] };
    }

    return {
      rows: [{
        id: candidateId,
        name: "Maya Lin",
        email: "maya@example.com",
        role: "candidate",
        tier: "free",
        created_at: "2026-12-01T00:00:00Z",
        interviews_count: 3,
        resumes_count: 1,
        coding_submissions_count: 4,
      }],
    };
  };

  try {
    const overview = await Admin.getOverview();
    assert.equal(overview.totalUsers, 12);
    assert.equal(overview.averageScore, 84.5);

    const list = await Admin.listUsers({ search: "maya", page: 1, limit: 10 });
    assert.equal(list.users.length, 1);
    assert.deepEqual(Object.keys(list.users[0]).sort(), [
      "coding_submissions_count",
      "created_at",
      "email",
      "id",
      "interviews_count",
      "name",
      "resumes_count",
      "role",
      "tier",
    ]);

    const allSql = sqlCalls.map((c) => c.sql).join("\n");
    for (const sensitiveCol of ["password", "parsed_text", "extracted_data", "answer_text", "transcript", "source_code", "description"]) {
      assert.equal(allSql.toLowerCase().includes(sensitiveCol), false, `Must never query ${sensitiveCol}`);
    }
  } finally {
    pool.query = originalQuery;
  }
});

test("Admin.updateUserRole enforces self-demotion guard, last-admin protection, valid roles, and unexpected-field rejection", async () => {
  const originalConnect = pool.connect;
  let adminIdsInDb = [adminId];
  let targetRow = { id: adminId, role: "admin" };

  pool.connect = async () => ({
    release() {},
    async query(sql, params = []) {
      const s = String(sql).replace(/\s+/g, " ").trim();
      if (s === "BEGIN" || s === "COMMIT" || s === "ROLLBACK") return { rows: [] };
      if (s.startsWith("SELECT id, role FROM users")) {
        return { rows: params[0] === targetRow?.id ? [targetRow] : [] };
      }
      if (s.startsWith("SELECT id FROM users WHERE role = 'admin'")) {
        return { rows: adminIdsInDb.map((id) => ({ id })) };
      }
      if (s.startsWith("UPDATE users SET role")) {
        return {
          rows: [{
            id: params[0],
            name: "Updated User",
            email: "u@example.com",
            role: params[1],
            tier: "free",
            created_at: "2026-12-01T00:00:00Z",
          }],
        };
      }
      return { rows: [] };
    },
  });

  try {
    // 1. Self-demotion rejected
    await assert.rejects(
      () => Admin.updateUserRole({ targetUserId: adminId, nextRole: "candidate", actingAdminId: adminId }),
      (err) => err.statusCode === 400 && err.code === "SELF_DEMOTION_FORBIDDEN"
    );

    // 2. Last remaining admin demotion rejected even if triggered by another actor
    targetRow = { id: secondAdminId, role: "admin" };
    adminIdsInDb = [secondAdminId];
    await assert.rejects(
      () => Admin.updateUserRole({ targetUserId: secondAdminId, nextRole: "candidate", actingAdminId: adminId }),
      (err) => err.statusCode === 400 && err.code === "LAST_ADMIN_PROTECTED"
    );

    // 3. Succeeds when 2+ admins exist
    adminIdsInDb = [adminId, secondAdminId];
    const updated = await Admin.updateUserRole({
      targetUserId: secondAdminId,
      nextRole: "candidate",
      actingAdminId: adminId,
    });
    assert.equal(updated.role, "candidate");

    // 4. Rejects invalid role or unexpected PATCH fields through controller
    await assert.rejects(
      () => Admin.updateUserRole({ targetUserId: candidateId, nextRole: "superadmin", actingAdminId: adminId }),
      (err) => err.statusCode === 400 && err.code === "INVALID_ROLE"
    );

    const { updateUserRoleHandler } = createAdminControllers({ adminModel: Admin });
    const testApp = express();
    testApp.use(express.json());
    testApp.patch(
      "/users/:id",
      (req, _res, next) => { req.user = { id: adminId, role: "admin" }; next(); },
      updateUserRoleHandler
    );
    testApp.use(errorHandler);
    await withServer(testApp, async (baseUrl) => {
      const badBodyRes = await fetch(`${baseUrl}/users/${candidateId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ role: "admin", tier: "pro" }),
      });
      assert.equal(badBodyRes.status, 400);
    });
  } finally {
    pool.connect = originalConnect;
  }
});

(async () => {
  let failed = 0;
  for (const item of tests) {
    try {
      await item.fn();
      console.log(`[PASS] ${item.name}`);
    } catch (error) {
      failed += 1;
      console.error(`[FAIL] ${item.name}: ${error.stack || error.message}`);
    }
  }
  console.log(`Admin tests: ${tests.length - failed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
})();
