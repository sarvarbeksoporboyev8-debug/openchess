import { Component, ReactNode } from "react";

// Top-level safety net. Any render-time exception — including a rejected lazy()
// import when a redeploy changes the hashed chunk filenames under an open tab —
// is caught here so the user gets a recoverable "Reload" screen instead of a
// blank white page. A stale-chunk error self-heals with a single reload (guarded
// against loops so a genuinely broken deploy doesn't reload forever).
export class ErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(err: unknown) {
    const msg = String((err as any)?.message || err);
    const staleChunk = /dynamically imported module|module script failed|Failed to fetch/i.test(msg);
    if (staleChunk && !sessionStorage.getItem("oc_reloaded")) {
      sessionStorage.setItem("oc_reloaded", "1");
      window.location.reload();
    }
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16, fontFamily: "system-ui, sans-serif", background: "#14141a", color: "#e8e8ee", padding: 24, textAlign: "center" }}>
        <div style={{ fontSize: 18, fontWeight: 700 }}>Something went wrong</div>
        <div style={{ fontSize: 14, color: "#9a9aa6", maxWidth: 360 }}>The page hit an unexpected error. Reloading usually fixes it.</div>
        <button onClick={() => window.location.reload()} style={{ padding: "10px 18px", borderRadius: 10, border: "1px solid #34343e", background: "#222", color: "#fff", cursor: "pointer", fontSize: 14, fontWeight: 600 }}>Reload</button>
      </div>
    );
  }
}
