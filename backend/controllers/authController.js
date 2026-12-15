const fs = require("fs");
const path = require("path");
const User = require("../models/User");
const ApiError = require("../utils/ApiError");
const catchAsync = require("../utils/catchAsync");
const { clearAuthCookie, sendAuthResponse } = require("../services/tokenService");
const { sendPasswordResetEmail, sendVerificationEmail } = require("../services/emailService");
const { uploadDir } = require("../middleware/uploadMiddleware");

const ALLOWED_FORGOT_FIELDS = new Set(["email"]);
const ALLOWED_RESET_FIELDS = new Set(["token", "password"]);
const ALLOWED_VERIFY_FIELDS = new Set(["token"]);
const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;
const VERIFY_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const sleepMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const assertOnlyAllowedKeys = (body, allowedSet) => {
  const keys = Object.keys(body || {});
  const unexpected = keys.filter((k) => !allowedSet.has(k));
  if (unexpected.length > 0) {
    throw new ApiError(400, `Unexpected fields: ${unexpected.join(", ")}`, "UNEXPECTED_FIELDS");
  }
};

const signup = catchAsync(async (req, res) => {
  const { name = "", email = "", password = "", targetRole = "" } = req.body;

  if (!name.trim() || !email.trim() || !password || password.trim().length === 0) {
    throw new ApiError(400, "Name, email, and password are required.");
  }

  if (password.length < 8) {
    throw new ApiError(400, "Password must be at least 8 characters long.");
  }

  const normalizedEmail = email.toLowerCase().trim();
  const existingUser = await User.findOne({ email: normalizedEmail });

  if (existingUser) {
    throw new ApiError(409, "An account with this email already exists.");
  }

  const user = await User.create({
    name: name.trim(),
    email: normalizedEmail,
    password,
    targetRole,
  });

  // Issue non-blocking verification email cleanly without delaying or breaking signup
  try {
    const { rawToken } = await User.issueAuthToken({
      userId: user.id,
      purpose: "email_verify",
      ttlMs: VERIFY_TOKEN_TTL_MS,
    });
    await sendVerificationEmail({ to: user.email, name: user.name, token: rawToken });
  } catch {
    // Non-fatal: candidate can resend verification later
  }

  return sendAuthResponse(res, 201, "Account created successfully.", user);
});

const login = catchAsync(async (req, res) => {
  const { email = "", password = "" } = req.body;

  if (!email.trim() || !password || password.trim().length === 0) {
    throw new ApiError(400, "Email and password are required.");
  }

  const normalizedEmail = email.toLowerCase().trim();
  const user = await User.findOne({ email: normalizedEmail }).select("+password");

  if (!user) {
    throw new ApiError(401, "Invalid email or password.");
  }

  const isPasswordValid = await user.comparePassword(password);

  if (!isPasswordValid) {
    throw new ApiError(401, "Invalid email or password.");
  }

  return sendAuthResponse(res, 200, "Login successful.", user);
});

const getProfile = catchAsync(async (req, res) => {
  return res.status(200).json({
    success: true,
    message: "Profile fetched successfully.",
    data: {
      user: req.user.toSafeObject(),
    },
  });
});

const logout = catchAsync(async (_req, res) => {
  clearAuthCookie(res);

  return res.status(200).json({
    success: true,
    message: "Logged out successfully.",
  });
});

const updateProfile = catchAsync(async (req, res) => {
  const { name, targetRole, experienceYears, bio } = req.body;
  const user = await User.updateById(req.user.id, {
    name,
    targetRole,
    experienceYears,
    bio,
  });

  return res.status(200).json({
    success: true,
    message: "Profile updated successfully.",
    data: {
      user: user.toSafeObject(),
    },
  });
});

const removeUploadedResumeFiles = async (storageKeys = [], baseUploadDir = uploadDir) => {
  const resolvedBase = path.resolve(baseUploadDir);
  for (const key of storageKeys) {
    if (!key || typeof key !== "string" || key === "builder-generated" || key.startsWith("builder:")) {
      continue;
    }
    if (path.basename(key) !== key) continue;
    const candidatePath = path.resolve(resolvedBase, key);
    if (!candidatePath.startsWith(resolvedBase + path.sep)) continue;
    await fs.promises.unlink(candidatePath).catch(() => {});
  }
};

const createDeleteAccountHandler = ({
  deleteUserAccount = (userId, payload) => User.deleteAccountAndData(userId, payload),
  cleanupFiles = removeUploadedResumeFiles,
} = {}) =>
  catchAsync(async (req, res) => {
    const { confirmationText, currentPassword } = req.body || {};
    const result = await deleteUserAccount(req.user.id, { confirmationText, currentPassword });
    await cleanupFiles(result?.storageKeys || []);
    clearAuthCookie(res);

    return res.status(200).json({
      success: true,
      message: "Your account and all associated data have been permanently deleted.",
    });
  });

const deleteAccount = createDeleteAccountHandler();

const createAuthRecoveryHandlers = ({
  userModel = User,
  sendResetEmail = sendPasswordResetEmail,
  sendVerifyEmail = sendVerificationEmail,
  minResponseMs = 120,
} = {}) => {
  const forgotPasswordHandler = catchAsync(async (req, res) => {
    const startMs = Date.now();
    assertOnlyAllowedKeys(req.body, ALLOWED_FORGOT_FIELDS);
    const rawEmail = typeof req.body?.email === "string" ? req.body.email.toLowerCase().trim() : "";
    if (!rawEmail) {
      throw new ApiError(400, "Email address is required.", "EMAIL_REQUIRED");
    }

    const user = await userModel.findOne({ email: rawEmail });
    if (user) {
      try {
        const { rawToken } = await userModel.issueAuthToken({
          userId: user.id,
          purpose: "password_reset",
          ttlMs: RESET_TOKEN_TTL_MS,
        });
        await sendResetEmail({ to: user.email, name: user.name, token: rawToken });
      } catch {
        // Never leak internal lookup/mail failures on forgot-password response
      }
    } else {
      // Equalize CPU work and minimum response window to prevent email enumeration
      userModel.hashAuthToken(`${rawEmail}:enumeration-pad`);
    }

    const elapsed = Date.now() - startMs;
    if (elapsed < minResponseMs) {
      await sleepMs(minResponseMs - elapsed);
    }

    return res.status(200).json({
      success: true,
      message: "If an account with that email exists, a password reset link has been sent.",
    });
  });

  const resetPasswordHandler = catchAsync(async (req, res) => {
    assertOnlyAllowedKeys(req.body, ALLOWED_RESET_FIELDS);
    const { token, password } = req.body || {};
    await userModel.resetPasswordWithToken({ rawToken: token, newPassword: password });
    clearAuthCookie(res);

    return res.status(200).json({
      success: true,
      message: "Password reset successfully. Please sign in with your new password.",
    });
  });

  const verifyEmailHandler = catchAsync(async (req, res) => {
    assertOnlyAllowedKeys(req.body, ALLOWED_VERIFY_FIELDS);
    const { token } = req.body || {};
    const verifiedUser = await userModel.verifyEmailWithToken({ rawToken: token });

    return res.status(200).json({
      success: true,
      message: "Email address verified successfully.",
      data: {
        verified: true,
        user: verifiedUser && typeof verifiedUser.toSafeObject === "function" ? verifiedUser.toSafeObject() : null,
      },
    });
  });

  const resendVerificationHandler = catchAsync(async (req, res) => {
    if (req.user.emailVerified) {
      return res.status(200).json({
        success: true,
        message: "Your email address is already verified.",
      });
    }

    const { rawToken } = await userModel.issueAuthToken({
      userId: req.user.id,
      purpose: "email_verify",
      ttlMs: VERIFY_TOKEN_TTL_MS,
    });
    await sendVerifyEmail({ to: req.user.email, name: req.user.name, token: rawToken });

    return res.status(200).json({
      success: true,
      message: "Verification email sent.",
    });
  });

  return {
    forgotPasswordHandler,
    resetPasswordHandler,
    verifyEmailHandler,
    resendVerificationHandler,
  };
};

const {
  forgotPasswordHandler: forgotPassword,
  resetPasswordHandler: resetPassword,
  verifyEmailHandler: verifyEmail,
  resendVerificationHandler: resendVerification,
} = createAuthRecoveryHandlers();

module.exports = {
  getProfile,
  login,
  logout,
  signup,
  updateProfile,
  deleteAccount,
  forgotPassword,
  resetPassword,
  verifyEmail,
  resendVerification,
  createDeleteAccountHandler,
  createAuthRecoveryHandlers,
  removeUploadedResumeFiles,
};
