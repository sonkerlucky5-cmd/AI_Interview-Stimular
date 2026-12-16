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
  DEFAULT_TEMPLATE,
  STANDARD_SECTIONS,
  ALLOWED_DESIGN_PRESETS,
  ALLOWED_FONT_PAIRS,
  validateAndSanitizeDocumentPayload,
  renderResumeToPlainText,
  validateImprovePayload,
  improveResumeText,
  parseResumeTextDeterministically,
  importResumeFromParsedText,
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
  app.post("/api/resume-builder/import-from-resume/:resumeId", handlers.importFromUploadedResumeHandler);
  app.get("/api/resume-builder/:id", handlers.getDocumentHandler);
  app.patch("/api/resume-builder/:id", handlers.updateDocumentHandler);
  app.delete("/api/resume-builder/:id", handlers.deleteDocumentHandler);
  app.post("/api/resume-builder/:id/improve", handlers.improveDocumentHandler);
  app.post("/api/resume-builder/:id/save-as-resume", handlers.saveAsResumeHandler);
  app.post("/api/resume-builder/:id/keyword-check", handlers.keywordCheckHandler);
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

test("Templates support professional (new default) and fresher alongside existing templates, and reject unknown", () => {
  assert.equal(DEFAULT_TEMPLATE, "professional");

  const defaulted = validateAndSanitizeDocumentPayload({ title: "New CV" });
  assert.equal(defaulted.template, "professional");

  for (const tpl of ["professional", "classic", "modern", "compact", "fresher"]) {
    const valid = validateAndSanitizeDocumentPayload({ title: "Test CV", template: tpl });
    assert.equal(valid.template, tpl);
  }

  const preservedExisting = validateAndSanitizeDocumentPayload(
    { title: "Updated Title" },
    { existing: { title: "Old Title", template: "classic", data: {} } }
  );
  assert.equal(preservedExisting.template, "classic");

  assert.throws(
    () => validateAndSanitizeDocumentPayload({ title: "Bad CV", template: "infographic" }),
    (err) => err.statusCode === 400 && err.code === "INVALID_TEMPLATE"
  );
});

test("Headline, location, institution, and grouped skills validate, sanitize, and render to plain text cleanly", () => {
  const payload = validateAndSanitizeDocumentPayload({
    title: "Senior Platform Engineer",
    template: "professional",
    data: {
      personal: {
        name: "Maya Lin",
        headline: "<b>Senior Software Engineer</b> @ CloudScale",
        email: "maya@example.com",
        phone: "555-010-2020",
        location: "Seattle, WA",
        links: ["https://github.com/mayalin"],
      },
      summary: "Distributed systems developer.",
      skills: [
        { category: "Programming <script>x</script>Languages", items: ["JavaScript", "Python", "TypeScript"] },
        { category: "Databases", items: ["PostgreSQL", "Redis"] },
      ],
      experience: [
        {
          role: "Backend Engineer",
          company: "CloudScale",
          location: "Seattle, WA",
          start: "Jan 2023",
          end: "Present",
          bullets: ["Engineered PostgreSQL partitioning pipeline"],
        },
      ],
      projects: [
        {
          name: "Stream Metrics Collector",
          tech: "Node.js, Redis, Docker",
          bullets: ["Processed telemetry streams with Redis workers"],
        },
      ],
      education: [
        {
          institution: "Pacific Technical University",
          location: "Seattle, WA",
          degree: "B.S. Computer Science",
          start: "2019",
          end: "2023",
        },
      ],
      certifications: ["AWS Solutions Architect (2024)"],
    },
  });

  assert.equal(payload.data.personal.headline, "Senior Software Engineer @ CloudScale");
  assert.equal(payload.data.experience[0].location, "Seattle, WA");
  assert.equal(payload.data.education[0].institution, "Pacific Technical University");
  assert.equal(payload.data.education[0].location, "Seattle, WA");
  assert.equal(payload.data.skills[0].category, "Programming Languages");

  assert.throws(
    () =>
      validateAndSanitizeDocumentPayload({
        title: "Mixed Skills",
        data: { skills: ["React", { category: "Backend", items: ["Node.js"] }] },
      }),
    (err) => err.statusCode === 400 && err.code === "INVALID_FIELD_TYPE"
  );

  const plain = renderResumeToPlainText({ title: payload.title, data: payload.data });
  assert.match(plain, /Senior Software Engineer @ CloudScale/);
  assert.match(plain, /Programming Languages: JavaScript, Python, TypeScript/);
  assert.match(plain, /Databases: PostgreSQL, Redis/);
  assert.match(plain, /Backend Engineer at CloudScale, Seattle, WA \(Jan 2023 - Present\)/);
  assert.match(plain, /Pacific Technical University, Seattle, WA/);

  const extracted = extractSkillsAndEntities(plain);
  assert.ok(extracted.skills.includes("JavaScript"));
  assert.ok(extracted.skills.includes("PostgreSQL"));
  assert.ok(extracted.skills.includes("Docker"));
});

test("Import from uploaded resume enforces ownership, quota, deterministic fallback without Gemini, and ai_usage_events counter", async () => {
  const sampleRawResumeText = [
    "Jordan Patel",
    "Software Engineer @ CloudScale",
    "jordan.patel@example.com | +1 555-234-5678 | Austin, TX | https://github.com/jordanpatel",
    "",
    "SUMMARY",
    "Full-stack software engineer focused on Node.js APIs and React frontends.",
    "",
    "SKILLS",
    "Languages: JavaScript, Python, SQL",
    "Frameworks: React.js, Express, PostgreSQL",
    "",
    "EXPERIENCE",
    "Software Engineer - CloudScale, Austin, TX (Jan 2023 - Present)",
    "• Built REST APIs with Node.js and PostgreSQL",
    "",
    "PROJECTS",
    "Rate Limiter Gateway [Node.js, Redis]",
    "• Designed sliding-window throttling service",
    "",
    "EDUCATION",
    "State Tech University, Austin, TX | B.S. Computer Science (2019 - 2023)",
    "",
    "CERTIFICATIONS",
    "• AWS Developer Associate (2024)",
  ].join("\n");

  const parsed = parseResumeTextDeterministically(sampleRawResumeText);
  assert.equal(parsed.personal.name, "Jordan Patel");
  assert.equal(parsed.personal.email, "jordan.patel@example.com");
  assert.equal(parsed.personal.location, "Austin, TX");
  assert.equal(parsed.experience[0].company, "CloudScale");
  assert.equal(parsed.experience[0].bullets[0], "Built REST APIs with Node.js and PostgreSQL");
  assert.equal(parsed.education[0].institution, "State Tech University");

  const badGeminiResult = await importResumeFromParsedText({
    parsedText: sampleRawResumeText,
    geminiClient: {
      getGenerativeModel: () => ({
        generateContent: async () => ({
          response: { text: () => "not-valid-json" },
        }),
      }),
    },
  });
  assert.equal(badGeminiResult.source, "deterministic_fallback");
  assert.equal(badGeminiResult.data.personal.name, "Jordan Patel");

  const ownResumeId = "55555555-5555-4555-8555-555555555555";
  const otherResumeId = "66666666-6666-4666-8666-666666666666";
  const createdDocs = [];
  const recordedEvents = [];
  let docCountForUser = 0;
  let importEventsForUser = 0;

  const handlers = createResumeBuilderHandlers({
    docModel: {
      countByUser: async () => docCountForUser,
      countMonthlyImportEvents: async () => importEventsForUser,
      create: async (record) => {
        const doc = { id: "77777777-7777-4777-8777-777777777777", ...record };
        createdDocs.push(doc);
        return doc;
      },
      recordUsageEvent: async (evt) => {
        recordedEvents.push(evt);
        return { id: "evt-import-1" };
      },
    },
    resumeModel: {
      findByIdAndUser: async (id, userId) => {
        if (id === ownResumeId && userId === "user-A") {
          return {
            id: ownResumeId,
            user_id: "user-A",
            file_name: "Jordan_Patel_Resume.pdf",
            parsed_text: sampleRawResumeText,
            extracted_data: { skills: ["Node.js", "PostgreSQL"] },
          };
        }
        return null;
      },
    },
    importFn: (args) => importResumeFromParsedText({ ...args, geminiClient: null }),
  });

  const app = buildTestApp(handlers, () => ({ id: "user-A", tier: TIERS.FREE }));
  await withServer(app, async (baseUrl) => {
    const otherRes = await fetch(`${baseUrl}/api/resume-builder/import-from-resume/${otherResumeId}`, {
      method: "POST",
    });
    assert.equal(otherRes.status, 404);

    const ownRes = await fetch(`${baseUrl}/api/resume-builder/import-from-resume/${ownResumeId}`, {
      method: "POST",
    });
    const ownBody = await ownRes.json();
    assert.equal(ownRes.status, 201);
    assert.equal(ownBody.data.template, "professional");
    assert.equal(ownBody.data.title, "Jordan Patel Resume");
    assert.equal(ownBody.meta.importSource, "deterministic_fallback");
    assert.equal(createdDocs.length, 1);
    assert.equal(recordedEvents.length, 1);
    assert.equal(recordedEvents[0].feature, "resume_import");
    assert.equal(recordedEvents[0].userId, "user-A");

    docCountForUser = 2;
    const quotaRes = await fetch(`${baseUrl}/api/resume-builder/import-from-resume/${ownResumeId}`, {
      method: "POST",
    });
    assert.equal(quotaRes.status, 403);

    // Deleting builder docs resets doc count, yet monthly resume_import limit still blocks bypass
    docCountForUser = 0;
    importEventsForUser = 5;
    const importBypassRes = await fetch(`${baseUrl}/api/resume-builder/import-from-resume/${ownResumeId}`, {
      method: "POST",
    });
    const importBypassBody = await importBypassRes.json();
    assert.equal(importBypassRes.status, 403);
    assert.equal(importBypassBody.error.code, "QUOTA_EXCEEDED");
  });
});

test("Keyword check endpoint deterministically reports matched and missing JD keywords with ownership isolation", async () => {
  const docId = "88888888-8888-4888-8888-888888888888";
  const handlers = createResumeBuilderHandlers({
    docModel: {
      findByIdAndUser: async (id, userId) =>
        id === docId && userId === "user-A"
          ? {
              id: docId,
              user_id: "user-A",
              title: "Backend Resume",
              template: "professional",
              data: {
                personal: { name: "Jordan Patel", headline: "Backend Engineer", links: [] },
                summary: "Node.js developer",
                experience: [],
                projects: [],
                education: [],
                skills: [{ category: "Backend", items: ["Node.js", "PostgreSQL"] }],
                certifications: [],
              },
            }
          : null,
    },
  });

  let currentUser = { id: "user-B", tier: TIERS.FREE };
  const app = buildTestApp(handlers, () => currentUser);

  await withServer(app, async (baseUrl) => {
    const otherRes = await fetch(`${baseUrl}/api/resume-builder/${docId}/keyword-check`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jobDescription: "Looking for Node.js, PostgreSQL, Docker, and Kubernetes." }),
    });
    assert.equal(otherRes.status, 404);

    currentUser = { id: "user-A", tier: TIERS.FREE };
    const okRes = await fetch(`${baseUrl}/api/resume-builder/${docId}/keyword-check`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jobDescription: "Looking for NodeJS, Postgres, Docker, and K8s." }),
    });
    const body = await okRes.json();
    assert.equal(okRes.status, 200);
    assert.equal(body.data.scoringStatus, "scored");
    assert.ok(body.data.matchedKeywords.includes("Node.js"));
    assert.ok(body.data.matchedKeywords.includes("PostgreSQL"));
    assert.ok(body.data.missingKeywords.includes("Docker"));
    assert.ok(body.data.missingKeywords.includes("Kubernetes"));

    // Insufficient-data state when JD contains zero extractable skills
    const insufficientRes = await fetch(`${baseUrl}/api/resume-builder/${docId}/keyword-check`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jobDescription: "Seeking collaborative problem solver for general delivery." }),
    });
    const insufficientBody = await insufficientRes.json();
    assert.equal(insufficientRes.status, 200);
    assert.equal(insufficientBody.data.score, null);
    assert.equal(insufficientBody.data.scoringStatus, "insufficient_data");
    assert.deepEqual(insufficientBody.data.matchedKeywords, []);
    assert.deepEqual(insufficientBody.data.missingKeywords, []);
    assert.ok(insufficientBody.data.message);
  });
});

test("Design validation preserves valid design, omits when absent, and normalizes hex casing", () => {
  const withoutDesign = validateAndSanitizeDocumentPayload({
    title: "Legacy Resume",
    template: "classic",
    data: {
      personal: { name: "Jordan Patel", links: [] },
      summary: "Backend engineer.",
      experience: [],
      projects: [],
      education: [],
      skills: ["Node.js"],
      certifications: [],
    },
  });
  assert.equal(Object.hasOwn(withoutDesign.data, "design"), false);
  assert.equal(withoutDesign.data.design, undefined);

  const presets = [...ALLOWED_DESIGN_PRESETS];
  const fonts = [...ALLOWED_FONT_PAIRS];
  const customOrder = ["summary", "education", "projects", "experience", "skills", "certifications"];
  const withDesign = validateAndSanitizeDocumentPayload({
    title: "Styled Resume",
    template: "professional",
    data: {
      personal: { name: "Maya Lin", links: [] },
      summary: "Distributed systems developer.",
      experience: [],
      projects: [],
      education: [],
      skills: [{ category: "Core", items: ["Go", "PostgreSQL"] }],
      certifications: [],
      design: {
        preset: presets[2],
        accent: " #0F766E ",
        fontPair: fonts[1],
        bodySize: 9.5,
        lineHeight: 1.45,
        margin: 18,
        density: "airy",
        headingStyle: "bar",
        bulletStyle: "square",
        nameAlign: "left",
        nameSize: 30,
        sectionOrder: customOrder,
        atsMode: false,
      },
    },
  });

  assert.equal(withDesign.data.design.preset, presets[2]);
  assert.equal(withDesign.data.design.accent, "#0f766e");
  assert.equal(withDesign.data.design.fontPair, fonts[1]);
  assert.equal(withDesign.data.design.bodySize, 9.5);
  assert.equal(withDesign.data.design.lineHeight, 1.45);
  assert.equal(withDesign.data.design.margin, 18);
  assert.equal(withDesign.data.design.density, "airy");
  assert.equal(withDesign.data.design.headingStyle, "bar");
  assert.equal(withDesign.data.design.bulletStyle, "square");
  assert.equal(withDesign.data.design.nameAlign, "left");
  assert.equal(withDesign.data.design.nameSize, 30);
  assert.deepEqual(withDesign.data.design.sectionOrder, customOrder);
  assert.equal(withDesign.data.design.atsMode, false);
});

test("Design validation rejects unknown keys, invalid enums, out-of-range numbers, bad hex, invalid sectionOrder, and oversized docs", () => {
  const makeBase = (design) => ({
    title: "Validation Case",
    template: "professional",
    data: {
      personal: { name: "Jordan Patel", links: [] },
      summary: "Engineer",
      experience: [],
      projects: [],
      education: [],
      skills: [],
      certifications: [],
      design,
    },
  });

  assert.throws(() => validateAndSanitizeDocumentPayload(makeBase({ unknownKey: 1 })), /Unexpected field/i);
  assert.throws(() => validateAndSanitizeDocumentPayload(makeBase({ preset: "neon-cyber" })), /preset/i);
  assert.throws(() => validateAndSanitizeDocumentPayload(makeBase({ fontPair: "comic-sans" })), /fontPair/i);
  assert.throws(() => validateAndSanitizeDocumentPayload(makeBase({ density: "ultra" })), /density/i);
  assert.throws(() => validateAndSanitizeDocumentPayload(makeBase({ headingStyle: "pill" })), /headingStyle/i);
  assert.throws(() => validateAndSanitizeDocumentPayload(makeBase({ bulletStyle: "star" })), /bulletStyle/i);
  assert.throws(() => validateAndSanitizeDocumentPayload(makeBase({ nameAlign: "right" })), /nameAlign/i);

  assert.throws(() => validateAndSanitizeDocumentPayload(makeBase({ accent: "#fff" })), /hex/i);
  assert.throws(() => validateAndSanitizeDocumentPayload(makeBase({ accent: "crimson" })), /hex/i);
  assert.throws(() => validateAndSanitizeDocumentPayload(makeBase({ accent: "#12345z" })), /hex/i);

  assert.throws(() => validateAndSanitizeDocumentPayload(makeBase({ bodySize: 8.5 })), /bodySize/i);
  assert.throws(() => validateAndSanitizeDocumentPayload(makeBase({ bodySize: 12 })), /bodySize/i);
  assert.throws(() => validateAndSanitizeDocumentPayload(makeBase({ lineHeight: 1.1 })), /lineHeight/i);
  assert.throws(() => validateAndSanitizeDocumentPayload(makeBase({ lineHeight: 1.7 })), /lineHeight/i);
  assert.throws(() => validateAndSanitizeDocumentPayload(makeBase({ margin: 10 })), /margin/i);
  assert.throws(() => validateAndSanitizeDocumentPayload(makeBase({ margin: 26 })), /margin/i);
  assert.throws(() => validateAndSanitizeDocumentPayload(makeBase({ nameSize: 20 })), /nameSize/i);
  assert.throws(() => validateAndSanitizeDocumentPayload(makeBase({ nameSize: 36 })), /nameSize/i);

  assert.throws(() => validateAndSanitizeDocumentPayload(makeBase({ atsMode: "true" })), /boolean/i);
  assert.throws(() => validateAndSanitizeDocumentPayload(makeBase({ sectionOrder: ["summary"] })), /6 standard sections/i);
  assert.throws(
    () =>
      validateAndSanitizeDocumentPayload(
        makeBase({ sectionOrder: ["summary", "summary", "experience", "projects", "education", "certifications"] })
      ),
    /permutation/i
  );
  assert.throws(
    () =>
      validateAndSanitizeDocumentPayload(
        makeBase({ sectionOrder: ["summary", "hobbies", "experience", "projects", "education", "certifications"] })
      ),
    /permutation/i
  );

  // Valid design combined with large summary still respects MAX_RESUME_DATA_BYTES (50 KB)
  assert.throws(
    () =>
      validateAndSanitizeDocumentPayload({
        title: "Oversized",
        template: "professional",
        data: {
          personal: { name: "Jordan Patel", links: [] },
          summary: "X".repeat(MAX_RESUME_DATA_BYTES + 100),
          experience: [],
          projects: [],
          education: [],
          skills: [],
          certifications: [],
          design: {
            preset: "classic-monochrome",
            sectionOrder: [...STANDARD_SECTIONS],
          },
        },
      }),
    /50 KB maximum size/i
  );
});

test("renderResumeToPlainText respects custom design.sectionOrder while preserving all sections", () => {
  const docData = {
    personal: { name: "Maya Lin", headline: "Full-Stack Developer", links: [] },
    summary: "Summary paragraph text.",
    skills: [{ category: "Languages", items: ["TypeScript", "SQL"] }],
    experience: [{ role: "Engineer", company: "CloudScale", start: "2023", end: "Present", bullets: ["Shipped APIs."] }],
    projects: [{ name: "Queue Engine", tech: "Node.js", bullets: ["Processed 10k jobs/min."] }],
    education: [{ institution: "State University", degree: "B.S. CS", start: "2019", end: "2023" }],
    certifications: ["Security Fundamentals"],
    design: {
      sectionOrder: ["education", "projects", "skills", "experience", "certifications", "summary"],
    },
  };

  const rendered = renderResumeToPlainText({
    title: "Ordered Resume",
    data: docData,
  });
  const eduPos = rendered.indexOf("EDUCATION");
  const projPos = rendered.indexOf("PROJECTS");
  const expPos = rendered.indexOf("EXPERIENCE");
  const sumPos = rendered.indexOf("SUMMARY");

  assert.ok(eduPos !== -1 && projPos !== -1 && expPos !== -1 && sumPos !== -1);
  assert.ok(eduPos < projPos && projPos < expPos && expPos < sumPos);
});

test("improveResumeText and importResumeFromParsedText fall back when Gemini times out", async () => {
  const hangingGemini = {
    getGenerativeModel: () => ({
      generateContent: () => new Promise(() => {}),
    }),
  };

  const improved = await improveResumeText({
    kind: "bullet",
    text: "fixed SQL query performance across reporting tables",
    targetRole: "Backend Engineer",
    geminiClient: hangingGemini,
    timeoutMs: 15,
  });
  assert.equal(improved.source, "deterministic_fallback");
  assert.equal(improved.improvedText, "Resolved SQL query performance across reporting tables");

  const imported = await importResumeFromParsedText({
    parsedText: "Jordan Patel\nSUMMARY\nBuilt Node.js APIs.\nSKILLS\nLanguages: JavaScript, SQL",
    geminiClient: hangingGemini,
    timeoutMs: 15,
  });
  assert.equal(imported.source, "deterministic_fallback");
  assert.equal(imported.data.personal.name, "Jordan Patel");
});

test("createDocumentHandler and importFromUploadedResumeHandler acquire user FOR UPDATE lock inside TX and keep Gemini outside TX", async () => {
  const resumeId = "99999999-9999-4999-8999-999999999999";
  let txOpen = false;
  const events = [];

  const mockWithTx = async (cb) => {
    txOpen = true;
    events.push("BEGIN");
    const mockClient = {
      query: async (sql, params) => {
        events.push(`SQL:${String(sql).trim()}:${params[0]}`);
        return { rows: [{ id: params[0] }] };
      },
    };
    try {
      const res = await cb(mockClient);
      events.push("COMMIT");
      return res;
    } catch (err) {
      events.push("ROLLBACK");
      throw err;
    } finally {
      txOpen = false;
    }
  };

  const handlers = createResumeBuilderHandlers({
    withTransactionFn: mockWithTx,
    docModel: {
      countByUser: async (_id, client) => {
        events.push(`COUNT_DOCS:inTx=${txOpen}:client=${Boolean(client && client.query)}`);
        return 0;
      },
      countMonthlyImportEvents: async (_id, client) => {
        events.push(`COUNT_IMPORTS:inTx=${txOpen}:client=${Boolean(client && client.query)}`);
        return 0;
      },
      create: async (record, client) => {
        assert.equal(txOpen, true);
        assert.equal(typeof client?.query, "function");
        events.push(`INSERT_DOC:inTx=${txOpen}`);
        return { id: "doc-tx-1", ...record };
      },
      recordUsageEvent: async (evt, client) => {
        assert.equal(txOpen, true);
        assert.equal(typeof client?.query, "function");
        events.push(`INSERT_EVENT:${evt.feature}:inTx=${txOpen}`);
        return { id: "evt-tx-1" };
      },
    },
    resumeModel: {
      findByIdAndUser: async () => {
        assert.equal(txOpen, false, "Resume lookup must occur outside transaction");
        events.push("FIND_RESUME:inTx=false");
        return {
          id: resumeId,
          user_id: "user-tx",
          file_name: "Sample.pdf",
          parsed_text: "Jordan Patel\nSUMMARY\nBuilt Node.js APIs\nSKILLS\nNode.js, PostgreSQL",
          extracted_data: { skills: ["Node.js", "PostgreSQL"] },
        };
      },
    },
    importFn: async () => {
      assert.equal(txOpen, false, "Gemini import call must never run while transaction lock is held");
      events.push("GEMINI_IMPORT:inTx=false");
      return {
        data: { personal: { name: "Jordan Patel", links: [] }, summary: "", experience: [], projects: [], education: [], skills: [], certifications: [] },
        source: "deterministic_fallback",
        provider: "fallback",
        model: "deterministic",
        inputTokens: 0,
        outputTokens: 0,
      };
    },
  });

  const app = buildTestApp(handlers, () => ({ id: "user-tx", tier: TIERS.FREE }));
  await withServer(app, async (baseUrl) => {
    const createRes = await fetch(`${baseUrl}/api/resume-builder`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Locked Create" }),
    });
    assert.equal(createRes.status, 201);

    assert.deepEqual(events, [
      "BEGIN",
      "SQL:SELECT id FROM users WHERE id = $1 FOR UPDATE;:user-tx",
      "COUNT_DOCS:inTx=true:client=true",
      "COUNT_IMPORTS:inTx=true:client=true",
      "INSERT_DOC:inTx=true",
      "COMMIT",
    ]);

    events.length = 0;
    const importRes = await fetch(`${baseUrl}/api/resume-builder/import-from-resume/${resumeId}`, {
      method: "POST",
    });
    assert.equal(importRes.status, 201);

    assert.deepEqual(events, [
      "COUNT_DOCS:inTx=false:client=false",
      "COUNT_IMPORTS:inTx=false:client=false",
      "FIND_RESUME:inTx=false",
      "GEMINI_IMPORT:inTx=false",
      "BEGIN",
      "SQL:SELECT id FROM users WHERE id = $1 FOR UPDATE;:user-tx",
      "COUNT_DOCS:inTx=true:client=true",
      "COUNT_IMPORTS:inTx=true:client=true",
      "INSERT_DOC:inTx=true",
      "INSERT_EVENT:resume_import:inTx=true",
      "COMMIT",
    ]);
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
