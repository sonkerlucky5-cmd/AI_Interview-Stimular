import { Component } from "react";

const CHUNK_RELOAD_STORAGE_KEY = "nexa_chunk_reload_attempted";

class ChunkErrorBoundary extends Component {
  static CHUNK_RELOAD_STORAGE_KEY = CHUNK_RELOAD_STORAGE_KEY;

  static isChunkLoadError(error) {
    if (!error) return false;
    const name = String(error.name || "").toLowerCase();
    const message = String(error.message || error).toLowerCase();
    return (
      name === "chunkloaderror" ||
      message.includes("failed to fetch dynamically imported module") ||
      message.includes("importing a module script failed") ||
      message.includes("error loading dynamically imported module") ||
      message.includes("failed to load module script") ||
      /loading (?:css )?chunk [^\s]+ failed/i.test(message)
    );
  }

  static attemptSingleChunkReload(error, storage, reloadFn) {
    if (!ChunkErrorBoundary.isChunkLoadError(error)) {
      return false;
    }
    if (!storage || typeof storage.getItem !== "function" || typeof storage.setItem !== "function") {
      return false;
    }
    try {
      if (storage.getItem(CHUNK_RELOAD_STORAGE_KEY) === "1") {
        return false;
      }
      storage.setItem(CHUNK_RELOAD_STORAGE_KEY, "1");
      if (typeof reloadFn === "function") {
        reloadFn();
      }
      return true;
    } catch {
      return false;
    }
  }

  constructor(props) {
    super(props);
    this.state = {
      hasError: false,
      isChunkError: false,
    };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      isChunkError: ChunkErrorBoundary.isChunkLoadError(error),
    };
  }

  componentDidCatch(error) {
    if (typeof window !== "undefined") {
      ChunkErrorBoundary.attemptSingleChunkReload(error, window.sessionStorage, () => {
        window.location.reload();
      });
    }
  }

  componentDidUpdate(prevProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, isChunkError: false });
    }
  }

  handleManualReload = () => {
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const { isChunkError } = this.state;

    return (
      <div
        role="alert"
        aria-live="assertive"
        style={{
          minHeight: "65vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "2rem 1rem",
        }}
      >
        <div
          className="glass-card glass-card--static"
          style={{
            maxWidth: "480px",
            width: "100%",
            padding: "2rem",
            textAlign: "center",
            display: "grid",
            gap: "1rem",
          }}
        >
          <span className="eyebrow" style={{ justifySelf: "center" }}>
            {isChunkError ? "Connection or Update Required" : "Page Error"}
          </span>
          <h1 style={{ margin: 0, fontSize: "1.45rem", color: "var(--title)" }}>
            {isChunkError ? "Unable to load this page" : "Something went wrong"}
          </h1>
          <p style={{ margin: 0, fontSize: "0.95rem", color: "var(--text-muted)", lineHeight: 1.55 }}>
            {isChunkError
              ? "The page asset could not be downloaded because your connection dropped or the app was updated. Reload the page to continue."
              : "An unexpected error prevented this page from rendering. Reload the page to try again."}
          </p>
          <div style={{ display: "flex", gap: "0.75rem", justifyContent: "center", flexWrap: "wrap", marginTop: "0.5rem" }}>
            <button
              type="button"
              className="btn btn--primary"
              onClick={this.handleManualReload}
            >
              Reload page
            </button>
            <a href="/" className="btn btn--outline">
              Go to Home
            </a>
          </div>
        </div>
      </div>
    );
  }
}

export default ChunkErrorBoundary;
