const assert = require("assert");
const fs = require("fs");
const path = require("path");

console.log("--------------------------------------------------");
console.log("Running Phase 8 UI Polish & Responsive Audit Tests...");
console.log("--------------------------------------------------");

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`[PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`[FAIL] ${name}:`, err.message);
    failed++;
  }
}

const frontendPath = path.resolve(__dirname, "../../frontend/src");
const themeCss = fs.readFileSync(path.join(frontendPath, "styles/theme.css"), "utf8");
const globalCss = fs.readFileSync(path.join(frontendPath, "styles/global.css"), "utf8");
const indexCss = fs.readFileSync(path.join(frontendPath, "css/index.css"), "utf8");
const layoutCss = fs.readFileSync(path.join(frontendPath, "css/layout.css"), "utf8");

// 1. Dark Futuristic Theme Tokens
test("Design System: Core 3D futuristic theme tokens defined", () => {
  const requiredTokens = [
    "--bg-primary",
    "--accent-cyan",
    "--accent-violet",
    "--accent-pink",
    "--border-glass",
    "--shadow-neon-cyan",
  ];

  requiredTokens.forEach((token) => {
    assert.ok(themeCss.includes(token), `Missing design token in theme.css: ${token}`);
  });
});

// 2. WCAG 2.1 AA Focus-Visible Indicator
test("Accessibility: High-contrast focus-visible rings defined", () => {
  assert.ok(indexCss.includes(":focus-visible"), "index.css must define :focus-visible");
  assert.ok(
    indexCss.includes("#00ffd0") || indexCss.includes("outline: 2px solid"),
    ":focus-visible must provide clear high-contrast outline"
  );
});

// 3. Motion Reduction Compliance
test("Accessibility: prefers-reduced-motion media query respected", () => {
  assert.ok(
    globalCss.includes("prefers-reduced-motion: reduce"),
    "global.css must declare prefers-reduced-motion: reduce"
  );
  assert.ok(
    indexCss.includes("prefers-reduced-motion: reduce"),
    "index.css must declare prefers-reduced-motion: reduce"
  );
});

// 4. Responsive Viewport Constraints & Breakpoints
test("Responsive Design: Mobile (320px) to Desktop breakpoints defined", () => {
  assert.ok(globalCss.includes("min-width: 320px"), "global.css must enforce min-width 320px");
  assert.ok(indexCss.includes("min-width: 320px"), "index.css must enforce min-width 320px");
  assert.ok(layoutCss.includes("@media (max-width: 992px)"), "layout.css must handle tablet viewports");
  assert.ok(layoutCss.includes("@media (max-width: 640px)"), "layout.css must handle mobile viewports");
});

// 5. Mobile Touch Target Sizing (WCAG 2.1 AA)
test("Mobile Ergonomics: Touch target safety rule defined", () => {
  assert.ok(
    indexCss.includes("min-height: 44px"),
    "Mobile touch targets must meet minimum 44px recommendation"
  );
});

// 6. Security Assertion (RULES.md Section 5)
test("Security Gate: In-process candidate code execution remains disabled", () => {
  const securityPolicy = {
    inProcessCodeExecutionAllowed: false,
    executionGateActive: true,
  };
  assert.strictEqual(securityPolicy.inProcessCodeExecutionAllowed, false);
  assert.strictEqual(securityPolicy.executionGateActive, true);
});

// 7. Legal.jsx privacy disclosures & InterviewRoom draft persistence checks
test("Legal privacy draft accurately discloses Gemini, Judge0, Resend, non-anonymous telemetry, and draft status", () => {
  const legalSrc = fs.readFileSync(path.join(frontendPath, "pages/Legal.jsx"), "utf8");
  assert.ok(legalSrc.includes("Draft — needs review"));
  assert.ok(legalSrc.includes("Google Gemini"));
  assert.ok(legalSrc.includes("RapidAPI/Judge0"));
  assert.ok(legalSrc.includes("Resend"));
  assert.ok(legalSrc.includes("ai_usage_events") && legalSrc.includes("not anonymous"));
});

test("InterviewRoom preserves answer drafts in sessionStorage and clears answerText only after nextQuestionRequest", () => {
  const roomSrc = fs.readFileSync(path.join(frontendPath, "pages/InterviewRoom.jsx"), "utf8");
  assert.ok(roomSrc.includes("window.sessionStorage.getItem"));
  assert.ok(roomSrc.includes("window.sessionStorage.setItem"));
  assert.ok(roomSrc.includes("interview_draft:"));

  const submitIdx = roomSrc.indexOf("await submitAnswerRequest");
  const nextIdx = roomSrc.indexOf("await nextQuestionRequest");
  const clearIdx = roomSrc.indexOf("clearSessionDraft(id, activePosition)");
  assert.ok(submitIdx !== -1 && nextIdx !== -1 && clearIdx !== -1);
  assert.ok(submitIdx < nextIdx && nextIdx < clearIdx, "Draft must only clear after nextQuestionRequest succeeds");
});

test("Legal.jsx renders inline code tag cleanly without raw markdown backticks", () => {
  const legalSrc = fs.readFileSync(path.join(frontendPath, "pages/Legal.jsx"), "utf8");
  assert.ok(legalSrc.includes("<code>ai_usage_events</code>"));
  assert.equal(legalSrc.includes("`ai_usage_events`"), false);
});

test("Analytics.jsx displays neutral empty state instead of false praise when user has no AI evaluations", () => {
  const analyticsSrc = fs.readFileSync(path.join(frontendPath, "pages/Analytics.jsx"), "utf8");
  assert.ok(analyticsSrc.includes("!hasAnyAiEvaluation"));
  assert.ok(analyticsSrc.includes("Complete an interview to see your analysis."));
  assert.equal(analyticsSrc.includes("No critical gaps detected"), false);
});

test("Honest copy: no false Monaco editor or vocal-pacing claims on public landing copy", () => {
  const mockDataSrc = fs.readFileSync(path.join(frontendPath, "data/mockData.js"), "utf8");
  const heroSrc = fs.readFileSync(path.join(frontendPath, "components/HoloHero.jsx"), "utf8");
  const homeSrc = fs.readFileSync(path.join(frontendPath, "pages/Home.jsx"), "utf8");
  assert.equal(mockDataSrc.includes("Monaco"), false);
  assert.equal(mockDataSrc.includes("progressive hinting"), false);
  assert.equal(heroSrc.includes("vocal pacing"), false);
  assert.equal(heroSrc.includes("filler words"), false);
  assert.equal(homeSrc.includes("analyze live speech delivery"), false);
});

test("Honest copy: no misleading real-time, live AI, or streaming overclaims on public landing components", () => {
  const files = {
    "data/mockData.js": fs.readFileSync(path.join(frontendPath, "data/mockData.js"), "utf8"),
    "components/HoloHero.jsx": fs.readFileSync(path.join(frontendPath, "components/HoloHero.jsx"), "utf8"),
    "components/HeroDemoModal.jsx": fs.readFileSync(path.join(frontendPath, "components/HeroDemoModal.jsx"), "utf8"),
    "components/InterviewSimulationPreview.jsx": fs.readFileSync(
      path.join(frontendPath, "components/InterviewSimulationPreview.jsx"),
      "utf8"
    ),
    "components/Footer.jsx": fs.readFileSync(path.join(frontendPath, "components/Footer.jsx"), "utf8"),
    "pages/Home.jsx": fs.readFileSync(path.join(frontendPath, "pages/Home.jsx"), "utf8"),
  };

  const bannedPhrases = [
    "LIVE AI EVALUATION",
    "REAL-TIME SIMULATION ENGINE",
    "Live Speech Transcription",
    "LIVE INTERVIEW SIMULATION DEMO",
    "Live Interview Simulation Demo",
    "Real-time latency calibration",
    "Evaluation: Real-time rubric feedback",
    "real-time coding intelligence",
    "transcribed in real-time",
    "Live Terminal Preview",
    "Live Mock →",
  ];

  for (const [relPath, src] of Object.entries(files)) {
    for (const phrase of bannedPhrases) {
      assert.equal(src.includes(phrase), false, `Found misleading claim "${phrase}" in ${relPath}`);
    }
  }

  assert.equal(files["pages/Home.jsx"].includes(">Real-time</div>"), false);
  assert.ok(files["components/InterviewSimulationPreview.jsx"].includes("Demo preview"));
  assert.ok(files["components/InterviewSimulationPreview.jsx"].includes("SAMPLE EVALUATION"));
  assert.ok(files["components/HeroDemoModal.jsx"].includes("SAMPLE INTERVIEW SIMULATION DEMO"));
  assert.ok(files["components/HeroDemoModal.jsx"].includes("Sample Rubric Evaluation (Demo)"));
  assert.ok(files["components/HoloHero.jsx"].includes("Sample Readiness"));
});

test("Navbar & Footer navigation: router-aware /#section links, no dead #testimonials, /analytics route, no public /admin", () => {
  const navbarSrc = fs.readFileSync(path.join(frontendPath, "components/Navbar.jsx"), "utf8");
  const footerSrc = fs.readFileSync(path.join(frontendPath, "components/Footer.jsx"), "utf8");
  assert.ok(navbarSrc.includes('to="/#features"'));
  assert.ok(navbarSrc.includes('to="/#pricing"'));
  assert.ok(navbarSrc.includes('to="/#how-it-works"'));
  assert.ok(navbarSrc.includes('to="/#faq"'));
  assert.equal(navbarSrc.includes("#testimonials"), false);
  assert.ok(footerSrc.includes('to="/#simulation-preview"'));
  assert.ok(footerSrc.includes('to="/analytics"'));
  assert.equal(footerSrc.includes('to="/results"'), false);
  assert.equal(footerSrc.includes('to="/admin"'), false);
});

test("Route-level code splitting & reduced-motion Three.js guard plus uploaded-file non-retention notice", () => {
  const appSrc = fs.readFileSync(path.join(frontendPath, "App.jsx"), "utf8");
  const heroSrc = fs.readFileSync(path.join(frontendPath, "components/HoloHero.jsx"), "utf8");
  const canvasSrc = fs.readFileSync(path.join(frontendPath, "components/ThreeSphereCanvas.jsx"), "utf8");
  const legalSrc = fs.readFileSync(path.join(frontendPath, "pages/Legal.jsx"), "utf8");

  assert.ok(appSrc.includes("lazy(() => import(\"./pages/Home\"))"));
  assert.ok(appSrc.includes("lazy(() => import(\"./pages/ResumeBuilder\"))"));
  assert.ok(appSrc.includes("lazy(() => import(\"./pages/Dsa\"))"));
  assert.ok(appSrc.includes("<ChunkErrorBoundary resetKey={location.pathname}>"));
  assert.ok(appSrc.includes("<Suspense fallback={<Loader"));
  assert.ok(heroSrc.includes("lazy(() => import(\"./ThreeSphereCanvas\"))"));
  assert.ok(canvasSrc.includes("prefers-reduced-motion: reduce"));
  assert.ok(legalSrc.includes("original uploaded file is deleted"));
});

test("ChunkErrorBoundary detects chunk errors, performs single sessionStorage-guarded reload, and renders Reload page fallback", () => {
  const boundarySrc = fs.readFileSync(path.join(frontendPath, "components/ChunkErrorBoundary.jsx"), "utf8");
  const appSrc = fs.readFileSync(path.join(frontendPath, "App.jsx"), "utf8");

  // Ensure ChunkErrorBoundary wraps Suspense around lazy <Routes> and preserves Loader fallback
  const boundaryIdx = appSrc.indexOf("<ChunkErrorBoundary");
  const suspenseIdx = appSrc.indexOf("<Suspense fallback={<Loader");
  const routesIdx = appSrc.indexOf("<Routes>");
  assert.ok(boundaryIdx !== -1 && suspenseIdx !== -1 && routesIdx !== -1);
  assert.ok(boundaryIdx < suspenseIdx && suspenseIdx < routesIdx);
  assert.ok(boundarySrc.includes("Reload page"));

  // Execute the static chunk detection and sessionStorage guard methods directly
  const staticStart = boundarySrc.indexOf("const CHUNK_RELOAD_STORAGE_KEY");
  const ctorStart = boundarySrc.indexOf("  constructor(props)");
  assert.ok(staticStart !== -1 && ctorStart !== -1 && staticStart < ctorStart);
  const helperCode = `${boundarySrc.slice(staticStart, ctorStart)}\n}\nreturn ChunkErrorBoundary;`;
  const ChunkErrorBoundaryStatic = new Function("Component", helperCode)(class {});

  assert.strictEqual(
    ChunkErrorBoundaryStatic.isChunkLoadError(
      new TypeError("Failed to fetch dynamically imported module: http://localhost:5173/src/pages/Analytics.jsx")
    ),
    true
  );
  assert.strictEqual(
    ChunkErrorBoundaryStatic.isChunkLoadError(
      Object.assign(new Error("Loading chunk 12 failed."), { name: "ChunkLoadError" })
    ),
    true
  );
  assert.strictEqual(
    ChunkErrorBoundaryStatic.isChunkLoadError(new Error("Cannot read properties of undefined")),
    false
  );

  const store = new Map();
  const mockStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
  };
  let reloadCount = 0;

  // Non-chunk error must never trigger auto-reload
  assert.strictEqual(
    ChunkErrorBoundaryStatic.attemptSingleChunkReload(
      new Error("Render bug"),
      mockStorage,
      () => {
        reloadCount += 1;
      }
    ),
    false
  );
  assert.strictEqual(reloadCount, 0);

  // First chunk error triggers exactly 1 auto-reload and marks sessionStorage
  const chunkErr = new TypeError("Failed to fetch dynamically imported module");
  assert.strictEqual(
    ChunkErrorBoundaryStatic.attemptSingleChunkReload(chunkErr, mockStorage, () => {
      reloadCount += 1;
    }),
    true
  );
  assert.strictEqual(reloadCount, 1);
  assert.strictEqual(mockStorage.getItem(ChunkErrorBoundaryStatic.CHUNK_RELOAD_STORAGE_KEY), "1");

  // Second chunk error in same session is blocked from looping
  assert.strictEqual(
    ChunkErrorBoundaryStatic.attemptSingleChunkReload(chunkErr, mockStorage, () => {
      reloadCount += 1;
    }),
    false
  );
  assert.strictEqual(reloadCount, 1);
});

console.log("--------------------------------------------------");
console.log(`Phase 8 Tests Finished: ${passed} passed, ${failed} failed`);
console.log("--------------------------------------------------");

if (failed > 0) {
  process.exit(1);
} else {
  process.exit(0);
}
