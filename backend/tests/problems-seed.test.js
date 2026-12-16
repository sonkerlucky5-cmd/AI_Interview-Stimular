const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  PROBLEMS_DIR,
  EXPECTED_BATCH_FILES,
  EXISTING_SLUGS,
  assertValidProblem,
  assertNoLeakedSolution,
  loadProblemBatches,
} = require("../scripts/verify-problems");
const { seedProblems, buildSeedSslOption } = require("../scripts/seed-problems");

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

test("Starter code leak detector rejects reference solutions inside starter_code", () => {
  assert.throws(
    () =>
      assertNoLeakedSolution({
        slug: "leaked-example",
        starter_code: {
          javascript: "function solve(nums) {\n  // TODO\n  const seen = new Map();\n  for (const x of nums) seen.set(x, true);\n  return [];\n}",
          python: "def solve(nums):\n    seen = {}\n    return [seen.get(x) for x in nums]\n",
        },
        reference_solution: "def solve(nums):\n    seen = {}\n    return [seen.get(x) for x in nums]\n",
      }),
    /leaks reference_solution|must only contain a stub/
  );
});

test("Migration 006 replaces leaked starter_code solutions for all 3 seeded 001 problems with TODO stubs", () => {
  const mig006 = fs.readFileSync(
    path.resolve(__dirname, "../migrations/006_dsa_starter_code_cleanup.sql"),
    "utf8"
  );
  const blockRe = /SET starter_code = \$json\$([\s\S]*?)\$json\$::jsonb\s+WHERE slug = '([a-z0-9-]+)';/g;
  const updatedSlugs = [];
  let match;
  while ((match = blockRe.exec(mig006)) !== null) {
    const parsedStarter = JSON.parse(match[1]);
    const slug = match[2];
    updatedSlugs.push(slug);
    assertValidProblem(
      {
        slug: `cleanup-${slug}`,
        title: slug,
        statement: "stub check",
        difficulty: "Easy",
        topics: ["Arrays"],
        constraints: ["n >= 1"],
        examples: [{ input: "1\n", output: "1\n" }],
        starter_code: parsedStarter,
        test_cases: Array.from({ length: 5 }, () => ({ input: "1\n", expected_output: "1\n" })),
        time_limit_ms: 2000,
        memory_limit_kb: 131072,
        is_active: true,
        reference_solution: "print(1)\n",
      },
      { requireReferenceSolution: false }
    );
    assert.ok(parsedStarter.javascript.includes("TODO"), `${slug} JS starter must contain TODO`);
    assert.ok(parsedStarter.python.includes("TODO"), `${slug} Python starter must contain TODO`);
  }
  assert.deepEqual(updatedSlugs.sort(), ["maximum-subarray", "two-sum", "valid-parentheses"]);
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

test("Seeder refuses production without ALLOW_PRODUCTION_SEED=true", async () => {
  let txCalled = false;
  await assert.rejects(
    () =>
      seedProblems({
        nodeEnv: "production",
        databaseUrl: "postgresql://user:SecretPw@prod.db.example.com:5432/nexa_prod?sslmode=require",
        withTransactionFn: async () => {
          txCalled = true;
        },
      }),
    /Refusing to run seed-problems against production database/
  );
  assert.equal(txCalled, false);
});

test("Seeder requires TLS on DATABASE_URL when ALLOW_PRODUCTION_SEED=true", async () => {
  let txCalled = false;
  const insecureUrls = [
    "postgresql://user:SecretPw@prod.db.example.com:5432/nexa_prod",
    "postgresql://user:SecretPw@prod.db.example.com:5432/nexa_prod?sslmode=disable",
    "postgresql://user:SecretPw@prod.db.example.com:5432/nexa_prod?sslmode=prefer",
    "postgresql://user:SecretPw@prod.db.example.com:5432/nexa_prod?ssl=false",
  ];

  for (const url of insecureUrls) {
    await assert.rejects(
      () =>
        seedProblems({
          nodeEnv: "production",
          allowProductionSeed: "true",
          databaseUrl: url,
          withTransactionFn: async () => {
            txCalled = true;
          },
        }),
      /requires a TLS database URL/
    );
  }

  await assert.rejects(
    () =>
      seedProblems({
        nodeEnv: "production",
        allowProductionSeed: "true",
        databaseUrl: "postgresql://user:SecretPw@prod.db.example.com:5432/nexa_prod?sslmode=require",
        pgSslMode: "disable",
        withTransactionFn: async () => {
          txCalled = true;
        },
      }),
    /PGSSLMODE=disable/
  );

  assert.equal(txCalled, false);
});

test("Seeder builds strict SSL options for production TLS URLs and disables SSL for plain local dev", () => {
  assert.deepEqual(
    buildSeedSslOption("postgresql://user:pw@db.example.com:5432/db?sslmode=require", "production", ""),
    { rejectUnauthorized: true }
  );
  assert.deepEqual(
    buildSeedSslOption("postgresql://user:pw@db.example.com:5432/db?sslmode=verify-full", "development", ""),
    { rejectUnauthorized: true }
  );
  assert.equal(buildSeedSslOption("postgresql://user:pw@localhost:5432/db", "development", ""), false);
  assert.throws(
    () => buildSeedSslOption("postgresql://user:pw@db.example.com:5432/db", "production", ""),
    /requires a TLS database URL/
  );
});

test("Seeder allows production with ALLOW_PRODUCTION_SEED=true and TLS, printing only host and DB name", async () => {
  const logs = [];
  const logger = { log: (msg) => logs.push(String(msg)) };
  let queryCount = 0;

  const sampleBatch = [
    {
      problems: [
        {
          slug: "sample-problem",
          title: "Sample Problem",
          statement: "Sample",
          difficulty: "Easy",
          topics: ["Arrays"],
          constraints: [],
          examples: [],
          starter_code: { javascript: "console.log(1);", python: "print(1)" },
          test_cases: [{ input: "1\n", expected_output: "1\n" }],
          time_limit_ms: 2000,
          memory_limit_kb: 131072,
          is_active: true,
        },
      ],
    },
  ];

  for (const tlsQuery of ["sslmode=require", "sslmode=verify-full", "ssl=true"]) {
    const res = await seedProblems({
      nodeEnv: "production",
      allowProductionSeed: "true",
      databaseUrl: `postgresql://admin:TopSecretPass99!@prod.db.example.com:5432/nexa_prod?${tlsQuery}`,
      loadBatchesFn: () => sampleBatch,
      withTransactionFn: async (cb) => {
        await cb({
          query: async () => {
            queryCount += 1;
            return { rowCount: 1 };
          },
        });
      },
      logger,
    });

    assert.equal(res.inserted, 1);
    assert.deepEqual({ host: res.target.host, database: res.target.database }, {
      host: "prod.db.example.com:5432",
      database: "nexa_prod",
    });
  }

  assert.equal(queryCount, 3);
  const combinedLogs = logs.join("\n");
  assert.ok(combinedLogs.includes("prod.db.example.com:5432"));
  assert.ok(combinedLogs.includes("nexa_prod"));
  assert.equal(combinedLogs.includes("TopSecretPass99!"), false, "Password must never be logged");
  assert.equal(combinedLogs.includes("admin"), false, "Username must never be logged");
});

const run = async () => {
  let passed = 0;
  for (const { name, fn } of tests) {
    await fn();
    passed += 1;
    console.log(`[PASS] ${name}`);
  }
  console.log(`\nproblems-seed.test.js: ${passed}/${tests.length} passed.`);
};

run().catch((error) => {
  console.error("Test failed:", error);
  process.exit(1);
});
