const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { MAX_CASES, MAX_INPUT_BYTES, MAX_OUTPUT_BYTES, normalizeOutput } = require("../services/judge0Service");

const PROBLEMS_DIR = path.resolve(__dirname, "../data/problems");
const EXPECTED_BATCH_FILES = [
  "problems_01_arrays.json",
  "problems_02_pointers_window.json",
  "problems_03_stack_queue.json",
  "problems_04_binary_search.json",
  "problems_05_linkedlist_trees.json",
  "problems_06_graphs.json",
  "problems_07_dp.json",
  "problems_08_misc.json",
];
const EXISTING_SLUGS = new Set(["two-sum", "maximum-subarray", "valid-parentheses"]);
const KEBAB_CASE_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i;
const VALID_DIFFICULTIES = new Set(["Easy", "Medium", "Hard"]);

const HELPER_DEF_RE = /^def\s+(build_list|build_cycle_list|build_tree|serialize_tree|to_array|find_node|__init__)\s*\(/;

const assertNoLeakedSolution = (problem) => {
  const sc = problem?.starter_code || {};
  const py = String(sc.python || "");
  const js = String(sc.javascript || "");
  const refPy = String(problem?.reference_solution || "");

  // Require a Python solution function stub whose body only holds pass / placeholder return
  const pyLines = py.split(/\r?\n/);
  const stubBodyLines = [];
  let solutionDefCount = 0;
  let inSolutionDef = false;
  let inHelperBlock = false;
  for (const line of pyLines) {
    if (/^def\s+/.test(line)) {
      inHelperBlock = HELPER_DEF_RE.test(line);
      inSolutionDef = !inHelperBlock;
      if (inSolutionDef) solutionDefCount += 1;
      continue;
    }
    if (/^class\s+/.test(line)) {
      inHelperBlock = true;
      inSolutionDef = false;
      continue;
    }
    if (/^\S/.test(line)) {
      inHelperBlock = false;
      inSolutionDef = false;
      continue;
    }
    if (inSolutionDef && !inHelperBlock) {
      const trimmed = line.trim();
      if (trimmed && !trimmed.startsWith("#")) {
        stubBodyLines.push(trimmed);
      }
    }
  }

  if (solutionDefCount === 0) {
    throw new Error(
      `Problem "${problem.slug}" starter_code.python must declare a solution stub function.`
    );
  }

  if (stubBodyLines.length > 1 || (stubBodyLines[0] && !/^(pass|return\b)/.test(stubBodyLines[0]))) {
    throw new Error(
      `Problem "${problem.slug}" starter_code.python solution function must only contain a stub placeholder.`
    );
  }

  if (refPy.trim()) {
    const refNonTrivial = new Set(
      refPy
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length >= 12 && !/^(pass|return(?:\s+(?:0|False|True|None|\[\]|""))?)$/.test(line))
    );
    const leaked = stubBodyLines.find((line) => refNonTrivial.has(line));
    if (leaked) {
      throw new Error(
        `Problem "${problem.slug}" starter_code.python leaks reference_solution logic: "${leaked}".`
      );
    }
  }

  const jsLines = js.split(/\r?\n/);
  const jsTodoIdx = jsLines.findIndex((line) => /\/\/\s*TODO\b/i.test(line));
  if (jsTodoIdx !== -1) {
    const bodyLines = [];
    for (let i = jsTodoIdx + 1; i < jsLines.length; i += 1) {
      const line = jsLines[i];
      if (/^\}/.test(line)) break;
      if (line.trim() && !line.trim().startsWith("//")) bodyLines.push(line.trim());
    }
    if (bodyLines.length > 1 || (bodyLines[0] && !/^return\b/.test(bodyLines[0]))) {
      throw new Error(
        `Problem "${problem.slug}" starter_code.javascript must only contain a stub placeholder after TODO.`
      );
    }
  }
};

const assertValidProblem = (problem, { requireReferenceSolution = true } = {}) => {
  if (!problem || typeof problem !== "object" || Array.isArray(problem)) {
    throw new Error("Problem entry must be an object.");
  }
  if (Object.hasOwn(problem, "id")) {
    throw new Error(`Problem "${problem.slug || "unknown"}" must not contain an "id" (UUID) field.`);
  }
  if (typeof problem.slug !== "string" || !KEBAB_CASE_RE.test(problem.slug) || UUID_RE.test(problem.slug)) {
    throw new Error(`Invalid slug "${problem.slug}". Must be kebab-case and UUID-free.`);
  }
  if (EXISTING_SLUGS.has(problem.slug)) {
    throw new Error(`Problem "${problem.slug}" duplicates an existing 001_dsa_runner.sql problem and should not be re-included.`);
  }

  for (const field of ["title", "statement"]) {
    if (typeof problem[field] !== "string" || !problem[field].trim()) {
      throw new Error(`Problem "${problem.slug}" is missing non-empty "${field}".`);
    }
  }
  if (!VALID_DIFFICULTIES.has(problem.difficulty)) {
    throw new Error(`Problem "${problem.slug}" has invalid difficulty "${problem.difficulty}".`);
  }
  if (!Array.isArray(problem.topics) || problem.topics.length === 0 || problem.topics.some((t) => typeof t !== "string" || !t.trim())) {
    throw new Error(`Problem "${problem.slug}" must have a non-empty string array "topics".`);
  }
  if (!Array.isArray(problem.constraints) || problem.constraints.length === 0 || problem.constraints.some((c) => typeof c !== "string" || !c.trim())) {
    throw new Error(`Problem "${problem.slug}" must have a non-empty string array "constraints".`);
  }
  if (
    !Array.isArray(problem.examples) ||
    problem.examples.length === 0 ||
    problem.examples.some((ex) => !ex || typeof ex.input !== "string" || typeof ex.output !== "string")
  ) {
    throw new Error(`Problem "${problem.slug}" must have at least one example with string "input" and "output".`);
  }

  if (!problem.starter_code || typeof problem.starter_code !== "object") {
    throw new Error(`Problem "${problem.slug}" is missing "starter_code".`);
  }
  for (const lang of ["javascript", "python"]) {
    const code = problem.starter_code[lang];
    if (typeof code !== "string" || !code.trim()) {
      throw new Error(`Problem "${problem.slug}" is missing starter_code.${lang}.`);
    }
    if (!code.includes("TODO")) {
      throw new Error(`Problem "${problem.slug}" starter_code.${lang} must include a TODO marker.`);
    }
  }
  assertNoLeakedSolution(problem);

  if (!Array.isArray(problem.test_cases) || problem.test_cases.length < 5 || problem.test_cases.length > 8 || problem.test_cases.length > MAX_CASES) {
    throw new Error(`Problem "${problem.slug}" must have 5 to 8 test_cases (found ${Array.isArray(problem.test_cases) ? problem.test_cases.length : 0}).`);
  }
  for (const [idx, tc] of problem.test_cases.entries()) {
    if (!tc || typeof tc.input !== "string" || typeof tc.expected_output !== "string") {
      throw new Error(`Problem "${problem.slug}" test_case #${idx + 1} must have string "input" and "expected_output".`);
    }
    if (Buffer.byteLength(tc.input, "utf8") > MAX_INPUT_BYTES) {
      throw new Error(`Problem "${problem.slug}" test_case #${idx + 1} input exceeds 16 KB.`);
    }
    if (Buffer.byteLength(tc.expected_output, "utf8") > MAX_OUTPUT_BYTES) {
      throw new Error(`Problem "${problem.slug}" test_case #${idx + 1} expected_output exceeds 16 KB.`);
    }
  }

  if (problem.time_limit_ms !== 2000) {
    throw new Error(`Problem "${problem.slug}" time_limit_ms must be 2000.`);
  }
  if (problem.memory_limit_kb !== 131072) {
    throw new Error(`Problem "${problem.slug}" memory_limit_kb must be 131072.`);
  }
  if (problem.is_active !== true) {
    throw new Error(`Problem "${problem.slug}" is_active must be true.`);
  }

  if (requireReferenceSolution && (typeof problem.reference_solution !== "string" || !problem.reference_solution.trim())) {
    throw new Error(`Problem "${problem.slug}" is missing non-empty "reference_solution".`);
  }
};

const loadProblemBatches = (targetFiles = null, options = {}) => {
  if (!fs.existsSync(PROBLEMS_DIR)) {
    throw new Error(`Problems directory not found: ${PROBLEMS_DIR}`);
  }
  const files = targetFiles && targetFiles.length > 0
    ? targetFiles
    : fs.readdirSync(PROBLEMS_DIR).filter((name) => name.endsWith(".json")).sort();

  if (files.length === 0) {
    throw new Error(`No JSON problem batch files found in ${PROBLEMS_DIR}`);
  }

  const seenSlugs = new Set();
  const batches = [];

  for (const fileName of files) {
    const filePath = path.resolve(PROBLEMS_DIR, fileName);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Problem batch file not found: ${filePath}`);
    }
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      throw new Error(`Batch file ${fileName} must contain a non-empty JSON array.`);
    }

    for (const problem of parsed) {
      assertValidProblem(problem, options);
      if (seenSlugs.has(problem.slug)) {
        throw new Error(`Duplicate slug "${problem.slug}" found across batch files.`);
      }
      seenSlugs.add(problem.slug);
    }

    batches.push({ fileName, filePath, problems: parsed });
  }

  return batches;
};

const detectPythonCommand = () => {
  for (const candidate of ["python", "py"]) {
    const probe = spawnSync(candidate, ["--version"], { encoding: "utf8" });
    if (!probe.error && probe.status === 0) {
      return candidate;
    }
  }
  throw new Error('Neither "python" nor "py" was found on PATH. Install Python 3 to verify reference solutions.');
};

const verifyBatches = (targetFiles = null) => {
  const pythonCmd = detectPythonCommand();
  const batches = loadProblemBatches(targetFiles, { requireReferenceSolution: true });
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "nexa-dsa-verify-"));

  let totalProblems = 0;
  let totalCases = 0;

  try {
    for (const batch of batches) {
      console.log(`\n=== Verifying ${batch.fileName} (${batch.problems.length} problems) ===`);
      for (const problem of batch.problems) {
        const scriptPath = path.join(tempDir, `${problem.slug}.py`);
        fs.writeFileSync(scriptPath, problem.reference_solution, "utf8");

        for (const [idx, tc] of problem.test_cases.entries()) {
          const run = spawnSync(pythonCmd, [scriptPath], {
            input: tc.input,
            encoding: "utf8",
            timeout: 10000,
            maxBuffer: 1024 * 1024,
          });

          if (run.error) {
            throw new Error(`[FAIL] ${problem.slug} case #${idx + 1}: ${run.error.message}`);
          }
          if (run.status !== 0) {
            throw new Error(`[FAIL] ${problem.slug} case #${idx + 1} exited with ${run.status}: ${run.stderr || ""}`);
          }

          const actual = normalizeOutput(run.stdout);
          const expected = normalizeOutput(tc.expected_output);
          if (actual !== expected) {
            throw new Error(
              `[FAIL] ${problem.slug} case #${idx + 1} mismatch.\nExpected:\n${expected}\nActual:\n${actual}`
            );
          }
          totalCases += 1;
        }

        totalProblems += 1;
        console.log(`  [PASS] ${problem.slug} (${problem.test_cases.length}/${problem.test_cases.length} cases passed)`);
      }
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }

  console.log(`\nVerification succeeded: ${totalProblems} problems, ${totalCases} test cases passed using "${pythonCmd}".`);
  return { totalProblems, totalCases, pythonCmd };
};

if (require.main === module) {
  try {
    const cliFiles = process.argv.slice(2);
    verifyBatches(cliFiles.length > 0 ? cliFiles : null);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

module.exports = {
  PROBLEMS_DIR,
  EXPECTED_BATCH_FILES,
  EXISTING_SLUGS,
  assertNoLeakedSolution,
  assertValidProblem,
  loadProblemBatches,
  detectPythonCommand,
  verifyBatches,
};
