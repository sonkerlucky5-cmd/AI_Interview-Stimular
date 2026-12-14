const express = require("express");
const {
  getProblemsHandler,
  getProgressHandler,
  getProblemSubmissionsHandler,
  submitCodeHandler,
} = require("../controllers/dsaController");
const { protect } = require("../middleware/authMiddleware");
const rateLimit = require("../middleware/rateLimitMiddleware");

const router = express.Router();

router.get("/problems", getProblemsHandler);
router.get("/progress", protect, rateLimit({ windowMs: 60 * 1000, max: 60, prefix: "dsa-progress" }), getProgressHandler);
router.get("/problems/:id/submissions", protect, rateLimit({ windowMs: 60 * 1000, max: 60, prefix: "dsa-submissions" }), getProblemSubmissionsHandler);
router.post("/submit", protect, rateLimit({ windowMs: 60 * 1000, max: 5, prefix: "dsa-submit" }), submitCodeHandler);

module.exports = router;
