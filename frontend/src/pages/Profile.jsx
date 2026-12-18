import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-hot-toast";
import useAuth from "../hooks/useAuth";
import { getApiErrorMessage } from "../services/api";

export default function Profile() {
  const navigate = useNavigate();
  const { user, updateProfile, deleteAccount, resendVerification } = useAuth();
  const [draft, setDraft] = useState({});
  const profile = {
    name: draft.name ?? user?.name ?? "",
    email: user?.email ?? "",
    targetRole: draft.targetRole ?? user?.targetRole ?? "",
    experienceYears: draft.experienceYears ?? user?.experienceYears ?? "",
    bio: draft.bio ?? user?.bio ?? "",
  };
  const [isSaving, setIsSaving] = useState(false);
  const [isResendingVerify, setIsResendingVerify] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);

  const handleSave = async (e) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      await updateProfile({
        name: profile.name,
        targetRole: profile.targetRole,
        experienceYears: profile.experienceYears === "" ? null : profile.experienceYears,
        bio: profile.bio,
      });
      setDraft({});
      toast.success("Profile updated successfully!");
    } catch (error) {
      toast.error(getApiErrorMessage(error, "Unable to save profile."));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteAccount = async (e) => {
    e.preventDefault();
    if (deleteConfirmText !== "DELETE" || !deletePassword) {
      toast.error('Enter "DELETE" and your current password to confirm.');
      return;
    }

    setIsDeleting(true);
    try {
      await deleteAccount({
        confirmationText: deleteConfirmText,
        currentPassword: deletePassword,
      });
      toast.success("Your account and all data have been permanently deleted.");
      navigate("/", { replace: true });
    } catch (error) {
      toast.error(getApiErrorMessage(error, "Failed to delete account."));
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="page" style={{ maxWidth: "800px", margin: "0 auto", padding: "clamp(1.25rem, 3vw, 2.5rem) clamp(0.85rem, 3vw, 1.5rem) 4rem" }}>
      <div style={{ marginBottom: "2.5rem" }}>
        <span
          style={{
            fontSize: "0.78rem",
            textTransform: "uppercase",
            letterSpacing: "0.15em",
            color: "var(--accent-mint)",
            fontWeight: 700,
          }}
        >
          Candidate Workspace
        </span>
        <h1 style={{ fontSize: "clamp(2rem, 3.5vw, 2.8rem)", fontWeight: 800, margin: "0.4rem 0", color: "var(--title)" }}>
          Candidate Profile & Settings
        </h1>
        <p style={{ color: "var(--text-muted)", fontSize: "0.95rem", margin: 0 }}>
          Manage your personal information and target role. Answers and interview records stay private to your account.
        </p>
      </div>

      <div
        className="glass-panel"
        style={{
          padding: "clamp(1.15rem, 3.2vw, 2.5rem) clamp(1rem, 3vw, 2rem)",
          borderRadius: "24px",
          border: "1px solid var(--border-subtle, rgba(255, 255, 255, 0.12))",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "1.5rem",
            paddingBottom: "2rem",
            borderBottom: "1px solid var(--border-subtle, rgba(255, 255, 255, 0.08))",
            marginBottom: "2rem",
            flexWrap: "wrap",
          }}
        >
          <div
            style={{
              width: "74px",
              height: "74px",
              borderRadius: "50%",
              background: "linear-gradient(135deg, #62F5A0, #25E27B)",
              display: "grid",
              placeItems: "center",
              fontSize: "1.8rem",
              fontWeight: 800,
              color: "#050907",
              boxShadow: "0 0 25px rgba(98, 245, 160, 0.4)",
            }}
          >
            {profile.name[0]?.toUpperCase() || "U"}
          </div>

          <div>
            <h2 style={{ fontSize: "1.3rem", fontWeight: 800, color: "var(--title)", margin: 0 }}>
              {profile.name || "Candidate"}
            </h2>
            <span style={{ fontSize: "0.85rem", color: "var(--accent-mint)", fontWeight: 600 }}>
              {profile.targetRole || "No target role set"}
            </span>
            <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginTop: "0.2rem", display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
              <span>{profile.email}</span>
              <span
                style={{
                  padding: "0.14rem 0.55rem",
                  borderRadius: "9999px",
                  fontSize: "0.72rem",
                  fontWeight: 700,
                  background: user?.emailVerified ? "rgba(5, 150, 105, 0.14)" : "rgba(245, 158, 11, 0.14)",
                  color: user?.emailVerified ? "var(--accent-mint)" : "var(--accent-amber)",
                }}
              >
                {user?.emailVerified ? "Verified" : "Unverified"}
              </span>
              {user && !user.emailVerified && (
                <button
                  type="button"
                  className="btn btn--outline"
                  disabled={isResendingVerify}
                  onClick={async () => {
                    setIsResendingVerify(true);
                    try {
                      await resendVerification();
                      toast.success("Verification email sent.");
                    } catch (err) {
                      toast.error(getApiErrorMessage(err, "Failed to resend verification email."));
                    } finally {
                      setIsResendingVerify(false);
                    }
                  }}
                  style={{ padding: "0.18rem 0.65rem", fontSize: "0.74rem" }}
                >
                  {isResendingVerify ? "Sending..." : "Resend verification"}
                </button>
              )}
            </div>
          </div>
        </div>

        <form onSubmit={handleSave} style={{ display: "grid", gap: "1.5rem", minWidth: 0 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(240px, 100%), 1fr))", gap: "1.2rem" }}>
            <div style={{ minWidth: 0 }}>
              <label htmlFor="profile-name" style={{ display: "block", fontSize: "0.85rem", fontWeight: 600, color: "var(--title)", marginBottom: "0.4rem" }}>
                Full Name
              </label>
              <input
                id="profile-name"
                type="text"
                value={profile.name}
                onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
                required
                style={{
                  width: "100%",
                  minWidth: 0,
                  maxWidth: "100%",
                  boxSizing: "border-box",
                  padding: "0.85rem 1rem",
                  borderRadius: "12px",
                  background: "var(--surface-subtle, rgba(255, 255, 255, 0.05))",
                  border: "1px solid var(--border-subtle, rgba(255, 255, 255, 0.12))",
                  color: "var(--text-primary)",
                  fontSize: "0.95rem",
                  outline: "none",
                }}
              />
            </div>

            <div style={{ minWidth: 0 }}>
              <label htmlFor="profile-email" style={{ display: "block", fontSize: "0.85rem", fontWeight: 600, color: "var(--title)", marginBottom: "0.4rem" }}>
                Email Address
              </label>
              <input
                id="profile-email"
                type="email"
                value={profile.email}
                readOnly
                style={{
                  width: "100%",
                  minWidth: 0,
                  maxWidth: "100%",
                  boxSizing: "border-box",
                  padding: "0.85rem 1rem",
                  borderRadius: "12px",
                  background: "var(--surface-subtle, rgba(255, 255, 255, 0.03))",
                  border: "1px solid var(--border-subtle, rgba(255, 255, 255, 0.08))",
                  color: "var(--text-muted)",
                  fontSize: "0.95rem",
                  outline: "none",
                }}
              />
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(240px, 100%), 1fr))", gap: "1.2rem" }}>
            <div style={{ minWidth: 0 }}>
              <label htmlFor="profile-role" style={{ display: "block", fontSize: "0.85rem", fontWeight: 600, color: "var(--title)", marginBottom: "0.4rem" }}>
                Target Role Track
              </label>
              <input
                id="profile-role"
                type="text"
                value={profile.targetRole}
                onChange={(e) => setDraft((prev) => ({ ...prev, targetRole: e.target.value }))}
                placeholder="e.g. Frontend Engineer"
                style={{
                  width: "100%",
                  minWidth: 0,
                  maxWidth: "100%",
                  boxSizing: "border-box",
                  padding: "0.85rem 1rem",
                  borderRadius: "12px",
                  background: "var(--surface-subtle, rgba(255, 255, 255, 0.05))",
                  border: "1px solid var(--border-subtle, rgba(255, 255, 255, 0.12))",
                  color: "var(--text-primary)",
                  fontSize: "0.95rem",
                  outline: "none",
                }}
              />
            </div>

            <div style={{ minWidth: 0 }}>
              <label htmlFor="profile-experience" style={{ display: "block", fontSize: "0.85rem", fontWeight: 600, color: "var(--title)", marginBottom: "0.4rem" }}>
                Years of Experience
              </label>
              <input
                id="profile-experience"
                type="number"
                min="0"
                max="50"
                value={profile.experienceYears}
                onChange={(e) => setDraft((prev) => ({ ...prev, experienceYears: e.target.value }))}
                style={{
                  width: "100%",
                  minWidth: 0,
                  maxWidth: "100%",
                  boxSizing: "border-box",
                  padding: "0.85rem 1rem",
                  borderRadius: "12px",
                  background: "var(--surface-subtle, rgba(255, 255, 255, 0.05))",
                  border: "1px solid var(--border-subtle, rgba(255, 255, 255, 0.12))",
                  color: "var(--text-primary)",
                  fontSize: "0.95rem",
                  outline: "none",
                }}
              />
            </div>
          </div>

          <div style={{ minWidth: 0 }}>
            <label htmlFor="profile-bio" style={{ display: "block", fontSize: "0.85rem", fontWeight: 600, color: "var(--title)", marginBottom: "0.4rem" }}>
              Short Bio / Goals
            </label>
            <textarea
              id="profile-bio"
              rows="3"
              value={profile.bio}
              onChange={(e) => setDraft((prev) => ({ ...prev, bio: e.target.value }))}
              style={{
                width: "100%",
                minWidth: 0,
                maxWidth: "100%",
                boxSizing: "border-box",
                padding: "0.85rem 1rem",
                borderRadius: "12px",
                background: "var(--surface-subtle, rgba(255, 255, 255, 0.05))",
                border: "1px solid var(--border-subtle, rgba(255, 255, 255, 0.12))",
                color: "var(--text-primary)",
                fontSize: "0.95rem",
                outline: "none",
                resize: "vertical",
              }}
            />
          </div>

          <button
            type="submit"
            disabled={isSaving}
            style={{
              padding: "0.95rem 2.2rem",
              borderRadius: "9999px",
              background: "var(--accent-mint)",
              border: "none",
              color: "var(--btn-primary-text, #050907)",
              fontWeight: 800,
              fontSize: "1rem",
              cursor: isSaving ? "wait" : "pointer",
              justifySelf: "start",
              opacity: isSaving ? 0.75 : 1,
              boxShadow: "0 0 25px rgba(98, 245, 160, 0.3)",
              transition: "all 0.25s ease",
            }}
          >
            {isSaving ? "Saving…" : "Save Profile Changes ↗"}
          </button>
        </form>
      </div>

      {/* Danger Zone: Delete Account & All Data */}
      <div
        className="glass-panel"
        style={{
          marginTop: "2rem",
          padding: "clamp(1.15rem, 3vw, 2rem)",
          borderRadius: "24px",
          border: "1px solid rgba(225, 29, 72, 0.3)",
        }}
      >
        <span
          style={{
            fontSize: "0.75rem",
            textTransform: "uppercase",
            letterSpacing: "0.14em",
            color: "var(--accent-coral)",
            fontWeight: 800,
          }}
        >
          Danger Zone
        </span>
        <h2 style={{ fontSize: "1.25rem", fontWeight: 800, margin: "0.35rem 0 0.5rem", color: "var(--title)" }}>
          Delete Account &amp; Data
        </h2>
        <p style={{ color: "var(--text-muted)", fontSize: "0.9rem", lineHeight: 1.6, margin: "0 0 1.25rem" }}>
          Permanently remove your account along with all uploaded resume files, Resume Builder documents, job descriptions,
          mock interviews, answers, evaluations, reports, learning plans, DSA submissions, and usage events. This cannot be undone.
        </p>

        {!showDeleteConfirm ? (
          <button
            type="button"
            className="btn btn--danger"
            onClick={() => setShowDeleteConfirm(true)}
            style={{
              padding: "0.75rem 1.4rem",
              borderRadius: "9999px",
              fontWeight: 700,
              maxWidth: "100%",
              whiteSpace: "normal",
              textAlign: "center",
              justifyContent: "center",
            }}
          >
            Delete my account and all data
          </button>
        ) : (
          <form onSubmit={handleDeleteAccount} style={{ display: "grid", gap: "1rem", maxWidth: "460px" }}>
            <div>
              <label
                htmlFor="delete-confirm-word"
                style={{ display: "block", fontSize: "0.84rem", fontWeight: 700, color: "var(--title)", marginBottom: "0.35rem" }}
              >
                Type <code>DELETE</code> to confirm
              </label>
              <input
                id="delete-confirm-word"
                type="text"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder="DELETE"
                autoComplete="off"
                required
                className="form-input"
              />
            </div>

            <div>
              <label
                htmlFor="delete-current-password"
                style={{ display: "block", fontSize: "0.84rem", fontWeight: 700, color: "var(--title)", marginBottom: "0.35rem" }}
              >
                Current Password
              </label>
              <input
                id="delete-current-password"
                type="password"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                placeholder="Enter your current password"
                autoComplete="current-password"
                required
                className="form-input"
              />
            </div>

            <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
              <button
                type="submit"
                className="btn btn--danger"
                disabled={isDeleting || deleteConfirmText !== "DELETE" || !deletePassword}
                style={{
                  padding: "0.75rem 1.4rem",
                  borderRadius: "9999px",
                  fontWeight: 700,
                  opacity: isDeleting || deleteConfirmText !== "DELETE" || !deletePassword ? 0.55 : 1,
                }}
              >
                {isDeleting ? "Deleting..." : "Confirm Permanent Deletion"}
              </button>
              <button
                type="button"
                className="btn btn--outline"
                disabled={isDeleting}
                onClick={() => {
                  setShowDeleteConfirm(false);
                  setDeleteConfirmText("");
                  setDeletePassword("");
                }}
                style={{
                  padding: "0.75rem 1.2rem",
                  borderRadius: "9999px",
                  fontWeight: 600,
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
