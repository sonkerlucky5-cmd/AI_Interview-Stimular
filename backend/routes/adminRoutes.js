const express = require("express");
const { protect, requireAdmin } = require("../middleware/authMiddleware");
const {
  getOverviewHandler,
  listUsersHandler,
  updateUserRoleHandler,
} = require("../controllers/adminController");

const router = express.Router();

router.use(protect, requireAdmin);

router.get("/overview", getOverviewHandler);
router.get("/users", listUsersHandler);
router.patch("/users/:id", updateUserRoleHandler);

module.exports = router;
