const express = require("express");
const {
  createPlanHandler,
  getPlansHandler,
  getPlanHandler,
  updatePlanHandler,
  deletePlanHandler,
  updatePlanItemHandler,
  addPlanItemHandler,
  deletePlanItemHandler,
  regeneratePlanHandler,
} = require("../controllers/learningPlanController");
const { protect } = require("../middleware/authMiddleware");
const rateLimit = require("../middleware/rateLimitMiddleware");

const router = express.Router();

const perUserKey = (prefix) => (req) => `${prefix}:${req.user?.id || req.ip || "unknown"}`;

const generatePlanLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyGenerator: perUserKey("roadmap-create"),
});

const regeneratePlanLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyGenerator: perUserKey("roadmap-regenerate"),
});

router.use(protect);

router.post("/", generatePlanLimiter, createPlanHandler);
router.get("/", getPlansHandler);
router.get("/:id", getPlanHandler);
router.patch("/:id", updatePlanHandler);
router.delete("/:id", deletePlanHandler);

// Item routes
router.patch("/:id/items/:itemId", updatePlanItemHandler);
router.post("/:id/items", addPlanItemHandler);
router.delete("/:id/items/:itemId", deletePlanItemHandler);

// Plan regeneration
router.post("/:id/regenerate", regeneratePlanLimiter, regeneratePlanHandler);

module.exports = router;
