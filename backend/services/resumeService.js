const fs = require("fs");
const path = require("path");
const pdfParse = require("pdf-parse");
const mammoth = require("mammoth");
const ApiError = require("../utils/ApiError");

const CANONICAL_SKILLS = [
  // Programming Languages
  "JavaScript", "TypeScript", "Python", "Java", "C++", "C#", "Go", "Rust",
  "Ruby", "PHP", "Swift", "Kotlin", "SQL", "HTML", "CSS",

  // Frontend
  "React", "Next.js", "Vue", "Angular", "Svelte",
  "Redux", "Tailwind", "Bootstrap", "Vite", "Webpack",

  // Backend & APIs
  "Node.js", "Express", "NestJS", "Django", "Flask", "FastAPI",
  "Spring", "Spring Boot", ".NET", "GraphQL", "REST APIs",

  // Databases & Caching
  "PostgreSQL", "MongoDB", "MySQL", "Redis", "SQLite",
  "DynamoDB", "Elasticsearch", "Prisma", "Mongoose", "TypeORM",

  // Cloud & DevOps
  "AWS", "Azure", "GCP",
  "Docker", "Kubernetes", "CI/CD", "Git", "GitHub", "GitLab",
  "Terraform", "Linux", "Nginx", "Serverless",

  // Methodologies & Concepts
  "System Design", "Microservices", "Data Structures", "Algorithms", "DSA",
  "OOP", "Design Patterns", "Agile", "Scrum",
  "Unit Testing", "Jest", "TDD", "WebSockets",
];

// Editable synonym/alias map: canonical skill -> aliases recognized identically
const SKILL_ALIASES = {
  JavaScript: ["js", "ecmascript", "es6"],
  TypeScript: ["ts"],
  Python: ["py"],
  "C++": ["cpp"],
  "C#": ["csharp", "c-sharp"],
  ".NET": ["dotnet", "asp.net", "aspnet"],
  Go: ["golang"],
  React: ["reactjs", "react.js"],
  "Next.js": ["nextjs"],
  Vue: ["vuejs", "vue.js"],
  Angular: ["angularjs"],
  "Node.js": ["nodejs", "node js"],
  Express: ["expressjs", "express.js"],
  PostgreSQL: ["postgres", "psql"],
  MongoDB: ["mongo"],
  AWS: ["amazon web services"],
  GCP: ["google cloud", "google cloud platform"],
  Kubernetes: ["k8s"],
  Tailwind: ["tailwind css", "tailwindcss"],
  "REST APIs": ["rest api", "restful api", "restful apis"],
  "CI/CD": ["ci/cd pipelines", "cicd"],
  OOP: ["object-oriented programming", "object oriented programming"],
  DSA: ["data structures and algorithms"],
  HTML: ["html5"],
  CSS: ["css3"],
};

const KNOWN_SKILLS = Array.from(
  new Set([
    ...CANONICAL_SKILLS,
    ...Object.entries(SKILL_ALIASES).flatMap(([canonical, aliases]) => [canonical, ...aliases]),
  ])
);

const ALIAS_TO_CANONICAL = new Map();
for (const skill of CANONICAL_SKILLS) {
  ALIAS_TO_CANONICAL.set(skill.toLowerCase(), skill);
}
for (const [canonical, aliases] of Object.entries(SKILL_ALIASES)) {
  ALIAS_TO_CANONICAL.set(canonical.toLowerCase(), canonical);
  for (const alias of aliases) {
    ALIAS_TO_CANONICAL.set(alias.toLowerCase(), canonical);
  }
}

const escapeRegExp = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Word/token-boundary matcher that safely handles symbol-containing names
 * (C++, C#, .NET, Node.js, CI/CD) without substring false positives
 * ("go" in "mongodb", "java" in "javascript", "c"/"r" inside words).
 */
const matchesSkillToken = (text, term) => {
  const cleanTerm = String(term || "").trim().toLowerCase();
  const source = String(text || "").toLowerCase();
  if (!cleanTerm || !source) return false;

  const escaped = escapeRegExp(cleanTerm);
  const regex = new RegExp(
    `(?<![a-z0-9_+.#-])${escaped}(?![a-z0-9_+#-])(?!\\.[a-z0-9])`,
    "i"
  );
  return regex.test(source);
};

const canonicalizeSkill = (skill) => {
  const trimmed = String(skill || "").trim();
  if (!trimmed) return "";
  return ALIAS_TO_CANONICAL.get(trimmed.toLowerCase()) || trimmed;
};

const getEquivalentSkillTerms = (skill) => {
  const trimmed = String(skill || "").trim();
  if (!trimmed) return [];
  const canonical = canonicalizeSkill(trimmed);
  const aliases = SKILL_ALIASES[canonical] || [];
  return Array.from(
    new Set([trimmed.toLowerCase(), canonical.toLowerCase(), ...aliases.map((a) => a.toLowerCase())])
  );
};

/**
 * Extracts plain text from an uploaded resume file (PDF or DOCX).
 */
const extractTextFromFile = async (filePath, mimeType) => {
  const ext = path.extname(filePath).toLowerCase();

  try {
    if (ext === ".pdf" || mimeType === "application/pdf") {
      const dataBuffer = await fs.promises.readFile(filePath);
      let extractedText = "";

      const PDFParserClass =
        pdfParse.PDFParse ||
        (typeof pdfParse === "function" && pdfParse.prototype?.getText ? pdfParse : null);

      if (PDFParserClass) {
        const parser = new PDFParserClass({ data: dataBuffer });
        try {
          const result = await parser.getText();
          extractedText = result?.text || "";
        } finally {
          if (typeof parser.destroy === "function") {
            await parser.destroy().catch(() => {});
          }
        }
      } else if (typeof pdfParse === "function") {
        const result = await pdfParse(dataBuffer);
        extractedText = result?.text || "";
      } else {
        throw new ApiError(500, "PDF parsing engine is not properly initialized.", "PARSER_INIT_ERROR");
      }

      if (!extractedText || !extractedText.trim()) {
        throw new ApiError(400, "Unable to extract text. The PDF might be scanned or image-only.", "SCANNED_PDF_ERROR");
      }
      return extractedText.trim();
    } else if (ext === ".docx" || mimeType?.includes("wordprocessingml")) {
      const result = await mammoth.extractRawText({ path: filePath });
      if (!result.value || !result.value.trim()) {
        throw new ApiError(400, "Unable to extract text from DOCX file.", "EMPTY_DOCX_ERROR");
      }
      return result.value.trim();
    } else {
      throw new ApiError(400, "Unsupported resume file type for parsing.", "UNSUPPORTED_FILE_TYPE");
    }
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(400, `Failed to parse resume: ${err.message}`, "RESUME_PARSE_ERROR");
  }
};

/**
 * Heuristically extracts skills and structured metrics from resume text.
 */
const extractSkillsAndEntities = (text = "") => {
  const sourceText = String(text || "");
  const foundSkills = new Set();

  for (const canonical of CANONICAL_SKILLS) {
    const terms = getEquivalentSkillTerms(canonical);
    if (terms.some((term) => matchesSkillToken(sourceText, term))) {
      foundSkills.add(canonical);
    }
  }

  const wordCount = sourceText.split(/\s+/).filter(Boolean).length;
  const charCount = sourceText.length;

  // Simple email extraction
  const emailMatch = sourceText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const email = emailMatch ? emailMatch[0] : null;

  // Simple phone extraction
  const phoneMatch = sourceText.match(/(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/);
  const phone = phoneMatch ? phoneMatch[0] : null;

  return {
    skills: Array.from(foundSkills).sort(),
    metrics: {
      wordCount,
      charCount,
      estimatedReadingMinutes: Math.max(1, Math.ceil(wordCount / 200)),
    },
    contactCues: {
      hasEmail: Boolean(email),
      hasPhone: Boolean(phone),
    },
  };
};

module.exports = {
  KNOWN_SKILLS,
  SKILL_ALIASES,
  extractTextFromFile,
  extractSkillsAndEntities,
  matchesSkillToken,
  canonicalizeSkill,
  getEquivalentSkillTerms,
};
