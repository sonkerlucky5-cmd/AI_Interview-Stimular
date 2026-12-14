import { Link } from "react-router-dom";
import Footer from "../components/Footer";

export default function Legal({ section = "privacy" }) {
  const isPrivacy = section !== "terms";

  return (
    <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      <div style={{ flex: 1, maxWidth: "860px", width: "100%", margin: "0 auto", padding: "3.5rem 1.5rem 5rem" }}>
        <span
          style={{
            fontSize: "0.78rem",
            textTransform: "uppercase",
            letterSpacing: "0.14em",
            color: "var(--accent-mint)",
            fontWeight: 700,
          }}
        >
          Platform Documentation
        </span>
        <h1 style={{ fontSize: "clamp(2rem, 3.5vw, 2.75rem)", fontWeight: 800, color: "var(--title)", margin: "0.45rem 0 0.75rem" }}>
          {isPrivacy ? "Privacy Policy" : "Terms of Service"}
        </h1>
        <p style={{ color: "var(--text-muted)", fontSize: "0.95rem", marginBottom: "2rem" }}>
          {isPrivacy
            ? "How NEXA AI collects, stores, and permanently deletes your workspace data."
            : "Usage rules, AI evaluation disclaimers, and code submission guidelines for NEXA AI."}
        </p>

        <div className="glass-panel" style={{ padding: "2rem", borderRadius: "20px", display: "grid", gap: "1.35rem" }}>
          {isPrivacy ? (
            <>
              <section>
                <h2 style={{ fontSize: "1.1rem", color: "var(--title)", margin: "0 0 0.45rem" }}>1. Account &amp; Workspace Data</h2>
                <p style={{ color: "var(--text-muted)", margin: 0, lineHeight: 1.65 }}>
                  Account authentication uses hashed passwords and HTTP-only session cookies. Resumes you upload (PDF/DOCX),
                  Resume Builder drafts, job descriptions, interview answers, evaluations, learning plans, and DSA code
                  submissions stay scoped strictly to your account.
                </p>
              </section>
              <section>
                <h2 style={{ fontSize: "1.1rem", color: "var(--title)", margin: "0 0 0.45rem" }}>2. Voice &amp; AI Processing</h2>
                <p style={{ color: "var(--text-muted)", margin: 0, lineHeight: 1.65 }}>
                  Browser speech dictation transcribes locally via WebSpeech API; raw audio files are never uploaded or stored
                  on our servers. Resume improvement and interview scoring may call the configured Gemini model while counting
                  only anonymous token/feature telemetry events.
                </p>
              </section>
              <section>
                <h2 style={{ fontSize: "1.1rem", color: "var(--title)", margin: "0 0 0.45rem" }}>3. Complete Account Deletion</h2>
                <p style={{ color: "var(--text-muted)", margin: 0, lineHeight: 1.65 }}>
                  You may permanently delete your account and all associated database records plus uploaded resume files at any
                  time from <Link to="/profile" style={{ color: "var(--accent-mint)", fontWeight: 600 }}>Profile &amp; Settings</Link>.
                </p>
              </section>
            </>
          ) : (
            <>
              <section>
                <h2 style={{ fontSize: "1.1rem", color: "var(--title)", margin: "0 0 0.45rem" }}>1. Educational &amp; Practice Purpose</h2>
                <p style={{ color: "var(--text-muted)", margin: 0, lineHeight: 1.65 }}>
                  NEXA AI provides simulated technical interviews, resume ATS heuristics, and coding benchmarks strictly for
                  preparation and self-assessment. Scores do not constitute employment guarantees or formal certification.
                </p>
              </section>
              <section>
                <h2 style={{ fontSize: "1.1rem", color: "var(--title)", margin: "0 0 0.45rem" }}>2. Acceptable Use &amp; Code Execution</h2>
                <p style={{ color: "var(--text-muted)", margin: 0, lineHeight: 1.65 }}>
                  DSA submissions run in an external isolated sandbox when enabled and remain subject to per-user rate limits
                  and time/memory bounds. Attempting to probe sandbox hosts or bypass rate controls is prohibited.
                </p>
              </section>
              <section>
                <h2 style={{ fontSize: "1.1rem", color: "var(--title)", margin: "0 0 0.45rem" }}>3. Plans &amp; Service Availability</h2>
                <p style={{ color: "var(--text-muted)", margin: 0, lineHeight: 1.65 }}>
                  Monthly workspace quotas apply per plan tier. Any future paid subscription billing is processed only upon explicit
                  checkout consent.
                </p>
              </section>
            </>
          )}
        </div>

        <div style={{ display: "flex", gap: "1rem", marginTop: "1.5rem", fontSize: "0.9rem" }}>
          <Link to="/" style={{ color: "var(--accent-mint)", fontWeight: 600 }}>
            Back to Home
          </Link>
          <Link to={isPrivacy ? "/terms" : "/privacy"} style={{ color: "var(--text-muted)" }}>
            {isPrivacy ? "View Terms of Service" : "View Privacy Policy"}
          </Link>
        </div>
      </div>

      <Footer />
    </div>
  );
}
