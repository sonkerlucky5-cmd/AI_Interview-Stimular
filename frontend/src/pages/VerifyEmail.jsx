import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import useAuth from "../hooks/useAuth";
import NexaLogo from "../components/NexaLogo";
import { getApiErrorMessage } from "../services/api";

// Deduplicate single-use token verification across React StrictMode double mounts
const verificationPromises = new Map();

export default function VerifyEmail() {
  const [searchParams] = useSearchParams();
  const token = (searchParams.get("token") || "").trim();
  const { isAuthenticated, verifyEmail } = useAuth();
  const [status, setStatus] = useState(token ? "verifying" : "error");
  const [message, setMessage] = useState(
    token ? "Confirming your email address..." : "Missing verification token in link."
  );

  useEffect(() => {
    if (!token) return;
    let active = true;

    let pending = verificationPromises.get(token);
    if (!pending) {
      pending = verifyEmail({ token });
      verificationPromises.set(token, pending);
    }

    (async () => {
      try {
        const res = await pending;
        if (!active) return;
        setStatus("verified");
        setMessage(res?.message || "Your email address has been verified.");
      } catch (error) {
        if (!active) return;
        setStatus("error");
        setMessage(getApiErrorMessage(error, "Unable to verify this email link."));
      }
    })();

    return () => {
      active = false;
    };
  }, [token, verifyEmail]);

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
          textAlign: "center",
        }}
      >
        <Link to="/" aria-label="Home" style={{ display: "inline-block", marginBottom: "1.1rem", textDecoration: "none" }}>
          <NexaLogo variant="full" size={30} />
        </Link>

        <h1 style={{ margin: "0 0 0.65rem", fontSize: "1.6rem", fontWeight: 800, color: "var(--title)" }}>
          {status === "verified"
            ? "Email Verified"
            : status === "verifying"
            ? "Verifying Email..."
            : "Verification Failed"}
        </h1>

        <p
          role="status"
          style={{
            margin: "0 0 1.5rem",
            fontSize: "0.94rem",
            lineHeight: 1.6,
            color:
              status === "verified"
                ? "var(--accent-mint)"
                : status === "error"
                ? "var(--accent-coral)"
                : "var(--text-muted)",
          }}
        >
          {message}
        </p>

        <Link
          to={isAuthenticated ? "/dashboard" : "/login"}
          className="btn btn--primary"
          style={{ borderRadius: "9999px", padding: "0.75rem 1.6rem", textDecoration: "none" }}
        >
          {isAuthenticated ? "Go to Dashboard" : "Continue to Sign In"}
        </Link>
      </div>
    </div>
  );
}
