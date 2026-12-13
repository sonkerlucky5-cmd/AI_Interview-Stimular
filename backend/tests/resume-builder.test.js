const assert = require("node:assert/strict");
const express = require("express");
const { errorHandler } = require("../middleware/errorMiddleware");
const { extractSkillsAndEntities } = require("../services/resumeService");
const {
  TIERS,
  getTierLimits,
  assertResumeBuilderQuota,
  assertResumeImproveQuota,
} = require("../services/quotaService");
const {
  MAX_RESUME_DATA_BYTES,
  validateAndSanitizeDocumentPayload,
  renderResumeToPlainText,
  validateImprovePayload,
  improveResumeText,
} = require("../services/resumeBuilderService");
const { createResumeBuilderHandlers } = require("../controllers/resumeBuilderController");

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

const buildTestApp = (handlers, getUser = () => ({ id: "user-A", tier: TIERS.FREE })) => {
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  app.use((req, _res, next) => {
    req.user = getUser(req);
    req.id = "rb-test-req";
    next();
  });
  app.get("/api/resume-builder", handlers.listDocumentsHandler);
  app.post("/api/resume-builder", handlers.createDocumentHandler);
  app.get("/api/resume-builder/:id", handlers.getDocumentHandler);
  app.patch("/api/resume-builder/:id", handlers.updateDocumentHandler);
  app.delete("/api/resume-builder/:id", handlers.deleteDocumentHandler);
  app.post("/api/resume-builder/:id/improve", handlers.improveDocumentHandler);
  app.post("/api/resume-builder/:id/save-as-resume", handlers.saveAsResumeHandler);
  app.use(errorHandler);
  return app;
};

const withServer = async (app, fn) => {
  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    listener.once("error", reject);
  });
  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    return await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
};

test("Validation rejects unexpected fields, invalid template, unsafe links, and >50KB payloads", () => {
  assert.throws(
    () => validateAndSanitizeDocumentPayload({ title: "My Resume", adminOverride: true }),
    (err) => err.statusCode === 400 && err.code === "UNEXPECTED_FIELDS"
  );

  assert.throws(
    () => validateAndSanitizeDocumentPayload({ title: "My Resume", template: "two-column-fancy" }),
    (err) => err.statusCode === 400 && err.code === "INVALID_TEMPLATE"
  );

  assert.throws(
    () =>
      validateAndSanitizeDocumentPayload({
        title: "My Resume",
        data: { personal: { links: ["javascript:alert(1)"] } },
      }),
    (err) => err.statusCode === 400 && err.code === "UNSAFE_LINK"
  );

  const oversizedSummary = "a".repeat(MAX_RESUME_DATA_BYTES + 100);
  assert.throws(
    () =>
      validateAndSanitizeDocumentPayload({
        title: "Big Resume",
        data: { summary: oversizedSummary },
      }),
    (err) => err.statusCode === 413 && err.code === "PAYLOAD_TOO_LARGE"
  );
});

test("Validation sanitizes script tags/control chars while preserving technical terms", () => {
  const sanitized = validateAndSanitizeDocumentPayload({
    title: "  Backend <script>alert(1)</script>Resume  ",
    template: "modern",
    data: {
      personal: { name: "Jane\u0000 Doe", email: "jane@example.com", links: ["https://github.com/jane"] },
      summary: "Built C++ and Node.js services",
      experience: [
        {
          company: "Acme Corp",
          role: "Backend Engineer",
          start: "2022",
          end: "Present",
          bullets: ["<b>Designed</b> PostgreSQL indexes for C++ & Node.js"],
        },
      ],
      skills: ["C++", "Node.js", "PostgreSQL"],
    },
  });

  assert.equal(sanitized.title, "Backend Resume");
  assert.equal(sanitized.template, "modern");
  assert.equal(sanitized.data.personal.name, "Jane Doe");
  assert.equal(sanitized.data.experience[0].bullets[0], "Designed PostgreSQL indexes for C++ & Node.js");
  assert.deepEqual(sanitized.data.skills, ["C++", "Node.js", "PostgreSQL"]);
});

test("Improve payload validation enforces allowed kind and non-empty text", () => {
  assert.throws(
    () => validateImprovePayload({ kind: "header", text: "Hello" }),
    (err) => err.statusCode === 400 && err.code === "INVALID_IMPROVE_KIND"
  );
  assert.throws(
    () => validateImprovePayload({ kind: "bullet", text: "   " }),
    (err) => err.statusCode === 400 && err.code === "MISSING_TEXT"
  );
  assert.throws(
    () => validateImprovePayload({ kind: "bullet", text: "Built API", extra: 1 }),
    (err) => err.statusCode === 400 && err.code === "UNEXPECTED_FIELDS"
  );
});

test("Ownership enforcement isolates documents across users", async () => {
  const docId = "11111111-1111-4111-8111-111111111111";
  const store = new Map([
    [
      docId,
      {
        id: docId,
        user_id: "user-A",
        title: "User A Resume",
        template: "classic",
        data: { personal: { name: "User A", links: [] }, summary: "Backend engineer", experience: [], projects: [], education: [], skills: ["Node.js"], certifications: [] },
      },
    ],
  ]);

  const fakeDocModel = {
    findByUser: async (userId) => Array.from(store.values()).filter((d) => d.user_id === userId),
    findByIdAndUser: async (id, userId) => {
      const doc = store.get(id);
      return doc && doc.user_id === userId ? doc : null;
    },
    countByUser: async (userId) => Array.from(store.values()).filter((d) => d.user_id === userId).length,
    updateByIdAndUser: async () => null,
    deleteByIdAndUser: async (id, userId) => {
      const doc = store.get(id);
      return doc && doc.user_id === userId ? { id } : null;
    },
    countMonthlyImproveEvents: async () => 0,
    recordUsageEvent: async () => ({ id: "evt-1" }),
  };

  let activeUser = { id: "user-B", tier: TIERS.FREE };
  const handlers = createResumeBuilderHandlers({ docModel: fakeDocModel });
  const app = buildTestApp(handlers, () => activeUser);

  await withServer(app, async (baseUrl) => {
    const getOther = await fetch(`${baseUrl}/api/resume-builder/${docId}`);
    assert.equal(getOther.status, 404);

    const patchOther = await fetch(`${baseUrl}/api/resume-builder/${docId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Hijacked" }),
    });
    assert.equal(patchOther.status, 404);

    const deleteOther = await fetch(`${baseUrl}/api/resume-builder/${docId}`, { method: "DELETE" });
    assert.equal(deleteOther.status, 404);

    const improveOther = await fetch(`${baseUrl}/api/resume-builder/${docId}/improve`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "bullet", text: "Built APIs" }),
    });
    assert.equal(improveOther.status, 404);

    const saveOther = await fetch(`${baseUrl}/api/resume-builder/${docId}/save-as-resume`, { method: "POST" });
    assert.equal(saveOther.status, 404);

    activeUser = { id: "user-A", tier: TIERS.FREE };
    const getOwn = await fetch(`${baseUrl}/api/resume-builder/${docId}`);
    assert.equal(getOwn.status, 200);
  });
});

test("Quota enforcement limits Free tier to 2 resumes and 10 improve calls/month while Pro is higher", async () => {
  const free = getTierLimits(TIERS.FREE);
  const pro = getTierLimits(TIERS.PRO);
  assert.equal(free.maxResumeBuilderDocs, 2);
  assert.equal(free.maxMonthlyResumeImproves, 10);
  assert.ok(pro.maxResumeBuilderDocs > free.maxResumeBuilderDocs);
  assert.ok(pro.maxMonthlyResumeImproves > free.maxMonthlyResumeImproves);

  assert.equal(assertResumeBuilderQuota(TIERS.FREE, 1), true);
  assert.throws(() => assertResumeBuilderQuota(TIERS.FREE, 2), { statusCode: 403, code: "QUOTA_EXCEEDED" });

  assert.equal(assertResumeImproveQuota(TIERS.FREE, 9), true);
  assert.throws(() => assertResumeImproveQuota(TIERS.FREE, 10), { statusCode: 403, code: "QUOTA_EXCEEDED" });

  const docId = "22222222-2222-4222-8222-222222222222";
  const fakeDocModel = {
    findByUser: async () => [],
    findByIdAndUser: async (id, userId) => ({ id, user_id: userId, title: "Test", template: "classic", data: {} }),
    countByUser: async () => 2,
    countMonthlyImproveEvents: async () => 10,
    recordUsageEvent: async () => ({ id: "evt-1" }),
  };

  const handlers = createResumeBuilderHandlers({ docModel: fakeDocModel });
  const app = buildTestApp(handlers, () => ({ id: "user-free", tier: TIERS.FREE }));

  await withServer(app, async (baseUrl) => {
    const createRes = await fetch(`${baseUrl}/api/resume-builder`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Third Resume" }),
    });
    assert.equal(createRes.status, 403);

    const improveRes = await fetch(`${baseUrl}/api/resume-builder/${docId}/improve`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "bullet", text: "worked on database queries" }),
    });
    assert.equal(improveRes.status, 403);
  });
});

test("Fallback improve works without Gemini without inventing facts, and logs ai_usage_events", async () => {
  const result = await improveResumeText({
    kind: "bullet",
    text: "worked on building REST APIs with Node.js and PostgreSQL",
    targetRole: "Backend Engineer",
    geminiClient: null,
  });

  assert.equal(result.source, "deterministic_fallback");
  assert.equal(result.provider, "fallback");
  assert.equal(result.improvedText, "Engineered REST APIs with Node.js and PostgreSQL");
  assert.equal(/\d+%/.test(result.improvedText), false, "Fallback must never invent percentages");

  const summaryRes = await improveResumeText({
    kind: "summary",
    text: "I am a software engineer who worked on React and Node.js",
    targetRole: "",
    geminiClient: null,
  });
  assert.equal(summaryRes.source, "deterministic_fallback");
  assert.match(summaryRes.improvedText, /^Software engineer/i);

  const docId = "33333333-3333-4333-8333-333333333333";
  let recordedEvent = null;
  const handlers = createResumeBuilderHandlers({
    docModel: {
      findByIdAndUser: async (id, userId) => ({ id, user_id: userId, title: "Draft", template: "classic", data: {} }),
      countMonthlyImproveEvents: async () => 0,
      recordUsageEvent: async (evt) => {
        recordedEvent = evt;
        return { id: "evt-2" };
      },
    },
    improveFn: (args) => improveResumeText({ ...args, geminiClient: null }),
  });

  const app = buildTestApp(handlers, () => ({ id: "user-A", tier: TIERS.FREE }));
  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/resume-builder/${docId}/improve`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "bullet", text: "fixed SQL slow queries" }),
    });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.data.improvedText, "Resolved SQL slow queries");
    assert.equal(body.data.source, "deterministic_fallback");
    assert.equal(recordedEvent.feature, "resume_improve");
    assert.equal(recordedEvent.provider, "fallback");
    assert.equal(recordedEvent.userId, "user-A");
  });
});

test("save-as-resume renders plain text, extracts skills, and inserts into resumes table", async () => {
  const docId = "44444444-4444-4444-8444-444444444444";
  const sampleDoc = {
    id: docId,
    user_id: "user-A",
    title: "Backend Engineer CV",
    template: "classic",
    data: {
      personal: {
        name: "Alex Doe",
        email: "alex@example.com",
        phone: "555-123-4567",
        location: "Remote",
        links: ["https://github.com/alex"],
      },
      summary: "Backend developer building scalable services.",
      experience: [
        {
          company: "TechCo",
          role: "Software Engineer",
          start: "2023",
          end: "Present",
          bullets: ["Engineered REST APIs with Node.js and PostgreSQL"],
        },
      ],
      projects: [],
      education: [{ school: "State University", degree: "B.S.", field: "CS", start: "2019", end: "2023", details: "" }],
      skills: ["Node.js", "PostgreSQL", "Docker"],
      certifications: ["AWS Certified Developer"],
    },
  };

  const rendered = renderResumeToPlainText(sampleDoc);
  assert.match(rendered, /Alex Doe/);
  assert.match(rendered, /SKILLS\nNode\.js, PostgreSQL, Docker/);

  let insertedResume = null;
  const handlers = createResumeBuilderHandlers({
    docModel: {
      findByIdAndUser: async (id, userId) => (id === docId && userId === "user-A" ? sampleDoc : null),
    },
    resumeModel: {
      create: async (record) => {
        insertedResume = record;
        return { id: "resume-uuid-1", ...record };
      },
    },
    extractSkills: extractSkillsAndEntities,
  });

  const app = buildTestApp(handlers, () => ({ id: "user-A", tier: TIERS.FREE }));
  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/resume-builder/${docId}/save-as-resume`, { method: "POST" });
    const body = await res.json();
    assert.equal(res.status, 201);
    assert.equal(insertedResume.fileName, "Backend Engineer CV.txt");
    assert.equal(insertedResume.storageKey, `builder:${docId}`);
    assert.equal(insertedResume.mimeType, "text/plain");
    assert.ok(insertedResume.extractedData.skills.includes("Node.js"));
    assert.ok(insertedResume.extractedData.skills.includes("PostgreSQL"));
    assert.ok(insertedResume.extractedData.skills.includes("Docker"));
    assert.equal(insertedResume.extractedData.contactCues.hasEmail, true);
    assert.equal(body.data.id, "resume-uuid-1");
  });
});

(async () => {
  let passed = 0;
  let failed = 0;
  for (const { name, fn } of tests) {
    try {
      await fn();
      passed += 1;
      console.log(`[PASS] ${name}`);
    } catch (error) {
      failed += 1;
      console.error(`[FAIL] ${name}:`, error);
    }
  }
  console.log(`\nResume Builder tests: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
})();
