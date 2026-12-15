const cors = require("cors");
const cookieParser = require("cookie-parser");
const express = require("express");
const helmet = require("helmet");
const morgan = require("morgan");
const connectDB = require("./config/db");
const { env, validateEnv, normalizeSingleOrigin } = require("./config/env");
const ApiError = require("./utils/ApiError");
const requestIdMiddleware = require("./middleware/requestIdMiddleware");
const rateLimit = require("./middleware/rateLimitMiddleware");
const { originCheckMiddleware } = require("./middleware/originCheckMiddleware");
const { errorHandler, notFound } = require("./middleware/errorMiddleware");
const authRoutes = require("./routes/authRoutes");
const resumeRoutes = require("./routes/resumeRoutes");
const resumeBuilderRoutes = require("./routes/resumeBuilderRoutes");
const jobDescriptionRoutes = require("./routes/jobDescriptionRoutes");
const resumeMatchRoutes = require("./routes/resumeMatchRoutes");
const interviewRoutes = require("./routes/interviewRoutes");
const analyticsRoutes = require("./routes/analyticsRoutes");
const adminRoutes = require("./routes/adminRoutes");
const reportRoutes = require("./routes/reportRoutes");
const learningPlanRoutes = require("./routes/learningPlanRoutes");
const dsaRoutes = require("./routes/dsaRoutes");

const app = express();

const corsOptions = {
  origin(origin, callback) {
    if (!origin) {
      return callback(null, true);
    }
    const allowedOrigins = (env.CLIENT_URLS || []).map((item) => normalizeSingleOrigin(item)).filter(Boolean);
    const normalizedOrigin = normalizeSingleOrigin(origin);
    if (normalizedOrigin && allowedOrigins.includes(normalizedOrigin)) {
      return callback(null, true);
    }

    return callback(new ApiError(403, "This origin is not allowed to access the API.", "CORS_ORIGIN_DENIED"));
  },
  credentials: true,
};

const buildHelmetMiddleware = (config = env) => {
  const clientOrigins = (config.CLIENT_URLS || []).filter(Boolean);
  return helmet({
    // Enforce Helmet's non-CSP headers while starting CSP in report-only mode so Vite bundles,
    // Google Fonts, Three.js WebGL shaders/canvases, and printable HTML reports are not broken.
    crossOriginResourcePolicy: { policy: "cross-origin" },
    crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: "strict-origin-when-cross-origin" },
    contentSecurityPolicy: {
      reportOnly: true,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", "data:", "https://fonts.gstatic.com"],
        imgSrc: ["'self'", "data:", "blob:", "https:"],
        connectSrc: ["'self'", ...clientOrigins, "https://fonts.googleapis.com", "https://fonts.gstatic.com"],
        workerSrc: ["'self'", "blob:"],
        objectSrc: ["'none'"],
        frameAncestors: ["'self'"],
      },
    },
  });
};

app.set("trust proxy", 1);
app.use(requestIdMiddleware);
app.use(buildHelmetMiddleware());
app.use(rateLimit({ windowMs: 15 * 60 * 1000, max: 300, prefix: "api" }));
app.use(cors(corsOptions));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(originCheckMiddleware);

if (env.NODE_ENV !== "test") {
  app.use(morgan("dev"));
}

app.get("/api/health", async (_req, res) => {
  try {
    await connectDB.pool.query("SELECT 1");
    return res.status(200).json({
      success: true,
      message: "Real AI Interview Simulator API is running.",
      database: "connected",
    });
  } catch {
    return res.status(503).json({
      success: false,
      message: "Database health check failed.",
      database: "disconnected",
    });
  }
});

app.use(
  "/api/auth",
  rateLimit({ windowMs: 15 * 60 * 1000, max: 40, prefix: "auth" }),
  authRoutes
);
app.use("/api/resumes", resumeRoutes);
app.use("/api/resume-builder", resumeBuilderRoutes);
app.use("/api/job-descriptions", jobDescriptionRoutes);
app.use("/api/resume-matches", resumeMatchRoutes);
app.use("/api/interviews", interviewRoutes);
app.use("/api/interviews", reportRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/learning-plans", learningPlanRoutes);
app.use("/api/dsa", dsaRoutes);
app.use(notFound);
app.use(errorHandler);

const createShutdownHandler = ({
  server,
  pool = connectDB.pool,
  exit = process.exit,
  timeoutMs = 10000,
} = {}) => {
  let shuttingDown = false;
  return async () => {
    if (shuttingDown) return;
    shuttingDown = true;

    const timer = setTimeout(() => {
      exit(1);
    }, timeoutMs);
    if (typeof timer.unref === "function") timer.unref();

    try {
      if (server && typeof server.close === "function") {
        await new Promise((resolve) => server.close(resolve));
      }
      if (pool && typeof pool.end === "function") {
        await pool.end();
      }
      clearTimeout(timer);
      exit(0);
    } catch {
      clearTimeout(timer);
      exit(1);
    }
  };
};

const startServer = async () => {
  try {
    validateEnv();
    await connectDB();

    const server = app.listen(env.PORT, () => {
      console.log(`Server running on port ${env.PORT}`);
    });
    const shutdown = createShutdownHandler({ server, pool: connectDB.pool });
    process.once("SIGTERM", shutdown);
    return server;
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
};

if (require.main === module) {
  startServer();
}

app.buildHelmetMiddleware = buildHelmetMiddleware;
app.createShutdownHandler = createShutdownHandler;
module.exports = app;
