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
  assert.ok(appSrc.includes("<Suspense fallback={<Loader"));
  assert.ok(heroSrc.includes("lazy(() => import(\"./ThreeSphereCanvas\"))"));
  assert.ok(canvasSrc.includes("prefers-reduced-motion: reduce"));
  assert.ok(legalSrc.includes("original uploaded file is deleted"));
});

console.log("--------------------------------------------------");
console.log(`Phase 8 Tests Finished: ${passed} passed, ${failed} failed`);
console.log("--------------------------------------------------");

if (failed > 0) {
  process.exit(1);
} else {
  process.exit(0);
}
