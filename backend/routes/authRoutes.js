const express = require("express");
const {
  deleteAccount,
  forgotPassword,
  getProfile,
  login,
  logout,
  resendVerification,
  resetPassword,
  signup,
  updateProfile,
  verifyEmail,
} = require("../controllers/authController");
const { protect } = require("../middleware/authMiddleware");
const rateLimit = require("../middleware/rateLimitMiddleware");

const router = express.Router();

const forgotIpLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 3,
  prefix: "forgot-ip",
});

const forgotEmailLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 3,
  prefix: "forgot-email",
  keyGenerator: (req) => {
    const email = typeof req.body?.email === "string" ? req.body.email.toLowerCase().trim() : "";
    return email ? `forgot-email:${email}` : null;
  },
});

const resetIpLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  prefix: "reset-ip",
});

const resendUserLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  prefix: "resend-verify",
  keyGenerator: (req) => `resend-verify:${req.user?.id || req.ip || "unknown"}`,
});

router.post("/signup", signup);
router.post("/login", login);
router.post("/logout", logout);
router.post("/forgot-password", forgotIpLimiter, forgotEmailLimiter, forgotPassword);
router.post("/reset-password", resetIpLimiter, resetPassword);
router.post("/verify-email", resetIpLimiter, verifyEmail);
router.post("/resend-verification", protect, resendUserLimiter, resendVerification);
router.get("/profile", protect, getProfile);
router.patch("/profile", protect, updateProfile);
router.delete("/account", protect, deleteAccount);

module.exports = router;
