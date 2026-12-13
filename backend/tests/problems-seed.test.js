const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  PROBLEMS_DIR,
  EXPECTED_BATCH_FILES,
  EXISTING_SLUGS,
  loadProblemBatches,
} = require("../scripts/verify-problems");

const EXPECTED_NEW_SLUGS = [
  // Batch 1: Arrays / Hashing (excluding existing two-sum, maximum-subarray)
  "contains-duplicate",
  "valid-anagram",
  "product-of-array-except-self",
  "best-time-to-buy-sell-stock",
  "group-anagrams",
  "top-k-frequent-elements",
  "longest-consecutive-sequence",
  "move-zeroes",
  // Batch 2: Two Pointers / Window
  "valid-palindrome",
  "container-with-most-water",
  "three-sum",
  "longest-substring-without-repeating",
  "minimum-size-subarray-sum",
  // Batch 3: Stack / Queue (excluding existing valid-parentheses)
  "daily-temperatures",
  "evaluate-reverse-polish-notation",
  "next-greater-element",
  // Batch 4: Binary Search
  "binary-search",
  "search-in-rotated-sorted-array",
  "find-minimum-in-rotated-sorted-array",
  "koko-eating-bananas",
  "search-insert-position",
  // Batch 5: Linked List & Trees
  "reverse-linked-list",
  "merge-two-sorted-lists",
  "linked-list-cycle",
  "remove-nth-node-from-end",
  "maximum-depth-of-binary-tree",
  "invert-binary-tree",
  "level-order-traversal",
  "validate-bst",
  "lowest-common-ancestor-of-bst",
  // Batch 6: Graphs
  "number-of-islands",
  "flood-fill",
  "rotting-oranges",
  "course-schedule",
  "shortest-path-in-binary-matrix",
  // Batch 7: DP
  "climbing-stairs",
  "house-robber",
  "coin-change",
  "longest-increasing-subsequence",
  "longest-common-subsequence",
  "unique-paths",
  "zero-one-knapsack",
  "edit-distance",
  // Batch 8: Misc
  "merge-intervals",
  "jump-game",
  "trapping-rain-water",
  "median-of-two-sorted-arrays",
];

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test("All 8 expected batch JSON files exist in backend/data/problems", () => {
  const actualFiles = fs.readdirSync(PROBLEMS_DIR).filter((name) => name.endsWith(".json")).sort();
  assert.deepEqual(actualFiles, [...EXPECTED_BATCH_FILES].sort());
});

test("All 47 new problem definitions satisfy schema, size limits, starter code, and unique slug constraints", () => {
  const batches = loadProblemBatches(EXPECTED_BATCH_FILES, { requireReferenceSolution: true });
  const problems = batches.flatMap((b) => b.problems);
  assert.equal(problems.length, 47);
  assert.equal(problems.length + EXISTING_SLUGS.size, 50);

  const slugs = new Set(problems.map((p) => p.slug));
  assert.deepEqual([...slugs].sort(), [...EXPECTED_NEW_SLUGS].sort());
});

test("Public problem list query never selects test_cases or reference_solution", () => {
  const modelSrc = fs.readFileSync(path.resolve(__dirname, "../models/Dsa.js"), "utf8");
  const listSection = modelSrc.slice(modelSrc.indexOf("static async listProblems"), modelSrc.indexOf("static async findProblemById"));
  assert.equal(listSection.includes("test_cases"), false, "listProblems must not expose test_cases");
  assert.equal(listSection.includes("reference_solution"), false, "listProblems must not expose reference_solution");
  assert.equal(listSection.includes("SELECT *"), false, "listProblems must not use SELECT *");
});

test("Seeder omits reference_solution and uses ON CONFLICT (slug) DO NOTHING", () => {
  const seederSrc = fs.readFileSync(path.resolve(__dirname, "../scripts/seed-problems.js"), "utf8");
  assert.match(seederSrc, /ON CONFLICT \(slug\) DO NOTHING/);
  assert.equal(seederSrc.includes("problem.reference_solution"), false);
});

const run = () => {
  let passed = 0;
  for (const { name, fn } of tests) {
    fn();
    passed += 1;
    console.log(`[PASS] ${name}`);
  }
  console.log(`\nproblems-seed.test.js: ${passed}/${tests.length} passed.`);
};

try {
  run();
} catch (error) {
  console.error("Test failed:", error);
  process.exit(1);
}
