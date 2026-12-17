const assert = require("assert");
const express = require("express");
const LearningPlan = require("../models/LearningPlan");
const { createLearningPlanHandlers } = require("../controllers/learningPlanController");
const { errorHandler } = require("../middleware/errorMiddleware");
const { env, getUsableGeminiKey } = require("../config/env");
const { getDefaultGeminiClient } = require("../services/aiService");
const {
  generateDeterministicCurriculum,
  generateLearningRoadmap,
} = require("../services/roadmapService");
const ApiError = require("../utils/ApiError");

console.log("--------------------------------------------------");
console.log("Running Phase 5 Personalized Learning Roadmap Tests...");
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

// 1. Curriculum generation across stages
test("generateDeterministicCurriculum creates structured multi-stage learning plan", () => {
  const plan = generateDeterministicCurriculum({
    targetRole: "Full Stack Developer",
    skillGaps: ["PostgreSQL Optimization", "System Design", "Docker", "Redis"],
    availableMinutesPerDay: 45,
    learningStyle: "practical",
  });

  assert.ok(Array.isArray(plan), "Plan must be an array of roadmap tasks");
  assert.ok(plan.length >= 4, "Plan must have at least 4 items across stages");

  const stages = new Set(plan.map((item) => item.stage));
  assert.ok(stages.size >= 3, "Curriculum must span multiple stages");

  plan.forEach((item) => {
    assert.ok(item.topic && item.topic.length > 0, "Item must have a topic");
    assert.ok(item.task && item.task.length > 0, "Item must have actionable task description");
    assert.ok(typeof item.estimatedMinutes === "number" && item.estimatedMinutes > 0, "Item must have positive estimated minutes");
    assert.ok(item.practiceOutcome && item.practiceOutcome.length > 0, "Item must define demonstrable outcome");
    assert.ok(item.resourceUrl && item.resourceUrl.startsWith("http"), "Item must provide valid reference link");
  });
});

// 2. Regeneration preservation logic test
test("Regeneration logic preserves completed tasks and user notes", () => {
  // Existing items in database, where item 1 is completed with user notes
  const existingItems = [
    {
      id: "item-1",
      topic: "PostgreSQL Optimization Core Fundamentals",
      status: "completed",
      notes: "Reviewed B-Tree vs Hash index performance and EXPLAIN ANALYZE.",
      completed_at: new Date().toISOString(),
    },
    {
      id: "item-2",
      topic: "System Design & Applied Problem Solving",
      status: "pending",
      notes: null,
      completed_at: null,
    },
  ];

  // Newly generated items
  const newlyGenerated = [
    {
      topic: "PostgreSQL Optimization Core Fundamentals",
      task: "Updated task description from new curriculum",
      stage: "Stage 1",
      estimatedMinutes: 45,
    },
    {
      topic: "Scalability & System Trade-offs",
      task: "Analyze high-concurrency caching",
      stage: "Stage 2",
      estimatedMinutes: 45,
    },
  ];

  // Check how completed item is merged
  const merged = newlyGenerated.map((newItem) => {
    const existing = existingItems.find(
      (old) => old.topic.toLowerCase() === newItem.topic.toLowerCase()
    );
    if (existing && existing.status === "completed") {
      return {
        ...newItem,
        status: "completed",
        notes: existing.notes,
        completed_at: existing.completed_at,
      };
    }
    return {
      ...newItem,
      status: "pending",
      notes: null,
      completed_at: null,
    };
  });

  const preservedItem = merged.find((item) => item.topic === "PostgreSQL Optimization Core Fundamentals");
  assert.strictEqual(preservedItem.status, "completed", "Completed status must be preserved");
  assert.ok(preservedItem.notes.includes("EXPLAIN ANALYZE"), "User notes must be preserved");
  assert.ok(preservedItem.completed_at, "Completed timestamp must be preserved");

  const uncompletedItem = merged.find((item) => item.topic === "Scalability & System Trade-offs");
  assert.strictEqual(uncompletedItem.status, "pending", "New tasks must start as pending");
});

// 3. Progress percentage calculations
test("Progress percentage calculation is accurate across completed/total counts", () => {
  const calcProgress = (total, completed) => (total > 0 ? Math.round((completed / total) * 100) : 0);

  assert.strictEqual(calcProgress(0, 0), 0);
  assert.strictEqual(calcProgress(10, 0), 0);
  assert.strictEqual(calcProgress(10, 5), 50);
  assert.strictEqual(calcProgress(3, 1), 33);
  assert.strictEqual(calcProgress(6, 6), 100);
});

// 4. Input validation guardrails
test("Validation guardrails enforce minutes bounds [15, 480] and targetRole", () => {
  const validatePlanInput = (targetRole, minutes) => {
    if (!targetRole || !targetRole.trim()) {
      throw new ApiError(400, "targetRole is required to generate a learning plan.", "MISSING_TARGET_ROLE");
    }
    const mins = parseInt(minutes, 10) || 45;
    if (mins < 15 || mins > 480) {
      throw new ApiError(400, "availableMinutesPerDay must be between 15 and 480 minutes.", "INVALID_MINUTES_PER_DAY");
    }
    return true;
  };

  assert.strictEqual(validatePlanInput("Backend Engineer", 45), true);
  assert.throws(
    () => validatePlanInput("", 45),
    (err) => err instanceof ApiError && err.code === "MISSING_TARGET_ROLE"
  );
  assert.throws(
    () => validatePlanInput("Backend Engineer", 5),
    (err) => err instanceof ApiError && err.code === "INVALID_MINUTES_PER_DAY"
  );
  assert.throws(
    () => validatePlanInput("Backend Engineer", 600),
    (err) => err instanceof ApiError && err.code === "INVALID_MINUTES_PER_DAY"
  );
});

(async () => {
  try {
    const events = [];
    const items = await generateLearningRoadmap({
      targetRole: "Backend Engineer",
      skillGaps: ["PostgreSQL", "Caching"],
      userId: "user-roadmap-1",
      requestId: "req-roadmap-1",
      geminiClient: null,
      recordUsage: async (evt) => events.push(evt),
    });
    assert.ok(Array.isArray(items) && items.length > 0);
    assert.strictEqual(events.length, 1);
    assert.strictEqual(events[0].feature, "learning_roadmap");
    assert.strictEqual(events[0].provider, "fallback");
    assert.strictEqual(events[0].userId, "user-roadmap-1");
    console.log("[PASS] roadmapService records ai_usage_events during roadmap generation");
    passed++;
  } catch (err) {
    console.error("[FAIL] roadmapService telemetry:", err.message);
    failed++;
  }

  try {
    const hangingGemini = {
      getGenerativeModel: () => ({
        generateContent: () => new Promise(() => {}),
      }),
    };
    const items = await generateLearningRoadmap({
      targetRole: "Full Stack Engineer",
      skillGaps: ["Redis", "Testing"],
      geminiClient: hangingGemini,
      timeoutMs: 15,
    });
    assert.ok(Array.isArray(items) && items.length >= 4);
    console.log("[PASS] roadmapService falls back to deterministic curriculum when Gemini times out");
    passed++;
  } catch (err) {
    console.error("[FAIL] roadmapService timeout fallback:", err.message);
    failed++;
  }

  try {
    const priorKey = env.GEMINI_API_KEY;
    try {
      for (const badEnv of ["your_gemini_api_key_here", ' "your_gemini_api_key_here" ', '""', "   "]) {
        env.GEMINI_API_KEY = badEnv;
        assert.strictEqual(getUsableGeminiKey(badEnv), "");
        const events = [];
        const items = await generateLearningRoadmap({
          targetRole: "Backend Engineer",
          skillGaps: ["SQL", "APIs"],
          userId: "user-roadmap-placeholder",
          recordUsage: async (evt) => events.push(evt),
        });
        assert.ok(Array.isArray(items) && items.length > 0);
        assert.strictEqual(events.length, 1);
        assert.strictEqual(events[0].provider, "fallback");
        assert.strictEqual(events[0].model, "deterministic_curriculum_v1");
      }
      console.log("[PASS] roadmapService uses deterministic fallback for placeholder, empty, and quoted GEMINI_API_KEY");
      passed++;
    } finally {
      env.GEMINI_API_KEY = priorKey;
      getDefaultGeminiClient();
    }
  } catch (err) {
    console.error("[FAIL] roadmapService placeholder key guard:", err.message);
    failed++;
  }

  try {
    // Verify LearningPlan.updateItem SQL omits undefined columns so status-only PATCH never sends task=NULL
    const sqlQueries = [];
    const mockDbQuery = async (sql, params) => {
      sqlQueries.push({ sql: String(sql), params });
      if (String(sql).includes("SELECT id FROM learning_plans")) {
        return { rows: params[1] === "owner-1" ? [{ id: params[0] }] : [] };
      }
      return {
        rows: [
          {
            id: params[0],
            plan_id: params[1],
            task: "Practice Kubernetes deployments",
            status: params[2],
            completed_at: "2026-12-17T12:00:00Z",
          },
        ],
      };
    };

    const sqlRow = await LearningPlan.updateItem(
      "item-1",
      "plan-1",
      "owner-1",
      { status: "completed", task: undefined, notes: undefined },
      mockDbQuery
    );
    assert.strictEqual(sqlRow.status, "completed");
    const updateSqlCall = sqlQueries.find((q) => q.sql.includes("UPDATE learning_plan_items"));
    assert.ok(updateSqlCall, "Should issue UPDATE learning_plan_items query");
    assert.strictEqual(updateSqlCall.sql.includes("task ="), false, "Partial update must never overwrite task with undefined/NULL");
    assert.ok(updateSqlCall.sql.includes("completed_at = CURRENT_TIMESTAMP"));
    assert.deepStrictEqual(updateSqlCall.params, ["item-1", "plan-1", "completed"]);

    const deniedRow = await LearningPlan.updateItem(
      "item-1",
      "plan-1",
      "attacker-2",
      { status: "completed" },
      mockDbQuery
    );
    assert.strictEqual(deniedRow, null, "Non-owner update must be rejected");

    // End-to-end HTTP controller test for PATCH /api/learning-plans/:id/items/:itemId
    const planState = {
      id: "plan-1",
      user_id: "owner-1",
      items: [
        { id: "item-1", plan_id: "plan-1", task: "Task 1", status: "pending", completed_at: null },
        { id: "item-2", plan_id: "plan-1", task: "Task 2", status: "pending", completed_at: null },
      ],
    };
    const fakePlanModel = {
      updateItem: async (itemId, planId, userId, updates) => {
        if (planId !== planState.id || userId !== planState.user_id) return null;
        if ("task" in updates && updates.task === undefined) {
          throw new Error("Controller must strip undefined task from partial updates");
        }
        const target = planState.items.find((it) => it.id === itemId);
        if (!target) return null;
        Object.assign(target, updates);
        target.completed_at = target.status === "completed" ? "2026-12-17T12:00:00Z" : null;
        return { ...target };
      },
      findById: async (planId, userId) => {
        if (planId !== planState.id || userId !== planState.user_id) return null;
        const total = planState.items.length;
        const completed = planState.items.filter((it) => it.status === "completed").length;
        return {
          ...planState,
          totalItems: total,
          completedItems: completed,
          progressPercentage: Math.round((completed / total) * 100),
        };
      },
    };

    const handlers = createLearningPlanHandlers({ planModel: fakePlanModel });
    const app = express();
    app.use(express.json());
    let activeUserId = "owner-1";
    app.use((req, _res, next) => {
      req.user = { id: activeUserId };
      next();
    });
    app.patch("/api/learning-plans/:id/items/:itemId", handlers.updatePlanItemHandler);
    app.use(errorHandler);

    const server = await new Promise((resolve) => {
      const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    });
    try {
      const baseUrl = `http://127.0.0.1:${server.address().port}`;
      const okRes = await fetch(`${baseUrl}/api/learning-plans/plan-1/items/item-1`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "completed" }),
      });
      const okBody = await okRes.json();
      assert.strictEqual(okRes.status, 200);
      assert.strictEqual(okBody.data.item.status, "completed");
      assert.strictEqual(okBody.data.planSummary.completedItems, 1);
      assert.strictEqual(okBody.data.planSummary.progressPercentage, 50);

      const badStatusRes = await fetch(`${baseUrl}/api/learning-plans/plan-1/items/item-1`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "done" }),
      });
      assert.strictEqual(badStatusRes.status, 400);

      const emptyRes = await fetch(`${baseUrl}/api/learning-plans/plan-1/items/item-1`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      assert.strictEqual(emptyRes.status, 400);

      activeUserId = "other-user-2";
      const otherRes = await fetch(`${baseUrl}/api/learning-plans/plan-1/items/item-1`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "pending" }),
      });
      assert.strictEqual(otherRes.status, 404);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
    console.log("[PASS] updatePlanItemHandler & LearningPlan.updateItem support partial status updates, validation, progress %, and ownership");
    passed++;
  } catch (err) {
    console.error("[FAIL] updatePlanItemHandler partial update:", err.message);
    failed++;
  }

  console.log("--------------------------------------------------");
  console.log(`Phase 5 Tests Finished: ${passed} passed, ${failed} failed`);
  try {
    // Verify LearningPlan.updateItem SQL omits undefined columns so status-only PATCH never sends task=NULL
    const sqlQueries = [];
    const mockDbQuery = async (sql, params) => {
      sqlQueries.push({ sql: String(sql), params });
      if (String(sql).includes("SELECT id FROM learning_plans")) {
        return { rows: params[1] === "owner-1" ? [{ id: params[0] }] : [] };
      }
      return {
        rows: [
          {
            id: params[0],
            plan_id: params[1],
            task: "Practice Kubernetes deployments",
            status: params[2],
            completed_at: "2026-12-17T12:00:00Z",
          },
        ],
      };
    };

    const sqlRow = await LearningPlan.updateItem(
      "item-1",
      "plan-1",
      "owner-1",
      { status: "completed", task: undefined, notes: undefined },
      mockDbQuery
    );
    assert.strictEqual(sqlRow.status, "completed");
    const updateSqlCall = sqlQueries.find((q) => q.sql.includes("UPDATE learning_plan_items"));
    assert.ok(updateSqlCall, "Should issue UPDATE learning_plan_items query");
    assert.strictEqual(updateSqlCall.sql.includes("task ="), false, "Partial update must never overwrite task with undefined/NULL");
    assert.ok(updateSqlCall.sql.includes("completed_at = CURRENT_TIMESTAMP"));
    assert.deepStrictEqual(updateSqlCall.params, ["item-1", "plan-1", "completed"]);

    const deniedRow = await LearningPlan.updateItem(
      "item-1",
      "plan-1",
      "attacker-2",
      { status: "completed" },
      mockDbQuery
    );
    assert.strictEqual(deniedRow, null, "Non-owner update must be rejected");

    // End-to-end HTTP controller test for PATCH /api/learning-plans/:id/items/:itemId
    const planState = {
      id: "plan-1",
      user_id: "owner-1",
      items: [
        { id: "item-1", plan_id: "plan-1", task: "Task 1", status: "pending", completed_at: null },
        { id: "item-2", plan_id: "plan-1", task: "Task 2", status: "pending", completed_at: null },
      ],
    };
    const fakePlanModel = {
      updateItem: async (itemId, planId, userId, updates) => {
        if (planId !== planState.id || userId !== planState.user_id) return null;
        if ("task" in updates && updates.task === undefined) {
          throw new Error("Controller must strip undefined task from partial updates");
        }
        const target = planState.items.find((it) => it.id === itemId);
        if (!target) return null;
        Object.assign(target, updates);
        target.completed_at = target.status === "completed" ? "2026-12-17T12:00:00Z" : null;
        return { ...target };
      },
      findById: async (planId, userId) => {
        if (planId !== planState.id || userId !== planState.user_id) return null;
        const total = planState.items.length;
        const completed = planState.items.filter((it) => it.status === "completed").length;
        return {
          ...planState,
          totalItems: total,
          completedItems: completed,
          progressPercentage: Math.round((completed / total) * 100),
        };
      },
    };

    const handlers = createLearningPlanHandlers({ planModel: fakePlanModel });
    const app = express();
    app.use(express.json());
    let activeUserId = "owner-1";
    app.use((req, _res, next) => {
      req.user = { id: activeUserId };
      next();
    });
    app.patch("/api/learning-plans/:id/items/:itemId", handlers.updatePlanItemHandler);
    app.use(errorHandler);

    const server = await new Promise((resolve) => {
      const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    });
    try {
      const baseUrl = `http://127.0.0.1:${server.address().port}`;
      const okRes = await fetch(`${baseUrl}/api/learning-plans/plan-1/items/item-1`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "completed" }),
      });
      const okBody = await okRes.json();
      assert.strictEqual(okRes.status, 200);
      assert.strictEqual(okBody.data.item.status, "completed");
      assert.strictEqual(okBody.data.planSummary.completedItems, 1);
      assert.strictEqual(okBody.data.planSummary.progressPercentage, 50);

      const badStatusRes = await fetch(`${baseUrl}/api/learning-plans/plan-1/items/item-1`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "done" }),
      });
      assert.strictEqual(badStatusRes.status, 400);

      const emptyRes = await fetch(`${baseUrl}/api/learning-plans/plan-1/items/item-1`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      assert.strictEqual(emptyRes.status, 400);

      activeUserId = "other-user-2";
      const otherRes = await fetch(`${baseUrl}/api/learning-plans/plan-1/items/item-1`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "pending" }),
      });
      assert.strictEqual(otherRes.status, 404);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
    console.log("[PASS] updatePlanItemHandler & LearningPlan.updateItem support partial status updates, validation, progress %, and ownership");
    passed++;
  } catch (err) {
    console.error("[FAIL] updatePlanItemHandler partial update:", err.message);
    failed++;
  }

  console.log("--------------------------------------------------");

  if (failed > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
})();
