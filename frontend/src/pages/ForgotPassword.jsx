import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "react-hot-toast";
import NexaLogo from "../components/NexaLogo";
import { getApiErrorMessage } from "../services/api";
import { forgotPasswordRequest } from "../services/authService";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedMessage, setSubmittedMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage("");
    setSubmittedMessage("");
    setIsSubmitting(true);
    try {
      const res = await forgotPasswordRequest({ email: email.trim() });
      const msg =
        res?.message ||
        "If an account with that email exists, a password reset link has been sent.";
      setSubmittedMessage(msg);
      toast.success("Reset request processed.");
    } catch (error) {
      const msg = getApiErrorMessage(error, "Unable to process password reset right now.");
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
            Forgot Password
          </h1>
          <p style={{ margin: 0, color: "var(--text-muted)", fontSize: "0.92rem", lineHeight: 1.55 }}>
            Enter your account email and we will send you a single-use reset link valid for 30 minutes.
          </p>
        </div>

        <form onSubmit={handleSubmit} style={{ display: "grid", gap: "1rem" }}>
          <div>
            <label htmlFor="forgot-email" style={{ display: "block", fontSize: "0.85rem", fontWeight: 600, color: "var(--title)", marginBottom: "0.35rem" }}>
              Email address
            </label>
            <input
              id="forgot-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
              required
              className="form-input"
            />
          </div>

          {errorMessage && (
            <div role="alert" style={{ color: "var(--accent-coral)", fontSize: "0.86rem", fontWeight: 600 }}>
              {errorMessage}
            </div>
          )}

          {submittedMessage && (
            <div
              role="status"
              style={{
                padding: "0.85rem 1rem",
                borderRadius: "12px",
                background: "rgba(5, 150, 105, 0.12)",
                border: "1px solid rgba(5, 150, 105, 0.3)",
                color: "var(--accent-mint)",
                fontSize: "0.88rem",
                lineHeight: 1.5,
              }}
            >
              {submittedMessage}
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="btn btn--primary"
            style={{ width: "100%", padding: "0.85rem 1.4rem", borderRadius: "9999px", fontWeight: 700 }}
          >
            {isSubmitting ? "Sending link..." : "Send Reset Link"}
          </button>
        </form>

        <div style={{ marginTop: "1.35rem", textAlign: "center", fontSize: "0.88rem" }}>
          <Link to="/login" style={{ color: "var(--accent-mint)", fontWeight: 600, textDecoration: "none" }}>
            Back to Sign In
          </Link>
        </div>
      </div>
    </div>
  );
}
