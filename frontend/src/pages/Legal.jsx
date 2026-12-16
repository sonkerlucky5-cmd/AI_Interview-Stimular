import { Link } from "react-router-dom";
import Footer from "../components/Footer";

export default function Legal({ section = "privacy" }) {
  const isPrivacy = section !== "terms";

  return (
    <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      <div style={{ flex: 1, maxWidth: "860px", width: "100%", margin: "0 auto", padding: "3.5rem 1.5rem 5rem" }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.75rem" }}>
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
          <span
            style={{
              fontSize: "0.75rem",
              padding: "0.2rem 0.65rem",
              borderRadius: "999px",
              border: "1px solid var(--border-subtle, rgba(255, 255, 255, 0.2))",
              color: "var(--text-muted)",
              fontWeight: 600,
            }}
          >
            Draft — needs review
          </span>
        </div>
        <h1 style={{ fontSize: "clamp(2rem, 3.5vw, 2.75rem)", fontWeight: 800, color: "var(--title)", margin: "0.45rem 0 0.75rem" }}>
          {isPrivacy ? "Privacy Policy (Draft)" : "Terms of Service (Draft)"}
        </h1>
        <p style={{ color: "var(--text-muted)", fontSize: "0.95rem", marginBottom: "2rem" }}>
          {isPrivacy
            ? "Draft disclosure (needs review) explaining how NEXA AI collects, processes, shares with external providers, and deletes your data."
            : "Draft usage rules (needs review), AI evaluation disclaimers, and code submission guidelines for NEXA AI."}
        </p>

        <div className="glass-panel" style={{ padding: "2rem", borderRadius: "20px", display: "grid", gap: "1.35rem" }}>
          {isPrivacy ? (
            <>
              <section>
                <h2 style={{ fontSize: "1.1rem", color: "var(--title)", margin: "0 0 0.45rem" }}>1. Account &amp; Workspace Data</h2>
                <p style={{ color: "var(--text-muted)", margin: 0, lineHeight: 1.65 }}>
                  Account authentication uses hashed passwords and HTTP-only session cookies. When you upload a PDF or DOCX resume,
                  its extracted plain text and skill metadata are stored in PostgreSQL, and the original uploaded file is deleted
                  from server disk immediately after extraction (nothing reads the original file back). Resume Builder drafts, job
                  descriptions, interview answers, evaluations, learning plans, and DSA code submissions stay scoped strictly to your account.
                </p>
              </section>
              <section>
                <h2 style={{ fontSize: "1.1rem", color: "var(--title)", margin: "0 0 0.45rem" }}>2. External Processors (Gemini, Judge0, Resend) &amp; Voice</h2>
                <p style={{ color: "var(--text-muted)", margin: 0, lineHeight: 1.65 }}>
                  Browser speech dictation transcribes locally via WebSpeech API; raw audio files are never uploaded or stored
                  on our servers. When AI features run (interview question generation, answer evaluation, learning roadmaps,
                  or Resume Builder bullet improvements and imports), Google Gemini receives your resume text, job
                  descriptions, and interview questions/answers. When DSA code execution is enabled, RapidAPI/Judge0 receives your
                  submitted source code and test inputs/outputs. When transactional email is configured, Resend receives your email
                  address and display name to send verification and password-reset links.
                </p>
              </section>
              <section>
                <h2 style={{ fontSize: "1.1rem", color: "var(--title)", margin: "0 0 0.45rem" }}>3. Usage Telemetry &amp; Complete Account Deletion</h2>
                <p style={{ color: "var(--text-muted)", margin: 0, lineHeight: 1.65 }}>
                  Feature usage telemetry rows (<code>ai_usage_events</code>) are linked to your user account until account deletion (they are
                  not anonymous) so monthly quotas can be enforced accurately. You may permanently delete your account, usage
                  telemetry rows, auth tokens, and all workspace records (plus any residual temporary files) at any time from{" "}
                  <Link to="/profile" style={{ color: "var(--accent-mint)", fontWeight: 600 }}>Profile &amp; Settings</Link>.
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
