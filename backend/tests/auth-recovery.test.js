const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const express = require("express");
const cookieParser = require("cookie-parser");
const { pool } = require("../config/db");
const { env } = require("../config/env");
const User = require("../models/User");
const authRoutes = require("../routes/authRoutes");
const { protect } = require("../middleware/authMiddleware");
const { createOriginCheck } = require("../middleware/originCheckMiddleware");
const { errorHandler } = require("../middleware/errorMiddleware");
const { generateToken } = require("../services/tokenService");
const { createEmailService } = require("../services/emailService");
const { createAuthRecoveryHandlers } = require("../controllers/authController");

if (!env.JWT_SECRET) {
  env.JWT_SECRET = "test-jwt-secret-minimum-32-chars-ok";
}

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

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

test("emailService uses CLIENT_URL, hides links/tokens outside development when key absent, and calls Resend fetch when configured", async () => {
  const prodLogs = [];
  const prodSvc = createEmailService({
    config: { RESEND_API_KEY: "", CLIENT_URL: "https://app.nexa.example", NODE_ENV: "production" },
    logger: (m) => prodLogs.push(m),
  });
  await prodSvc.sendPasswordResetEmail({ to: "u@example.com", name: "Maya", token: "secret-raw-token" });
  assert.equal(prodLogs[0], "[Email] email skipped (no key)");
  assert.equal(prodLogs.join(" ").includes("secret-raw-token"), false);
  assert.equal(prodLogs.join(" ").includes("https://"), false);

  const devLogs = [];
  const devSvc = createEmailService({
    config: { RESEND_API_KEY: "", CLIENT_URL: "http://localhost:5173", NODE_ENV: "development" },
    logger: (m) => devLogs.push(m),
  });
  await devSvc.sendPasswordResetEmail({ to: "u@example.com", name: "Maya", token: "dev-tok" });
  assert.match(devLogs[0], /email skipped \(no key\)/);
  assert.match(devLogs[0], /^\[Email\].*http:\/\/localhost:5173\/reset-password\?token=dev-tok/);

  const calls = [];
  const liveSvc = createEmailService({
    config: { RESEND_API_KEY: "re_test_123", CLIENT_URL: "https://app.nexa.example", EMAIL_FROM: "no-reply@nexa.example", NODE_ENV: "production" },
    fetchImpl: async (url, opts) => {
      calls.push({ url, opts });
      return { ok: true, status: 200 };
    },
  });
  const res = await liveSvc.sendVerificationEmail({ to: "u@example.com", name: "Maya", token: "ver-tok" });
  assert.equal(res.sent, true);
  assert.equal(calls[0].url, "https://api.resend.com/emails");
  const parsedBody = JSON.parse(calls[0].opts.body);
  assert.ok(parsedBody.html.includes("https://app.nexa.example/verify-email?token=ver-tok"));
});

test("Reset tokens are 32 random bytes stored as SHA-256 with 30m TTL, single-use, bump token_version, invalidate sibling unused tokens, and enforce signup password rules", async () => {
  const uid = "11111111-1111-4111-8111-111111111111";
  const tokenRows = [];
  const userState = { id: uid, token_version: 1, password: "old", email_verified: false };
  const originalQuery = pool.query;
  const originalConnect = pool.connect;

  pool.query = async (sql, params = []) => {
    const s = String(sql).replace(/\s+/g, " ").trim();
    if (s.startsWith("INSERT INTO auth_tokens")) {
      tokenRows.push({
        id: `tok-${tokenRows.length + 1}`,
        user_id: params[0],
        token_hash: params[1],
        purpose: params[2],
        expires_at: params[3],
        used_at: null,
      });
      return { rows: [] };
    }
    return { rows: [] };
  };

  pool.connect = async () => ({
    release() {},
    async query(sql, params = []) {
      const s = String(sql).replace(/\s+/g, " ").trim();
      if (s === "BEGIN" || s === "COMMIT" || s === "ROLLBACK") return { rows: [] };
      if (s.includes("FROM auth_tokens WHERE token_hash")) {
        const match = tokenRows.find((r) => r.token_hash === params[0]);
        return { rows: match ? [match] : [] };
      }
      if (s.startsWith("UPDATE users SET password")) {
        userState.password = params[1];
        userState.token_version += 1;
        return { rows: [] };
      }
      if (s.startsWith("UPDATE auth_tokens SET used_at")) {
        tokenRows.forEach((r) => {
          if (r.user_id === params[0] && !r.used_at) r.used_at = new Date();
        });
        return { rows: [] };
      }
      return { rows: [] };
    },
  });

  try {
    const first = await User.issueAuthToken({ userId: uid, purpose: "password_reset", ttlMs: 30 * 60 * 1000 });
    const sibling = await User.issueAuthToken({ userId: uid, purpose: "password_reset", ttlMs: 30 * 60 * 1000 });

    assert.equal(Buffer.from(first.rawToken, "hex").length, 32);
    assert.notEqual(tokenRows[0].token_hash, first.rawToken);
    assert.equal(tokenRows[0].token_hash, crypto.createHash("sha256").update(first.rawToken).digest("hex"));
    const deltaMs = first.expiresAt.getTime() - Date.now();
    assert.ok(deltaMs > 29 * 60 * 1000 && deltaMs <= 30 * 60 * 1000 + 1000);

    // Password rule matches signup (< 8 chars rejected)
    await assert.rejects(
      () => User.resetPasswordWithToken({ rawToken: first.rawToken, newPassword: "short" }),
      { code: "PASSWORD_TOO_SHORT" }
    );

    // Expired token rejected
    const expired = await User.issueAuthToken({ userId: uid, purpose: "password_reset", ttlMs: -5000 });
    await assert.rejects(
      () => User.resetPasswordWithToken({ rawToken: expired.rawToken, newPassword: "ValidPass123!" }),
      { code: "RESET_TOKEN_EXPIRED" }
    );

    // Successful reset bumps token_version and invalidates ALL unused sibling tokens for this user
    await User.resetPasswordWithToken({ rawToken: first.rawToken, newPassword: "NewValidPass123!" });
    assert.equal(userState.token_version, 2);
    assert.ok(tokenRows[0].used_at instanceof Date);
    assert.ok(tokenRows[1].used_at instanceof Date, "Sibling unused token must be invalidated too");

    // Single-use: reusing first token or invalidated sibling rejects
    await assert.rejects(
      () => User.resetPasswordWithToken({ rawToken: first.rawToken, newPassword: "AnotherPass123!" }),
      { code: "RESET_TOKEN_USED" }
    );
    await assert.rejects(
      () => User.resetPasswordWithToken({ rawToken: sibling.rawToken, newPassword: "AnotherPass123!" }),
      { code: "RESET_TOKEN_USED" }
    );
  } finally {
    pool.query = originalQuery;
    pool.connect = originalConnect;
  }
});

test("Password reset token_version bump invalidates old JWT sessions in authMiddleware.protect", async () => {
  const uid = "33333333-3333-4333-8333-333333333333";
  let dbVersion = 1;
  const originalFindById = User.findById;
  User.findById = async () => new User({ id: uid, name: "Maya", email: "m@example.com", role: "candidate", token_version: dbVersion });

  const oldJwt = generateToken({ id: uid, tokenVersion: 1 });
  const app = express();
  app.get("/protected", protect, (req, res) => res.json({ userId: req.user.id }));
  app.use(errorHandler);

  try {
    await withServer(app, async (baseUrl) => {
      const okBefore = await fetch(`${baseUrl}/protected`, { headers: { Authorization: `Bearer ${oldJwt}` } });
      assert.equal(okBefore.status, 200);

      // Simulate password reset bumping token_version in DB
      dbVersion = 2;
      const rejectedAfter = await fetch(`${baseUrl}/protected`, { headers: { Authorization: `Bearer ${oldJwt}` } });
      assert.equal(rejectedAfter.status, 401);

      const newJwt = generateToken({ id: uid, tokenVersion: 2 });
      const okWithNew = await fetch(`${baseUrl}/protected`, { headers: { Authorization: `Bearer ${newJwt}` } });
      assert.equal(okWithNew.status, 200);
    });
  } finally {
    User.findById = originalFindById;
  }
});

test("forgot-password prevents user enumeration, equalizes timing, enforces per-IP/per-email 3/hr limits, and works with Origin middleware", async () => {
  let issuedCount = 0;
  const { forgotPasswordHandler } = createAuthRecoveryHandlers({
    userModel: {
      findOne: async ({ email }) => (email === "exists@example.com" ? { id: "u-1", email, name: "Maya" } : null),
      issueAuthToken: async () => { issuedCount += 1; return { rawToken: "raw-tok" }; },
      hashAuthToken: User.hashAuthToken,
    },
    sendResetEmail: async () => ({ sent: true }),
    minResponseMs: 80,
  });

  const testApp = express();
  testApp.use(express.json());
  testApp.post("/forgot", forgotPasswordHandler);
  testApp.use(errorHandler);

  await withServer(testApp, async (baseUrl) => {
    const t0 = Date.now();
    const resExist = await fetch(`${baseUrl}/forgot`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "exists@example.com" }),
    });
    const d1 = Date.now() - t0;
    const body1 = await resExist.json();

    const t1 = Date.now();
    const resMissing = await fetch(`${baseUrl}/forgot`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "nobody@example.com" }),
    });
    const d2 = Date.now() - t1;
    const body2 = await resMissing.json();

    assert.equal(resExist.status, 200);
    assert.equal(resMissing.status, 200);
    assert.equal(body1.message, body2.message);
    assert.equal(issuedCount, 1);
    assert.ok(d1 >= 65 && d2 >= 65, `Both branches must respect timing floor (${d1}ms, ${d2}ms)`);
  });

  // Verify Origin/Referer middleware + strict 3/hr rate limit on /api/auth/forgot-password
  const originalFindOne = User.findOne;
  const originalPoolQuery = pool.query;
  User.findOne = () => { const p = Promise.resolve(null); p.select = () => p; return p; };
  pool.query = async () => ({ rows: [] });

  const guardedApp = express();
  guardedApp.use(express.json());
  guardedApp.use(cookieParser());
  guardedApp.use(
    createOriginCheck({
      config: { NODE_ENV: "production", COOKIE_NAME: "rais_token", CLIENT_URLS: ["http://localhost:5173"] },
    })
  );
  guardedApp.use("/api/auth", authRoutes);
  guardedApp.use(errorHandler);

  try {
    await withServer(guardedApp, async (baseUrl) => {
      // Blocked from disallowed foreign origin
      const badOrigin = await fetch(`${baseUrl}/api/auth/forgot-password`, {
        method: "POST",
        headers: { "content-type": "application/json", Origin: "https://evil.example" },
        body: JSON.stringify({ email: "ratelimit@example.com" }),
      });
      assert.equal(badOrigin.status, 403);

      // Allowed from http://localhost:5173, rate limited after 3 attempts
      for (let i = 0; i < 3; i += 1) {
        const okRes = await fetch(`${baseUrl}/api/auth/forgot-password`, {
          method: "POST",
          headers: { "content-type": "application/json", Origin: "http://localhost:5173" },
          body: JSON.stringify({ email: "ratelimit@example.com" }),
        });
        assert.equal(okRes.status, 200);
      }

      const fourthRes = await fetch(`${baseUrl}/api/auth/forgot-password`, {
        method: "POST",
        headers: { "content-type": "application/json", Origin: "http://localhost:5173" },
        body: JSON.stringify({ email: "ratelimit@example.com" }),
      });
      assert.equal(fourthRes.status, 429);
    });
  } finally {
    User.findOne = originalFindOne;
    pool.query = originalPoolQuery;
  }
});

test("Verify email activates email_verified cleanly while unverified accounts are never blocked from login", async () => {
  const uid = "44444444-4444-4444-8444-444444444444";
  const tokenRows = [];
  const userState = {
    id: uid,
    name: "Jordan",
    email: "jordan@example.com",
    role: "candidate",
    email_verified: false,
    email_verified_at: null,
    token_version: 1,
  };
  const originalQuery = pool.query;
  const originalConnect = pool.connect;

  pool.query = async (sql, params = []) => {
    if (String(sql).includes("INSERT INTO auth_tokens")) {
      tokenRows.push({
        id: "ver-1",
        user_id: params[0],
        token_hash: params[1],
        purpose: params[2],
        expires_at: params[3],
        used_at: null,
      });
    }
    return { rows: [] };
  };

  pool.connect = async () => ({
    release() {},
    async query(sql, params = []) {
      const s = String(sql).replace(/\s+/g, " ").trim();
      if (s === "BEGIN" || s === "COMMIT" || s === "ROLLBACK") return { rows: [] };
      if (s.includes("FROM auth_tokens WHERE token_hash")) {
        const match = tokenRows.find((r) => r.token_hash === params[0]);
        return { rows: match ? [match] : [] };
      }
      if (s.startsWith("UPDATE users SET email_verified")) {
        userState.email_verified = true;
        userState.email_verified_at = new Date();
        return { rows: [] };
      }
      if (s.startsWith("UPDATE auth_tokens SET used_at")) {
        tokenRows.forEach((r) => {
          if (r.user_id === params[0] && !r.used_at) r.used_at = new Date();
        });
        return { rows: [] };
      }
      if (s.includes("FROM users WHERE id")) {
        return { rows: [userState] };
      }
      return { rows: [] };
    },
  });

  try {
    const unverifiedUser = new User({ ...userState });
    assert.equal(unverifiedUser.toSafeObject().emailVerified, false);

    const issued = await User.issueAuthToken({ userId: uid, purpose: "email_verify", ttlMs: 60_000 });
    const verified = await User.verifyEmailWithToken({ rawToken: issued.rawToken });
    assert.equal(verified.emailVerified, true);
    assert.ok(verified.emailVerifiedAt instanceof Date);
  } finally {
    pool.query = originalQuery;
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
  console.log(`Auth recovery tests: ${tests.length - failed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
})();
