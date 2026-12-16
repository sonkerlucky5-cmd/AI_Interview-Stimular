import { useEffect, useState } from "react";
import { toast } from "react-hot-toast";
import StatCard from "../components/StatCard";
import Loader from "../components/Loader";
import useAuth from "../hooks/useAuth";
import { getApiErrorMessage } from "../services/api";
import {
  getAdminOverviewRequest,
  getAdminUsersRequest,
  updateAdminUserRoleRequest,
} from "../services/adminService";

const PAGE_LIMIT = 20;

export default function Admin() {
  const { user: currentUser } = useAuth();
  const [overview, setOverview] = useState(null);
  const [usersData, setUsersData] = useState({ users: [], total: 0, page: 1, totalPages: 1 });
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [updatingId, setUpdatingId] = useState(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [ov, usr] = await Promise.all([
          getAdminOverviewRequest(),
          getAdminUsersRequest({ page: 1, limit: PAGE_LIMIT }),
        ]);
        if (!active) return;
        setOverview(ov);
        setUsersData(usr);
        setLoadError("");
      } catch (error) {
        if (active) {
          setLoadError(getApiErrorMessage(error, "Failed to load admin analytics."));
        }
      } finally {
        if (active) setIsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const fetchAdminData = async ({ page = 1, query = appliedSearch } = {}) => {
    setIsLoading(true);
    setLoadError("");
    try {
      const [ov, usr] = await Promise.all([
        getAdminOverviewRequest(),
        getAdminUsersRequest({ page, limit: PAGE_LIMIT, search: query }),
      ]);
      setOverview(ov);
      setUsersData(usr);
      setAppliedSearch(query);
    } catch (error) {
      setLoadError(getApiErrorMessage(error, "Failed to load admin analytics."));
    } finally {
      setIsLoading(false);
    }
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    fetchAdminData({ page: 1, query: search.trim() });
  };

  const handleRoleToggle = async (targetUser) => {
    const nextRole = targetUser.role === "admin" ? "candidate" : "admin";
    const actionLabel = nextRole === "admin" ? "Promote to Admin" : "Demote to Candidate";
    if (!window.confirm(`${actionLabel} for ${targetUser.email}?`)) return;

    setUpdatingId(targetUser.id);
    try {
      await updateAdminUserRoleRequest(targetUser.id, nextRole);
      toast.success(`Updated ${targetUser.name} role to ${nextRole}.`);
      await fetchAdminData({ page: usersData.page, query: appliedSearch });
    } catch (error) {
      toast.error(getApiErrorMessage(error, "Could not update user role."));
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div style={{ maxWidth: "1200px", margin: "0 auto", padding: "2.5rem 1.5rem 5rem" }}>
      <div style={{ marginBottom: "2.5rem" }}>
        <span
          style={{
            fontSize: "0.75rem",
            textTransform: "uppercase",
            letterSpacing: "0.15em",
            color: "var(--accent-mint)",
            fontWeight: 800,
            padding: "0.25rem 0.75rem",
            borderRadius: "9999px",
            background: "rgba(98, 245, 160, 0.12)",
            border: "1px solid rgba(98, 245, 160, 0.28)",
          }}
        >
          Admin Control Center
        </span>
        <h1 style={{ fontSize: "clamp(2rem, 3.5vw, 2.8rem)", fontWeight: 800, margin: "0.5rem 0", color: "var(--title)" }}>
          Platform Overview &amp; User Oversight
        </h1>
        <p style={{ color: "var(--text-muted)", fontSize: "0.95rem", margin: 0 }}>
          Privacy-safe platform aggregates and role management. User-authored resumes, answers, and code remain private.
        </p>
      </div>

      {loadError ? (
        <div role="alert" className="glass-panel" style={{ padding: "1.5rem", borderRadius: "18px", color: "var(--accent-coral)" }}>
          {loadError}{" "}
          <button
            type="button"
            className="btn btn--outline"
            onClick={() => fetchAdminData({ page: usersData.page, query: appliedSearch })}
            style={{ marginLeft: "0.75rem" }}
          >
            Retry
          </button>
        </div>
      ) : isLoading && !overview ? (
        <div style={{ textAlign: "center", padding: "3rem" }}>
          <Loader />
        </div>
      ) : (
        <>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
              gap: "1.25rem",
              marginBottom: "2.5rem",
            }}
          >
            <StatCard
              label="Registered Users"
              value={(overview?.totalUsers || 0).toLocaleString()}
              icon="👥"
              color="cyan"
              change={`${overview?.adminCount || 0} admin account(s)`}
            />
            <StatCard
              label="Completed Interviews"
              value={(overview?.completedInterviews || 0).toLocaleString()}
              icon="🎙️"
              color="violet"
              change={`${overview?.totalInterviews || 0} total started`}
            />
            <StatCard
              label="Average Evaluation Score"
              value={overview?.averageScore ? `${overview.averageScore}%` : "—"}
              icon="⭐"
              color="pink"
              change="Across evaluated answers"
            />
            <StatCard
              label="DSA & Resume Activity"
              value={(overview?.totalCodingSubmissions || 0).toLocaleString()}
              icon="💻"
              color="blue"
              change={`${overview?.totalResumes || 0} resumes · ${overview?.totalResumeBuilderDocs || 0} builder docs`}
            />
          </div>

          <div
            className="glass-panel responsive-table-wrapper"
            style={{
              borderRadius: "24px",
              border: "1px solid var(--border-subtle, rgba(255, 255, 255, 0.1))",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                padding: "1.35rem 1.75rem",
                borderBottom: "1px solid var(--border-subtle, rgba(255, 255, 255, 0.08))",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "0.85rem",
              }}
            >
              <div>
                <h2 style={{ fontSize: "1.2rem", fontWeight: 800, color: "var(--title)", margin: 0 }}>
                  User Directory
                </h2>
                <span style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
                  {usersData.total} total user(s) · Page {usersData.page} of {usersData.totalPages}
                </span>
              </div>

              <form onSubmit={handleSearchSubmit} style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                <input
                  id="admin-user-search"
                  name="userSearch"
                  type="search"
                  aria-label="Search users by name or email"
                  placeholder="Search name or email"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="form-input"
                  style={{ minWidth: "200px", padding: "0.48rem 0.85rem", fontSize: "0.85rem" }}
                />
                <button type="submit" className="btn btn--outline" style={{ padding: "0.48rem 0.95rem", fontSize: "0.85rem" }}>
                  Search
                </button>
              </form>
            </div>

            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", minWidth: "740px", borderCollapse: "collapse", textAlign: "left" }}>
                <thead>
                  <tr style={{ background: "var(--bg-surface)", borderBottom: "1px solid var(--border-subtle)" }}>
                    {["Name", "Email", "Role", "Tier", "Interviews", "Resumes", "DSA", "Joined", "Action"].map((head) => (
                      <th key={head} style={{ padding: "0.95rem 1.2rem", fontSize: "0.78rem", color: "var(--text-muted)", textTransform: "uppercase" }}>
                        {head}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {usersData.users.length === 0 ? (
                    <tr>
                      <td colSpan={9} style={{ padding: "2rem", textAlign: "center", color: "var(--text-muted)" }}>
                        No users match that filter.
                      </td>
                    </tr>
                  ) : (
                    usersData.users.map((u) => {
                      const isSelf = u.id === currentUser?.id;
                      return (
                        <tr key={u.id} style={{ borderBottom: "1px solid var(--border-subtle)" }}>
                          <td style={{ padding: "0.95rem 1.2rem", fontWeight: 700, color: "var(--title)" }}>{u.name}</td>
                          <td style={{ padding: "0.95rem 1.2rem", color: "var(--text-muted)", fontSize: "0.88rem" }}>{u.email}</td>
                          <td style={{ padding: "0.95rem 1.2rem" }}>
                            <span
                              style={{
                                padding: "0.22rem 0.65rem",
                                borderRadius: "9999px",
                                background: u.role === "admin" ? "rgba(225, 29, 72, 0.14)" : "rgba(5, 150, 105, 0.12)",
                                color: u.role === "admin" ? "var(--accent-coral)" : "var(--accent-mint)",
                                fontWeight: 700,
                                fontSize: "0.78rem",
                              }}
                            >
                              {u.role}
                            </span>
                          </td>
                          <td style={{ padding: "0.95rem 1.2rem", color: "var(--text-muted)", textTransform: "capitalize" }}>{u.tier || "free"}</td>
                          <td style={{ padding: "0.95rem 1.2rem", color: "var(--title)", fontWeight: 600 }}>{u.interviews_count ?? 0}</td>
                          <td style={{ padding: "0.95rem 1.2rem", color: "var(--title)", fontWeight: 600 }}>{u.resumes_count ?? 0}</td>
                          <td style={{ padding: "0.95rem 1.2rem", color: "var(--title)", fontWeight: 600 }}>{u.coding_submissions_count ?? 0}</td>
                          <td style={{ padding: "0.95rem 1.2rem", color: "var(--text-muted)", fontSize: "0.82rem", whiteSpace: "nowrap" }}>
                            {u.created_at ? new Date(u.created_at).toLocaleDateString() : "—"}
                          </td>
                          <td style={{ padding: "0.95rem 1.2rem" }}>
                            <button
                              type="button"
                              className="btn btn--outline"
                              disabled={updatingId === u.id || isSelf}
                              title={isSelf ? "You cannot demote your own admin role" : undefined}
                              onClick={() => handleRoleToggle(u)}
                              style={{ padding: "0.4rem 0.85rem", fontSize: "0.78rem", opacity: isSelf ? 0.5 : 1 }}
                            >
                              {updatingId === u.id
                                ? "Updating..."
                                : u.role === "admin"
                                ? "Set Candidate"
                                : "Make Admin"}
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {usersData.totalPages > 1 && (
              <div style={{ padding: "1rem 1.5rem", display: "flex", justifyContent: "flex-end", gap: "0.6rem" }}>
                <button
                  type="button"
                  className="btn btn--outline"
                  disabled={usersData.page <= 1 || isLoading}
                  onClick={() => fetchAdminData({ page: usersData.page - 1, query: appliedSearch })}
                >
                  Prev
                </button>
                <button
                  type="button"
                  className="btn btn--outline"
                  disabled={usersData.page >= usersData.totalPages || isLoading}
                  onClick={() => fetchAdminData({ page: usersData.page + 1, query: appliedSearch })}
                >
                  Next
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
