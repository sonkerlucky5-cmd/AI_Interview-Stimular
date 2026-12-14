import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "react-hot-toast";
import NexaLogo from "../components/NexaLogo";
import { getApiErrorMessage } from "../services/api";
import { resetPasswordRequest } from "../services/authService";

export default function ResetPassword() {
  const [searchParams] = useSearchParams();
  const token = (searchParams.get("token") || "").trim();

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [isComplete, setIsComplete] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage("");

    if (!token) {
      setErrorMessage("Missing reset token in URL. Request a fresh password reset link.");
      return;
    }
    if (!password || password.length < 8) {
      setErrorMessage("Password must be at least 8 characters long.");
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage("Passwords do not match.");
      return;
    }

    setIsSubmitting(true);
    try {
      await resetPasswordRequest({ token, password });
      setIsComplete(true);
      toast.success("Password updated. Existing sessions signed out.");
    } catch (error) {
      const msg = getApiErrorMessage(error, "Unable to reset password.");
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="page page--auth"
      style={{
        minHeight: "calc(100dvh - 80px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "2.5rem 1rem",
      }}
    >
      <div
        className="glass-panel"
        style={{
          width: "min(460px, 100%)",
          padding: "2.25rem 2rem",
          borderRadius: "24px",
          border: "1px solid var(--border-subtle)",
        }}
      >
        <div style={{ marginBottom: "1.5rem" }}>
          <Link to="/" aria-label="Home" style={{ display: "inline-block", marginBottom: "1rem", textDecoration: "none" }}>
            <NexaLogo variant="full" size={30} />
          </Link>
          <h1 style={{ margin: "0 0 0.45rem", fontSize: "1.65rem", fontWeight: 800, color: "var(--title)" }}>
            Set New Password
          </h1>
          <p style={{ margin: 0, color: "var(--text-muted)", fontSize: "0.92rem", lineHeight: 1.55 }}>
            Choose a password of at least 8 characters. Resetting your password signs out older active sessions.
          </p>
        </div>

        {isComplete ? (
          <div style={{ display: "grid", gap: "1.1rem" }}>
            <div
              role="status"
              style={{
                padding: "0.95rem 1.1rem",
                borderRadius: "12px",
                background: "rgba(5, 150, 105, 0.12)",
                border: "1px solid rgba(5, 150, 105, 0.3)",
                color: "var(--accent-mint)",
                fontSize: "0.9rem",
                fontWeight: 600,
              }}
            >
              Your password has been reset successfully.
            </div>
            <Link
              to="/login"
              className="btn btn--primary"
              style={{ width: "100%", textAlign: "center", justifyContent: "center", borderRadius: "9999px" }}
            >
              Sign In With New Password
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: "grid", gap: "1rem" }}>
            <div>
              <label htmlFor="reset-password" style={{ display: "block", fontSize: "0.85rem", fontWeight: 600, color: "var(--title)", marginBottom: "0.35rem" }}>
                New Password (min 8 chars)
              </label>
              <div style={{ position: "relative" }}>
                <input
                  id="reset-password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter new password"
                  autoComplete="new-password"
                  minLength={8}
                  required
                  className="form-input"
                  style={{ paddingRight: "4rem" }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  style={{
                    position: "absolute",
                    right: "0.55rem",
                    top: "50%",
                    transform: "translateY(-50%)",
                    border: "none",
                    background: "transparent",
                    color: "var(--text-muted)",
                    fontSize: "0.78rem",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="reset-confirm-password" style={{ display: "block", fontSize: "0.85rem", fontWeight: 600, color: "var(--title)", marginBottom: "0.35rem" }}>
                Confirm New Password
              </label>
              <input
                id="reset-confirm-password"
                type={showPassword ? "text" : "password"}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter new password"
                autoComplete="new-password"
                required
                className="form-input"
              />
            </div>

            {errorMessage && (
              <div role="alert" style={{ color: "var(--accent-coral)", fontSize: "0.86rem", fontWeight: 600 }}>
                {errorMessage}
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting || !token}
              className="btn btn--primary"
              style={{ width: "100%", padding: "0.85rem 1.4rem", borderRadius: "9999px", fontWeight: 700 }}
            >
              {isSubmitting ? "Updating Password..." : "Reset Password"}
            </button>

            <div style={{ textAlign: "center", fontSize: "0.86rem", marginTop: "0.35rem" }}>
              <Link to="/forgot-password" style={{ color: "var(--text-muted)", textDecoration: "none" }}>
                Need a new reset link?
              </Link>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
