import { Link } from "react-router-dom";

export default function NotFound() {
  return (
    <div
      style={{
        minHeight: "80vh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        textAlign: "center",
        padding: "2rem",
      }}
    >
      <div
        style={{
          fontSize: "6rem",
          fontWeight: 900,
          background: "var(--gradient-primary, linear-gradient(135deg, #00F5B8 0%, #94FF00 100%))",
          WebkitBackgroundClip: "text",
          WebkitTextFillColor: "transparent",
          lineHeight: 1,
          marginBottom: "1rem",
        }}
      >
        404
      </div>

      <h1 style={{ fontSize: "2rem", fontWeight: 800, color: "var(--title)", marginBottom: "0.5rem" }}>
        Page Not Found
      </h1>

      <p style={{ color: "var(--text-muted)", fontSize: "1rem", maxWidth: "450px", marginBottom: "2rem" }}>
        The page you are looking for does not exist or has been relocated.
      </p>

      <Link
        to="/"
        className="btn btn--primary"
        style={{
          padding: "0.9rem 2rem",
          fontSize: "1rem",
        }}
      >
        Return to Home →
      </Link>
    </div>
  );
}
