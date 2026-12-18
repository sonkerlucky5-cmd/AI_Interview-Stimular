import { lazy, Suspense, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { toast, Toaster } from "react-hot-toast";
import useAuth from "./hooks/useAuth";
import { getApiErrorMessage } from "./services/api";
import Navbar from "./components/Navbar";
import ScrollToTop from "./components/ScrollToTop";
import ScrollProgress from "./components/ScrollProgress";
import ProtectedRoute from "./components/ProtectedRoute";
import AdminRoute from "./components/AdminRoute";
import Loader from "./components/Loader";
import ChunkErrorBoundary from "./components/ChunkErrorBoundary";
import { AuthProvider } from "./context/AuthContext.jsx";
import { ThemeProvider } from "./context/ThemeContext.jsx";
import useSmoothScroll from "./hooks/useSmoothScroll";

import Login from "./pages/Login";
import Register from "./pages/Register";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";
import VerifyEmail from "./pages/VerifyEmail";
import Profile from "./pages/Profile";
import Legal from "./pages/Legal";
import NotFound from "./pages/NotFound";

const Home = lazy(() => import("./pages/Home"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Dsa = lazy(() => import("./pages/Dsa"));
const Admin = lazy(() => import("./pages/Admin"));
const ResumeManager = lazy(() => import("./pages/ResumeManager"));
const ResumeBuilder = lazy(() => import("./pages/ResumeBuilder"));
const JobDescriptions = lazy(() => import("./pages/JobDescriptions"));
const MatchResults = lazy(() => import("./pages/MatchResults"));
const InterviewSetup = lazy(() => import("./pages/InterviewSetup"));
const InterviewRoom = lazy(() => import("./pages/InterviewRoom"));
const InterviewResult = lazy(() => import("./pages/InterviewResult"));
const InterviewHistory = lazy(() => import("./pages/InterviewHistory"));
const Analytics = lazy(() => import("./pages/Analytics"));
const LearningRoadmap = lazy(() => import("./pages/LearningRoadmap"));

function AppContent() {
  useSmoothScroll();
  const location = useLocation();
  const { user, isAuthenticated, resendVerification } = useAuth();
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [resendingEmail, setResendingEmail] = useState(false);

  const showVerifyBanner =
    isAuthenticated &&
    user &&
    user.emailVerified === false &&
    !bannerDismissed &&
    location.pathname !== "/verify-email";

  const handleResendVerification = async () => {
    setResendingEmail(true);
    try {
      await resendVerification();
      toast.success("Verification email sent. Check your inbox.");
    } catch (error) {
      toast.error(getApiErrorMessage(error, "Could not resend verification email."));
    } finally {
      setResendingEmail(false);
    }
  };

  return (
    <div className="app-shell">
      <ScrollProgress />
      <ScrollToTop />
      <Navbar />

      {showVerifyBanner && (
        <div
          role="status"
          style={{
            background: "var(--bg-surface)",
            borderBottom: "1px solid var(--border-subtle)",
            padding: "0.65rem 1.25rem",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "0.85rem",
            flexWrap: "wrap",
            fontSize: "0.86rem",
            color: "var(--text-primary)",
          }}
        >
          <span>
            Please verify your email address (<strong>{user.email}</strong>) to secure account recovery.
          </span>
          <div style={{ display: "inline-flex", gap: "0.5rem", alignItems: "center" }}>
            <button
              type="button"
              className="btn btn--outline"
              disabled={resendingEmail}
              onClick={handleResendVerification}
              style={{ padding: "0.3rem 0.75rem", fontSize: "0.8rem" }}
            >
              {resendingEmail ? "Sending..." : "Resend verification email"}
            </button>
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => setBannerDismissed(true)}
              aria-label="Dismiss email verification reminder"
              style={{ padding: "0.3rem 0.6rem", fontSize: "0.8rem" }}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <main className="app-main">
        <ChunkErrorBoundary resetKey={location.pathname}>
          <Suspense fallback={<Loader fullscreen label="Loading page..." />}>
            <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/signup" element={<Register />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/verify-email" element={<VerifyEmail />} />
          <Route path="/privacy" element={<Legal section="privacy" />} />
          <Route path="/terms" element={<Legal section="terms" />} />

          <Route element={<ProtectedRoute />}>
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/interview" element={<Navigate to="/interviews/new" replace />} />
            <Route path="/dsa" element={<Dsa />} />
            <Route path="/results" element={<InterviewHistory />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/resumes" element={<ResumeManager />} />
            <Route path="/resume-builder" element={<ResumeBuilder />} />
            <Route path="/jobs" element={<JobDescriptions />} />
            <Route path="/matches" element={<MatchResults />} />
            <Route path="/interviews" element={<InterviewHistory />} />
            <Route path="/interviews/new" element={<InterviewSetup />} />
            <Route path="/interviews/:id" element={<InterviewRoom />} />
            <Route path="/interviews/:id/result" element={<InterviewResult />} />
            <Route path="/analytics" element={<Analytics />} />
            <Route path="/roadmap" element={<LearningRoadmap />} />
          </Route>

          <Route element={<AdminRoute />}>
            <Route path="/admin" element={<Admin />} />
          </Route>

          <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </ChunkErrorBoundary>
      </main>
    </div>
  );
}

function App() {
  return (
    <BrowserRouter>
      <ThemeProvider>
        <AuthProvider>
          <AppContent />
          <Toaster
            position="top-right"
            containerClassName="nexa-toaster"
            containerStyle={{ zIndex: 10000 }}
            toastOptions={{
              style: {
                background: "var(--panel-strong, #0e2823)",
                color: "var(--text-primary, #f5fffc)",
                border: "var(--border-glass)",
                borderRadius: "14px",
                boxShadow: "var(--shadow-glass)",
              },
              error: {
                duration: 5500,
                style: {
                  border: "1px solid var(--accent-coral, #e11d48)",
                },
              },
            }}
          />
        </AuthProvider>
      </ThemeProvider>
    </BrowserRouter>
  );
}

export default App;
