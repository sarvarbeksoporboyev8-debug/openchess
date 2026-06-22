// Tournaments — real Arena events only (list, create, live standings). All data
// is backend-driven (previously a demo with canned tournaments/standings).
import { CSSProperties, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { useSession } from "../lib/session";
import { color, font } from "../theme/tokens";

type Tab = "arena" | "create";
const inputSm: CSSProperties = { width: "100%", background: "#16161b", border: "1px solid rgba(255,255,255,.07)", borderRadius: 10, padding: "11px 13px", fontSize: 14, color: "#ececee", outline: "none" };
const stColor = (s: string) => (s === "active" ? "#86a25e" : s === "upcoming" ? "#d8a35e" : "#8a8a94");
const stBg = (s: string) => (s === "active" ? "rgba(134,162,94,.14)" : "rgba(255,255,255,.04)");
const stLabel = (s: string) => (s === "active" ? "LIVE" : s === "upcoming" ? "SOON" : "ENDED");

function windowLabel(t: any): string {
  const now = Date.now();
  const start = t.starts_at, end = t.starts_at + t.duration_min * 60000;
  if (now < start) return "Starts in " + Math.max(1, Math.ceil((start - now) / 60000)) + " min";
  if (now < end) return "Ends in " + Math.max(1, Math.ceil((end - now) / 60000)) + " min";
  return "Finished";
}

export default function Tournaments() {
  const navigate = useNavigate();
  const { user } = useSession();
  const [tab, setTab] = useState<Tab>("arena");
  const [realT, setRealT] = useState<any[]>([]);
  const [tStatus, setTStatus] = useState("");
  const [detailId, setDetailId] = useState<number | null>(null);
  const [detail, setDetail] = useState<{ tournament: any; standings: any[] } | null>(null);
  const [cName, setCName] = useState("");
  const [cMin, setCMin] = useState("3");
  const [cInc, setCInc] = useState("2");
  const [cDur, setCDur] = useState("60");
  const [cRated, setCRated] = useState(true);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pairRef = useRef<{ tid: number; seekId: string } | null>(null);
  const cancelPair = () => { if (pairRef.current) { api.cancelTournamentPair(pairRef.current.tid, pairRef.current.seekId).catch(() => {}); pairRef.current = null; } };

  const loadReal = () => api.tournaments().then((r) => setRealT(r.tournaments)).catch(() => {});
  useEffect(() => { loadReal(); const t = setInterval(loadReal, 15000); return () => { clearInterval(t); if (pollRef.current) clearInterval(pollRef.current); cancelPair(); }; }, []);

  // live standings for the open tournament
  useEffect(() => {
    if (detailId == null) { setDetail(null); return; }
    let alive = true;
    const load = () => api.tournamentDetail(detailId).then((d) => { if (alive) setDetail(d); }).catch(() => {});
    load();
    const t = setInterval(load, 5000);
    return () => { alive = false; clearInterval(t); };
  }, [detailId]);

  const createReal = async () => {
    if (!user) { setTStatus("Sign in to create a tournament."); return; }
    const tc = `${Math.max(1, +cMin || 3)}+${Math.max(0, +cInc || 0)}`;
    try {
      await api.createTournament({ name: cName.trim() || `${user.username}'s Arena`, tc, rated: cRated, durationMin: Math.max(5, +cDur || 60), startsInMin: 1 });
      setTStatus("Tournament created!"); setTab("arena"); loadReal();
    } catch (e: any) { setTStatus(e.message); }
  };

  const playTournament = async (t: any) => {
    if (!user) { setTStatus("Sign in to join."); return; }
    setTStatus("Joining " + t.name + "…");
    try {
      await api.joinTournament(t.id);
      if (t.status !== "active") { setTStatus("Joined — your game starts when the tournament begins."); loadReal(); return; }
      const go = (gameId: string, c?: string) => { pairRef.current = null; navigate(`/play/${gameId}?color=${c || "white"}&tc=${encodeURIComponent(t.tc)}&rated=${t.rated ? 1 : 0}&tid=${t.id}`); };
      const r = await api.pairTournament(t.id);
      if (r.matched && r.gameId) return go(r.gameId, r.color);
      if (!r.seekId) { setTStatus("Waiting for the tournament to start…"); loadReal(); return; }
      pairRef.current = { tid: t.id, seekId: r.seekId };
      setTStatus("Waiting for an opponent…");
      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = setInterval(async () => {
        try { const p = await api.pollTournamentPair(t.id, r.seekId!); if (p.matched && p.gameId) { if (pollRef.current) clearInterval(pollRef.current); go(p.gameId, p.color); } } catch {}
      }, 1500);
    } catch (e: any) { setTStatus(e.message); }
  };

  const card: CSSProperties = { background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 14 };

  // ===== DETAIL =====
  if (detailId != null) {
    const t = detail?.tournament;
    const rows = detail?.standings || [];
    return (
      <main style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", padding: "18px 18px 48px", width: "100%" }}>
        <div style={{ width: "100%", maxWidth: 760 }}>
          <button onClick={() => setDetailId(null)} style={{ fontSize: 13, color: color.textDim, marginBottom: 14 }}>← All tournaments</button>
          {!t ? <div style={{ color: color.textMute }}>Loading…</div> : (
            <>
              <div style={{ ...card, padding: "18px 20px", display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap", marginBottom: 16 }}>
                <div style={{ flex: 1, minWidth: 200 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                    <span style={{ fontSize: 20, fontWeight: 800 }}>{t.name}</span>
                    <span style={{ fontSize: 10, fontWeight: 700, color: stColor(t.status), background: stBg(t.status), borderRadius: 5, padding: "3px 7px" }}>{stLabel(t.status)}</span>
                  </div>
                  <div style={{ fontSize: 13, color: color.textMute, marginTop: 3, fontFamily: font.mono }}>{t.tc} · {t.rated ? "Rated" : "Casual"} · {windowLabel(t)}</div>
                </div>
                {t.status !== "finished" && <button onClick={() => playTournament(t)} style={{ height: 44, padding: "0 22px", borderRadius: 12, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: "#1a1024", fontWeight: 800, fontSize: 14 }}>{t.status === "active" ? "Join & play" : "Join"}</button>}
              </div>
              {tStatus && <div style={{ fontSize: 13, color: "#bda1f7", marginBottom: 12 }}>{tStatus}</div>}
              <div style={card}>
                <div style={{ padding: "12px 18px", fontSize: 14, fontWeight: 700, borderBottom: "1px solid rgba(255,255,255,.05)" }}>Standings</div>
                {rows.length === 0 ? (
                  <div style={{ padding: "20px 18px", color: color.textMute, fontSize: 13.5 }}>No games played yet — standings appear once play begins.</div>
                ) : rows.map((s: any, i: number) => (
                  <div key={s.name + i} style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 18px", borderBottom: "1px solid rgba(255,255,255,.03)" }}>
                    <span style={{ width: 22, fontFamily: font.mono, color: "#5e5e68", fontSize: 12 }}>{i + 1}</span>
                    <span style={{ flex: 1, fontSize: 14, fontWeight: 500 }}>{s.name}</span>
                    <span style={{ fontSize: 12, color: color.textMute, fontFamily: font.mono }}>{s.games} games</span>
                    <span style={{ fontSize: 14, fontWeight: 700, color: "#86a25e", fontFamily: font.mono, minWidth: 40, textAlign: "right" }}>{s.score}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </main>
    );
  }

  // ===== LIST / CREATE =====
  const tabStyle = (m: Tab): CSSProperties => ({ padding: "11px 16px", fontSize: 14, fontWeight: 600, color: tab === m ? "#ececee" : "#8a8a94", borderBottom: "2px solid " + (tab === m ? "#bda1f7" : "transparent"), marginBottom: -1 });

  return (
    <main style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", padding: "18px 18px 48px", width: "100%" }}>
      <div style={{ width: "100%", maxWidth: 1000 }}>
        <div style={{ display: "flex", gap: 4, borderBottom: "1px solid rgba(255,255,255,.06)", marginBottom: 18 }}>
          {([["arena", "Arena"], ["create", "Create"]] as [Tab, string][]).map(([m, label]) => (
            <button key={m} onClick={() => setTab(m)} style={tabStyle(m)}>{label}</button>
          ))}
        </div>

        {tab === "arena" && (
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
              <div style={{ fontSize: 14, fontWeight: 700 }}>Arena tournaments</div>
              {user && <button onClick={() => setTab("create")} style={{ padding: "7px 14px", borderRadius: 9, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: "#1a1024", fontWeight: 700, fontSize: 12.5 }}>＋ Create</button>}
            </div>
            {tStatus && <div style={{ fontSize: 13, color: "#bda1f7", marginBottom: 10 }}>{tStatus}</div>}
            {realT.length === 0 ? (
              <div style={{ ...card, padding: "20px 16px", color: color.textMute, fontSize: 13.5 }}>No tournaments yet{user ? " — create one to get started." : " — sign in to create one."}</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {realT.map((t) => (
                  <div key={t.id} style={{ ...card, display: "flex", alignItems: "center", gap: 14, padding: "13px 16px" }}>
                    <button onClick={() => setDetailId(t.id)} style={{ flex: 1, minWidth: 0, textAlign: "left" }}>
                      <div style={{ fontSize: 14.5, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{t.name}</div>
                      <div style={{ fontSize: 12, color: "#8a8a94", fontFamily: font.mono }}>{t.tc} · {t.rated ? "Rated" : "Casual"} · {windowLabel(t)}</div>
                    </button>
                    <span style={{ fontSize: 11, fontWeight: 700, padding: "3px 9px", borderRadius: 6, textTransform: "uppercase", letterSpacing: ".04em", color: stColor(t.status), background: stBg(t.status) }}>{stLabel(t.status)}</span>
                    <button onClick={() => playTournament(t)} disabled={t.status === "finished"} style={{ padding: "8px 16px", borderRadius: 10, fontWeight: 700, fontSize: 13, background: t.status === "finished" ? "#26262f" : "linear-gradient(140deg,#bda1f7,#9a73ef)", color: t.status === "finished" ? "#8a8a94" : "#1a1024" }}>{t.status === "active" ? "Join & play" : t.status === "upcoming" ? "Join" : "Ended"}</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === "create" && (
          <div style={{ maxWidth: 560, ...card, padding: 24 }}>
            <div style={{ fontSize: 20, fontWeight: 800, marginBottom: 4 }}>Create an arena</div>
            <div style={{ fontSize: 13.5, color: "#9a9aa6", marginBottom: 20 }}>Set it up and it starts in a minute.</div>
            {!user && <div style={{ fontSize: 13, color: "#d8a35e", marginBottom: 14 }}>Sign in to create a tournament.</div>}
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div>
                <div style={{ fontSize: 12, color: "#9a9aa6", marginBottom: 6, fontWeight: 600 }}>Name</div>
                <input value={cName} onChange={(e) => setCName(e.target.value)} placeholder={user ? `${user.username}'s Arena` : "Arena name"} style={inputSm} />
              </div>
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                <div style={{ flex: 1, minWidth: 90 }}><div style={{ fontSize: 12, color: "#9a9aa6", marginBottom: 6, fontWeight: 600 }}>Minutes</div><input value={cMin} onChange={(e) => setCMin(e.target.value)} inputMode="numeric" style={inputSm} /></div>
                <div style={{ flex: 1, minWidth: 90 }}><div style={{ fontSize: 12, color: "#9a9aa6", marginBottom: 6, fontWeight: 600 }}>Increment</div><input value={cInc} onChange={(e) => setCInc(e.target.value)} inputMode="numeric" style={inputSm} /></div>
                <div style={{ flex: 1, minWidth: 90 }}><div style={{ fontSize: 12, color: "#9a9aa6", marginBottom: 6, fontWeight: 600 }}>Duration (min)</div><input value={cDur} onChange={(e) => setCDur(e.target.value)} inputMode="numeric" style={inputSm} /></div>
              </div>
              <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }} onClick={() => setCRated((v) => !v)}>
                <span style={{ width: 40, height: 23, borderRadius: 12, background: cRated ? "#bda1f7" : "#33333b", position: "relative", flexShrink: 0, transition: "all .15s", boxShadow: cRated ? "inset -17px 0 0 -8px #1a1024" : "inset 17px 0 0 -8px #888" }} />
                <span style={{ fontSize: 14, fontWeight: 500 }}>Rated</span>
                <span style={{ fontSize: 12.5, color: "#8a8a94" }}>— results affect player ratings</span>
              </label>
              <button onClick={createReal} disabled={!user} style={{ height: 48, borderRadius: 12, background: user ? "linear-gradient(140deg,#bda1f7,#9a73ef)" : "#26262f", color: user ? "#1a1024" : "#8a8a94", fontWeight: 800, fontSize: 15, marginTop: 6 }}>Create tournament</button>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
