const jwt = require("jsonwebtoken");
const { env } = require("../config/env");
const User = require("../models/User");
const ApiError = require("../utils/ApiError");
const catchAsync = require("../utils/catchAsync");

const extractToken = (req) => {
  if (req.cookies?.[env.COOKIE_NAME]) {
    return req.cookies[env.COOKIE_NAME];
  }

  const authorizationHeader = req.headers.authorization || "";

  if (authorizationHeader.startsWith("Bearer ")) {
    return authorizationHeader.slice(7);
  }

  if (req.query?.token) {
    return req.query.token;
  }

  return null;
};

const protect = catchAsync(async (req, _res, next) => {
  const token = extractToken(req);

  if (!token) {
    throw new ApiError(401, "Authentication required.");
  }

  let decodedToken;

  try {
    decodedToken = jwt.verify(token, env.JWT_SECRET);
  } catch (error) {
    if (error.name === "TokenExpiredError") {
      throw new ApiError(401, "Session expired. Please log in again.");
    }

    throw new ApiError(401, "Invalid authentication token.");
  }

  const user = await User.findById(decodedToken.sub);

  if (!user) {
    throw new ApiError(401, "The user for this token no longer exists.");
  }

  const tokenVersion = Number(decodedToken.tv ?? 1);
  const currentVersion = Number(user.tokenVersion ?? 1);
  if (tokenVersion !== currentVersion) {
    throw new ApiError(401, "Session invalidated due to password change. Please log in again.");
  }

  req.user = user;
  next();
});

const requireAdmin = (req, _res, next) => {
  if (!req.user) {
    return next(new ApiError(401, "Authentication required."));
  }

  if (req.user.role !== "admin") {
    return next(new ApiError(403, "Administrator access required.", "FORBIDDEN_ADMIN_ONLY"));
  }

  return next();
};

module.exports = {
  protect,
  requireAdmin,
};
