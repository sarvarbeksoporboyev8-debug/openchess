// Watch — spectate real in-progress games (from the server) + Broadcasts entry.
// (Previously a demo page with canned games/streamers/videos; de-mocked for prod.)
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { color, font } from "../theme/tokens";

export default function Watch() {
  const navigate = useNavigate();
  const [live, setLive] = useState<{ id: string; white: string; black: string; tc: string }[]>([]);

  useEffect(() => {
    const load = () => api.watchLive().then((r) => setLive(r.games)).catch(() => {});
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, []);

  return (
    <main style={{ flex: 1, display: "flex", justifyContent: "center", padding: "22px 18px 48px", width: "100%" }}>
      <div style={{ width: "100%", maxWidth: 1100, display: "flex", flexDirection: "column", gap: 22 }}>
        <div>
          <h1 style={{ margin: "0 0 2px", fontSize: 22, fontWeight: 800, letterSpacing: "-.02em" }}>Watch live games</h1>
          <p style={{ margin: 0, fontSize: 13.5, color: color.textMute }}>Spectate games in progress across OpenChess.</p>
        </div>

        <div>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 10, display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ width: 7, height: 7, borderRadius: "50%", background: color.live, boxShadow: `0 0 8px ${color.live}` }} />Live now · {live.length}
          </div>
          {live.length === 0 ? (
            <div style={{ background: color.surface, border: `1px solid ${color.border}`, borderRadius: 14, padding: "30px 20px", textAlign: "center", color: color.textMute, fontSize: 13.5 }}>
              No live games right now. <button onClick={() => navigate("/")} style={{ color: color.accent, fontWeight: 600 }}>Start one →</button>
            </div>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(220px,1fr))", gap: 12 }}>
              {live.map((gm) => (
                <button key={gm.id} onClick={() => navigate(`/play/${gm.id}`)} className="octile" style={{ textAlign: "left", background: color.surface, border: `1px solid ${color.border}`, borderRadius: 12, padding: "14px 16px", cursor: "pointer" }}>
                  <div style={{ fontSize: 14, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{gm.white} <span style={{ color: color.textMute }}>vs</span> {gm.black}</div>
                  <div style={{ fontSize: 11.5, color: color.textMute, fontFamily: font.mono, marginTop: 4 }}>{gm.tc} · spectate →</div>
                </button>
              ))}
            </div>
          )}
        </div>

        <Link to="/broadcasts" className="ocrow" style={{ display: "flex", alignItems: "center", gap: 12, background: "linear-gradient(120deg,#241c33,#1c1c23)", border: "1px solid rgba(183,148,246,.2)", borderRadius: 14, padding: "14px 16px", textDecoration: "none", color: "inherit" }}>
          <div style={{ width: 40, height: 40, borderRadius: 11, background: "rgba(183,148,246,.16)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 19, color: "#bda1f7", flexShrink: 0 }}>📡</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14.5, fontWeight: 700 }}>Broadcasts & relays</div>
            <div style={{ fontSize: 12, color: color.textDim }}>Live tournament relays + multi-board viewer</div>
          </div>
          <span style={{ fontSize: 13, fontWeight: 700, color: "#bda1f7", flexShrink: 0 }}>→</span>
        </Link>
      </div>
    </main>
  );
}
