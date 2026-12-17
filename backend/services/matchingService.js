/**
 * Resume-to-Job Matching Engine (Heuristic-based)
 */

const {
  extractSkillsAndEntities,
  matchesSkillToken,
  canonicalizeSkill,
  getEquivalentSkillTerms,
} = require("./resumeService");

const MAX_EVIDENCE_SNIPPET_LENGTH = 180;

const escapeRegExp = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const buildResumeSegments = (resumeText = "") => {
  const lines = String(resumeText || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const segments = [];
  for (const line of lines) {
    if (line.length <= MAX_EVIDENCE_SNIPPET_LENGTH) {
      segments.push(line);
      continue;
    }
    const sentences = line
      .split(/(?<=[.?!])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (sentences.length > 1) {
      segments.push(...sentences);
    } else {
      segments.push(line);
    }
  }
  return segments;
};

const clipExcerptAroundMatch = (segment, terms) => {
  const clean = String(segment || "").trim();
  if (!clean) return "";
  if (clean.length <= MAX_EVIDENCE_SNIPPET_LENGTH) {
    return clean;
  }

  let matchIndex = -1;
  for (const term of terms) {
    const escaped = escapeRegExp(String(term || "").trim());
    if (!escaped) continue;
    const match = new RegExp(`(?<![a-z0-9_+.#-])${escaped}(?![a-z0-9_+#-])(?!\\.[a-z0-9])`, "i").exec(clean);
    if (match) {
      matchIndex = match.index;
      break;
    }
  }

  if (matchIndex < 0) {
    return `${clean.slice(0, MAX_EVIDENCE_SNIPPET_LENGTH - 3).trimEnd()}...`;
  }

  const half = Math.floor((MAX_EVIDENCE_SNIPPET_LENGTH - 20) / 2);
  let start = Math.max(0, matchIndex - half);
  let end = Math.min(clean.length, start + MAX_EVIDENCE_SNIPPET_LENGTH - 6);
  if (end === clean.length) {
    start = Math.max(0, end - (MAX_EVIDENCE_SNIPPET_LENGTH - 6));
  }

  const prefix = start > 0 ? "..." : "";
  const suffix = end < clean.length ? "..." : "";
  return `${prefix}${clean.slice(start, end).trim()}${suffix}`;
};

const extractSkillEvidence = (resumeText = "", matchedSkills = []) => {
  const segments = buildResumeSegments(resumeText);
  if (segments.length === 0) return [];

  const evidence = [];
  const usedIndices = new Set();

  matchedSkills.slice(0, 5).forEach((skill) => {
    const terms = getEquivalentSkillTerms(skill);
    const matchingIndices = [];
    for (let i = 0; i < segments.length; i += 1) {
      if (terms.some((term) => matchesSkillToken(segments[i], term))) {
        matchingIndices.push(i);
      }
    }

    if (matchingIndices.length === 0) {
      return;
    }

    // Prefer a line/segment not already used by a prior skill, falling back to the first match
    const preferredIdx =
      matchingIndices.find((idx) => !usedIndices.has(idx)) ?? matchingIndices[0];
    usedIndices.add(preferredIdx);

    const snippet = clipExcerptAroundMatch(segments[preferredIdx], terms);
    if (snippet) {
      evidence.push({
        skill,
        snippet,
      });
    }
  });

  return evidence;
};

const calculateResumeMatch = (resumeText = "", resumeSkills = [], job = {}) => {
  const safeResumeText = String(resumeText || "");
  const safeResumeSkills = Array.isArray(resumeSkills) ? resumeSkills : [];
  const jobTitle = job.title || "";
  const jobDescription = job.description || "";
  const explicitRequirements = Array.isArray(job.requirements) ? job.requirements : [];

  // Extract skills from job description text
  const jobExtracted = extractSkillsAndEntities(`${jobTitle}\n${jobDescription}\n${explicitRequirements.join(" ")}`);

  // Combine explicit requirements and extracted skills into a canonically deduplicated list
  const seenCanonical = new Set();
  const allJobSkills = [];
  for (const candidate of [
    ...explicitRequirements.map((s) => String(s || "").trim()).filter(Boolean),
    ...jobExtracted.skills,
  ]) {
    const canonKey = canonicalizeSkill(candidate).toLowerCase();
    if (!seenCanonical.has(canonKey)) {
      seenCanonical.add(canonKey);
      allJobSkills.push(candidate);
    }
  }

  // Never fabricate a baseline score when no extractable skills exist in the job description
  if (allJobSkills.length === 0) {
    return {
      score: null,
      scoringStatus: "insufficient_data",
      scoringVersion: "heuristic_v2",
      message: "Insufficient data: no recognizable technical skills were extracted from this job description.",
      summary: {
        totalJobSkillsRequired: 0,
        matchedCount: 0,
        missingCount: 0,
      },
      matchedSkills: [],
      missingSkills: [],
      evidence: [],
      suggestions: [
        "Add concrete technical skills, languages, or tools to the job description to compute an ATS keyword overlap check.",
      ],
      disclaimer: "No match percentage computed because zero recognizable technical skills were extracted from the job description.",
    };
  }

  const normalizedResumeCanonicalSet = new Set(
    safeResumeSkills.map((s) => canonicalizeSkill(s).toLowerCase()).filter(Boolean)
  );

  const matchedSkills = [];
  const missingSkills = [];

  allJobSkills.forEach((jobSkill) => {
    const jobCanonKey = canonicalizeSkill(jobSkill).toLowerCase();
    const equivalentTerms = getEquivalentSkillTerms(jobSkill);
    const inSkillsList =
      normalizedResumeCanonicalSet.has(jobCanonKey) ||
      safeResumeSkills.some((rs) => equivalentTerms.some((term) => matchesSkillToken(rs, term)));
    const inResumeText = equivalentTerms.some((term) => matchesSkillToken(safeResumeText, term));

    if (inSkillsList || inResumeText) {
      matchedSkills.push(jobSkill);
    } else {
      missingSkills.push(jobSkill);
    }
  });

  // Calculate heuristic score strictly from matched technical overlap (+ bounded title keyword signal)
  const skillMatchRatio = matchedSkills.length / allJobSkills.length;
  let score = Math.round(skillMatchRatio * 85);

  const titleWords = jobTitle.toLowerCase().split(/\s+/).filter((w) => w.length > 3);
  const titleMatches = titleWords.filter((w) => matchesSkillToken(safeResumeText, w)).length;
  if (titleWords.length > 0) {
    score += Math.round((titleMatches / titleWords.length) * 15);
  }

  score = Math.min(100, Math.max(0, score));

  // Extract line-level evidence excerpts mentioning each matched skill (or alias), omitting unmentioned skills
  const evidence = extractSkillEvidence(safeResumeText, matchedSkills);

  // Generate actionable suggestions
  const suggestions = [];
  if (missingSkills.length > 0) {
    const topMissing = missingSkills.slice(0, 4).join(", ");
    suggestions.push(`Consider highlighting experience or personal projects involving: ${topMissing}.`);
  }
  if (score >= 80) {
    suggestions.push("Strong keyword alignment. Focus on system design and architectural trade-offs during interviews.");
  } else if (score >= 50) {
    suggestions.push("Moderate keyword overlap. Review missing technical competencies and tailor your resume summary.");
  } else {
    suggestions.push("Low direct keyword overlap. Emphasize transferable problem-solving skills and foundational knowledge.");
  }

  return {
    score,
    scoringStatus: "scored",
    scoringVersion: "heuristic_v2",
    message: null,
    summary: {
      totalJobSkillsRequired: allJobSkills.length,
      matchedCount: matchedSkills.length,
      missingCount: missingSkills.length,
    },
    matchedSkills,
    missingSkills,
    evidence,
    suggestions,
    disclaimer: "This score is an algorithmic keyword heuristic, not a hiring prediction or certification.",
  };
};

module.exports = {
  calculateResumeMatch,
  extractSkillEvidence,
};
