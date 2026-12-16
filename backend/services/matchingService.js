/**
 * Resume-to-Job Matching Engine (Heuristic-based)
 */

const {
  extractSkillsAndEntities,
  matchesSkillToken,
  canonicalizeSkill,
  getEquivalentSkillTerms,
} = require("./resumeService");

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

  // Extract evidence snippets for up to 5 matched skills using boundary-safe token matching
  const evidence = [];
  const sentences = safeResumeText.split(/(?<=[.?!])\s+/);

  matchedSkills.slice(0, 5).forEach((skill) => {
    const terms = getEquivalentSkillTerms(skill);
    const foundSentence = sentences.find((sentence) =>
      terms.some((term) => matchesSkillToken(sentence, term))
    );
    if (foundSentence) {
      evidence.push({
        skill,
        snippet: foundSentence.trim().slice(0, 200),
      });
    }
  });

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
};
