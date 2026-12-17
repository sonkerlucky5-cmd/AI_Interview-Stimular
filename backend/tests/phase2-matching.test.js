const assert = require("assert");
const fs = require("fs");
const path = require("path");
const {
  extractSkillsAndEntities,
  matchesSkillToken,
  SKILL_ALIASES,
} = require("../services/resumeService");
const { calculateResumeMatch } = require("../services/matchingService");
const ApiError = require("../utils/ApiError");

console.log("--------------------------------------------------");
console.log("Running Phase 2 Resume & Job Matching Tests...");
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

// 1. ApiError code test
test("ApiError supports custom machine-readable codes", () => {
  const err = new ApiError(404, "Resume not found.", "RESUME_NOT_FOUND");
  assert.strictEqual(err.statusCode, 404);
  assert.strictEqual(err.message, "Resume not found.");
  assert.strictEqual(err.code, "RESUME_NOT_FOUND");
  assert.strictEqual(err.isOperational, true);
});

// 2. Skill Extraction from Resume text
test("extractSkillsAndEntities extracts known skills and contact info", () => {
  const resumeText = `
    Jane Doe
    Email: jane.doe@example.com | Phone: (555) 123-4567
    Full Stack Developer with 4 years of experience.
    Proficient in React, Node.js, Express, PostgreSQL, and Docker.
    Passionate about Data Structures, Algorithms, and System Design.
  `;

  const extracted = extractSkillsAndEntities(resumeText);
  assert.ok(Array.isArray(extracted.skills), "Skills should be an array");
  assert.ok(extracted.skills.includes("React"), "Should detect React");
  assert.ok(extracted.skills.includes("Node.js"), "Should detect Node.js");
  assert.ok(extracted.skills.includes("PostgreSQL"), "Should detect PostgreSQL");
  assert.ok(extracted.skills.includes("Docker"), "Should detect Docker");
  assert.ok(extracted.contactCues.hasEmail, "Should detect email presence");
  assert.ok(extracted.contactCues.hasPhone, "Should detect phone presence");
  assert.ok(extracted.metrics.wordCount > 10, "Should compute word count");
});

// 3. calculateResumeMatch with high match
test("calculateResumeMatch calculates accurate score, matched skills & evidence", () => {
  const resumeText = "Experienced engineer skilled in React, TypeScript, and Node.js. Built high scale web applications.";
  const resumeSkills = ["React", "TypeScript", "Node.js"];
  const job = {
    title: "Senior Full Stack Engineer",
    description: "Looking for a developer with strong React and Node.js skills.",
    requirements: ["React", "Node.js", "AWS"],
  };

  const match = calculateResumeMatch(resumeText, resumeSkills, job);
  assert.strictEqual(match.scoringStatus, "scored");
  assert.ok(typeof match.score === "number", "Score must be numeric");
  assert.ok(match.score >= 0 && match.score <= 100, "Score must be within [0, 100]");
  assert.ok(match.matchedSkills.includes("React"), "React should be matched");
  assert.ok(match.matchedSkills.includes("Node.js"), "Node.js should be matched");
  assert.ok(match.missingSkills.includes("AWS"), "AWS should be marked missing");
  assert.ok(match.evidence.length > 0, "Evidence snippets should be generated");
  assert.ok(match.disclaimer.includes("algorithmic keyword heuristic"), "Disclaimer must be included");
});

// 4. calculateResumeMatch returns explicit insufficient_data with null score (no hardcoded 75)
test("calculateResumeMatch returns insufficient_data with no fake score when JD yields no extractable skills", () => {
  const resumeText = "Software engineer proficient in Python and Django.";
  const resumeSkills = ["Python", "Django"];
  const job = {
    title: "General Software Developer",
    description: "General role focused on collaboration and timely product delivery.",
    requirements: [],
  };

  const match = calculateResumeMatch(resumeText, resumeSkills, job);
  assert.strictEqual(match.score, null, "Score must be null instead of hardcoded 75");
  assert.strictEqual(match.scoringStatus, "insufficient_data");
  assert.ok(typeof match.message === "string" && match.message.length > 10, "Clear insufficient-data message required");
  assert.deepStrictEqual(match.matchedSkills, []);
  assert.deepStrictEqual(match.missingSkills, []);
  assert.deepStrictEqual(match.evidence, []);
  assert.strictEqual(match.summary.totalJobSkillsRequired, 0);
  assert.ok(Array.isArray(match.suggestions) && match.suggestions.length > 0, "Suggestions array must exist");
});

// 5. Word-boundary matching prevents substring bugs (go in mongodb, java in javascript, c/r inside words)
test("Boundary matching eliminates substring false positives while handling C++, C#, .NET, Node.js", () => {
  assert.strictEqual(matchesSkillToken("Built MongoDB schemas", "Go"), false);
  assert.strictEqual(matchesSkillToken("Frontend JavaScript UI", "Java"), false);
  assert.strictEqual(matchesSkillToken("Built React and Docker services", "C"), false);
  assert.strictEqual(matchesSkillToken("PostgreSQL and Express apps", "R"), false);
  assert.strictEqual(matchesSkillToken("C++ and C# experience", "C"), false);

  assert.strictEqual(matchesSkillToken("Systems engineer using C, C++, C#, .NET, and Node.js.", "C"), true);
  assert.strictEqual(matchesSkillToken("Systems engineer using C, C++, C#, .NET, and Node.js.", "C++"), true);
  assert.strictEqual(matchesSkillToken("Systems engineer using C, C++, C#, .NET, and Node.js.", "C#"), true);
  assert.strictEqual(matchesSkillToken("Systems engineer using C, C++, C#, .NET, and Node.js.", ".NET"), true);
  assert.strictEqual(matchesSkillToken("Systems engineer using C, C++, C#, .NET, and Node.js.", "Node.js"), true);
  assert.strictEqual(matchesSkillToken("Statistician proficient in R and Python.", "R"), true);

  const falsePosMatch = calculateResumeMatch(
    "Frontend JavaScript and MongoDB developer using React.",
    ["JavaScript", "MongoDB", "React"],
    {
      title: "Backend Developer",
      description: "Requires C, R, Go, and Java.",
      requirements: ["Go", "Java", "C", "R"],
    }
  );
  assert.deepStrictEqual(falsePosMatch.matchedSkills, []);
  assert.deepStrictEqual(falsePosMatch.missingSkills, ["Go", "Java", "C", "R"]);

  const symbolsMatch = calculateResumeMatch(
    "Engineered services with C++, C#, ASP.NET, CI/CD, and R.",
    [],
    {
      title: "Platform Engineer",
      description: "Looking for C++, C#, .NET, and CI/CD.",
      requirements: ["C++", "C#", ".NET", "CI/CD", "R"],
    }
  );
  assert.deepStrictEqual(symbolsMatch.matchedSkills, ["C++", "C#", ".NET", "CI/CD", "R"]);
  assert.deepStrictEqual(symbolsMatch.missingSkills, []);
});

// 6. Editable synonym/alias map handles k8s/kubernetes, reactjs/react, js/javascript, postgres/postgresql
test("Synonym/alias map normalizes and matches equivalent tech skills in both directions", () => {
  assert.ok(SKILL_ALIASES.Kubernetes.includes("k8s"));
  assert.ok(SKILL_ALIASES.React.includes("reactjs"));
  assert.ok(SKILL_ALIASES.JavaScript.includes("js"));
  assert.ok(SKILL_ALIASES.PostgreSQL.includes("postgres"));

  const extracted = extractSkillsAndEntities("Built apps with ReactJS, JS, Postgres, and K8s.");
  assert.ok(extracted.skills.includes("React"));
  assert.ok(extracted.skills.includes("JavaScript"));
  assert.ok(extracted.skills.includes("PostgreSQL"));
  assert.ok(extracted.skills.includes("Kubernetes"));

  const match = calculateResumeMatch(
    "Built scalable services with ReactJS, JS, Postgres, and K8s.",
    ["ReactJS", "JS", "Postgres", "K8s"],
    {
      title: "Full Stack Engineer",
      description: "Seeking React, JavaScript, PostgreSQL, and Kubernetes expertise.",
      requirements: ["React", "JavaScript", "PostgreSQL", "Kubernetes"],
    }
  );
  assert.deepStrictEqual(match.matchedSkills, ["React", "JavaScript", "PostgreSQL", "Kubernetes"]);
  assert.deepStrictEqual(match.missingSkills, []);
  assert.strictEqual(match.score, 85);
});

// 7. Evidence snippets must extract resume lines mentioning each skill/alias, omit missing excerpts, and pass JD role to roadmap CTA
test("Evidence extraction cites skill-specific resume lines (and aliases) instead of repeating header and omits unmentioned skills", () => {
  const sampleResumeText = [
    "Jordan Patel",
    "Software Engineer @ CloudScale Systems | Austin, TX",
    "SUMMARY",
    "Software Engineer focusing on modular web systems and reliable delivery",
    "SKILLS",
    "Programming Languages: TypeScript, Python",
    "Libraries & Frameworks: ReactJS, Node.js, Express",
    "Databases & Cloud: Postgres, Docker, AWS",
    "EXPERIENCE",
    "Built high-throughput REST APIs in Node.js backed by PostgreSQL clusters and Redis.",
    "Containerized background workers with Docker for consistent CI staging.",
  ].join("\n");

  const match = calculateResumeMatch(
    sampleResumeText,
    ["React", "TypeScript", "Node.js", "PostgreSQL", "Docker", "GraphQL"],
    {
      title: "Senior Fullstack Engineer",
      description: "Need React, TypeScript, Node.js, PostgreSQL, Docker, GraphQL, and Kubernetes.",
      requirements: ["React", "TypeScript", "Node.js", "PostgreSQL", "Docker", "GraphQL"],
    }
  );

  // First 5 matched skills (React, TypeScript, Node.js, PostgreSQL, Docker) each get an excerpt mentioning the skill/alias
  assert.strictEqual(match.evidence.length, 5);
  for (const item of match.evidence) {
    assert.strictEqual(item.snippet.startsWith("Jordan Patel"), false, `Snippet for ${item.skill} must not fall back to header`);
  }
  const bySkill = Object.fromEntries(match.evidence.map((e) => [e.skill, e.snippet]));
  assert.ok(bySkill.React.includes("ReactJS"), "React evidence must match alias ReactJS line");
  assert.ok(bySkill.TypeScript.includes("TypeScript"));
  assert.ok(bySkill["Node.js"].includes("Node.js"));
  assert.ok(bySkill.PostgreSQL.includes("Postgres") || bySkill.PostgreSQL.includes("PostgreSQL"));
  assert.ok(bySkill.Docker.includes("Docker"));

  // Skill present only in resumeSkills metadata but absent from resumeText must be omitted from evidence
  const skillOnlyMatch = calculateResumeMatch(
    "Built TypeScript services for analytics.",
    ["TypeScript", "GraphQL"],
    {
      title: "API Engineer",
      description: "GraphQL and TypeScript",
      requirements: ["GraphQL", "TypeScript"],
    }
  );
  assert.deepStrictEqual(skillOnlyMatch.matchedSkills, ["GraphQL", "TypeScript"]);
  assert.strictEqual(skillOnlyMatch.evidence.length, 1, "GraphQL without resume text mention must be omitted");
  assert.strictEqual(skillOnlyMatch.evidence[0].skill, "TypeScript");

  // Long single-line paragraph clips around matched term instead of taking leading chars
  const longResume = `${"Intro header text ".repeat(20)} Deployed Kubernetes operators for multi-region failover.`;
  const longMatch = calculateResumeMatch(longResume, ["Kubernetes"], {
    title: "Platform Engineer",
    description: "Kubernetes",
    requirements: ["Kubernetes"],
  });
  assert.strictEqual(longMatch.evidence.length, 1);
  assert.ok(longMatch.evidence[0].snippet.includes("Kubernetes"));
  assert.ok(longMatch.evidence[0].snippet.length <= 185);

  // Verify MatchResults.jsx passes JD job_title in the roadmap CTA query param
  const matchResultsSrc = fs.readFileSync(
    path.resolve(__dirname, "../../frontend/src/pages/MatchResults.jsx"),
    "utf8"
  );
  assert.ok(matchResultsSrc.includes("activeMatch.job_role || activeMatch.job_title"));
  assert.ok(matchResultsSrc.includes("/roadmap?role="));
});

console.log("--------------------------------------------------");
console.log(`Phase 2 Tests Finished: ${passed} passed, ${failed} failed`);
console.log("--------------------------------------------------");

if (failed > 0) {
  process.exit(1);
} else {
  process.exit(0);
}
