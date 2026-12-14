const express = require("express");
const {
  deleteAccount,
  getProfile,
  login,
  logout,
  signup,
  updateProfile,
} = require("../controllers/authController");
const { protect } = require("../middleware/authMiddleware");

const router = express.Router();

router.post("/signup", signup);
router.post("/login", login);
router.post("/logout", logout);
router.get("/profile", protect, getProfile);
router.patch("/profile", protect, updateProfile);
router.delete("/account", protect, deleteAccount);

module.exports = router;
