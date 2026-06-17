// Tournaments — ported from Tournaments.dc.html.
// Arena / Swiss list + Create form + live detail (standings ticker + countdown).
// DCLogic class -> function component; renderVals data kept verbatim.
import { CSSProperties, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { useSession } from "../lib/session";
import { Link } from "react-router-dom";
import { font } from "../theme/tokens";

type Tab = "arena" | "swiss" | "create";
type View = "list" | "detail";

// [icon, name, format, status, players, timeCode, n, leader/winner, leaderScore]
type Tourney = [string, string, string, string, number, string, number, string, string];

const TOURNEYS: Record<"arena" | "swiss", Tourney[]> = {
  arena: [
    ["⚡", "Hourly Blitz Arena", "3+2 Blitz · Rated", "ongoing", 287, "leftMin", 42, "the_lucena", "28"],
    ["♞", "Najdorf Thematic", "5+3 Blitz · Sicilian only", "upcoming", 96, "startsMin", 14, "", ""],
    ["⚡", "Bullet Brawl", "1+0 Bullet · Rated", "ongoing", 514, "leftMin", 11, "shadowmate", "33"],
    ["♚", "Sunday Rapid Classic", "15+10 Rapid · Rated", "upcoming", 41, "startsHr", 3, "", ""],
    ["★", "Weekend Warrior 960", "3+0 · Chess960", "finished", 203, "ended", 0, "quick_knight", "31"],
    ["◎", "Puzzle-rated Blitz", "5+0 Blitz · Casual", "finished", 158, "ended", 0, "deep_pawn", "27"],
  ],
  swiss: [
    ["♜", "Club Swiss Championship", "10+5 Rapid · 7 rounds", "ongoing", 64, "round", 4, "the_professor", "5½"],
    ["♟", "Beginners Swiss", "10+0 Rapid · 5 rounds", "upcoming", 38, "startsHr", 2, "", ""],
    ["♛", "Masters Invitational", "15+10 · 9 rounds", "upcoming", 24, "startsDay", 1, "", ""],
    ["♚", "Endgame Swiss", "30+0 Classical · 5 rounds", "finished", 52, "ended", 0, "endgame_emma", "4½"],
  ],
};

const NAMES: [string, number][] = [
  ["the_lucena", 2770], ["shadowmate", 2978], ["deep_pawn", 2840], ["quick_knight", 2944],
  ["pin_to_win", 2799], ["zwischenzug_z", 2076], ["tempo_tom", 2840], ["fork_finder", 2721],
  ["alex_knight", 1834], ["g_pawnstorm", 1740], ["caro_kann_kid", 1869], ["silent_bishop", 1934],
  ["miss_scholar", 1556], ["frodo_b", 1822],
];

interface Standing { name: string; rating: number; score: number; perf: number; berserks: number; fire: boolean }

const VARIANTS = ["Standard", "Chess960", "Crazyhouse", "King of the Hill", "Atomic"];

const inputSm: CSSProperties = { width: "100%", background: "#16161b", border: "1px solid rgba(255,255,255,.07)", borderRadius: 10, padding: "11px 13px", fontSize: 14, color: "#ececee", outline: "none" };

const PAIRS: [string, string, string][] = [
  ["the_lucena", "shadowmate", "playing"],
  ["deep_pawn", "alex_knight", "1-0"],
  ["tempo_tom", "fork_finder", "playing"],
  ["pin_to_win", "g_pawnstorm", "0-1"],
  ["caro_kann_kid", "silent_bishop", "½-½"],
  ["miss_scholar", "frodo_b", "playing"],
];

function statusBadge(st: string): { badge: string; style: CSSProperties } {
  const map: Record<string, [string, string, string]> = {
    ongoing: ["LIVE", "#e8746e", "rgba(232,116,110,.14)"],
    upcoming: ["SOON", "#d8c46a", "rgba(216,196,106,.14)"],
    finished: ["ENDED", "#8a8a94", "rgba(255,255,255,.06)"],
  };
  const [t, c, bg] = map[st];
  return { badge: t, style: { fontSize: 10, fontWeight: 700, letterSpacing: ".04em", color: c, background: bg, borderRadius: 5, padding: "3px 7px" } };
}

function timeInfo(t: Tourney): [string, string, string] {
  const code = t[5], n = t[6];
  if (code === "leftMin") return ["Finishes in", n + ":00", "#e8746e"];
  if (code === "startsMin") return ["Starts in", n + " min", "#d8c46a"];
  if (code === "startsHr") return ["Starts in", n + "h", "#d8c46a"];
  if (code === "startsDay") return ["Starts in", n + "d", "#d8c46a"];
  if (code === "round") return ["Round", n + " / 7", "#86a25e"];
  return ["Winner", t[7], "#86a25e"];
}

const mmss = (s: number) => {
  const m = (Math.max(0, s) / 60) | 0, ss = Math.max(0, s) % 60;
  return m + ":" + String(ss).padStart(2, "0");
};

function buildStandings(): Standing[] {
  return NAMES.map(([name, rating], i) => ({
    name, rating,
    score: 30 - i * 2 - ((Math.random() * 2) | 0),
    perf: rating + 40 - i * 6,
    berserks: (Math.random() * 9) | 0,
    fire: i < 2,
  })).sort((a, b) => b.score - a.score);
}

export default function Tournaments() {
  const [, force] = useState(0);
  const refresh = () => force((n) => n + 1);

  const [tab, setTab] = useState<Tab>("arena");
  const [view, setView] = useState<View>("list");
  const [detailId, setDetailId] = useState(0);
  const [joined, setJoined] = useState(false);
  const [berserk, setBerserk] = useState(false);
  const [createFmt, setCreateFmt] = useState("Arena");
  const [rated, setRated] = useState(true);
  const [cVariant, setCVariant] = useState("Standard");
  const [variantOpen, setVariantOpen] = useState(false);
  const [created, setCreated] = useState(false);

  // real (backend) tournaments
  const navigate = useNavigate();
  const { user } = useSession();
  const [realT, setRealT] = useState<any[]>([]);
  const [tStatus, setTStatus] = useState("");
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pairRef = useRef<{ tid: any; seekId: string } | null>(null); // active Arena seek to cancel on leave
  const cancelPair = () => { if (pairRef.current) { api.cancelTournamentPair(pairRef.current.tid, pairRef.current.seekId).catch(() => {}); pairRef.current = null; } };
  const loadReal = () => api.tournaments().then((r) => setRealT(r.tournaments)).catch(() => {});
  useEffect(() => { loadReal(); const t = setInterval(loadReal, 15000); return () => { clearInterval(t); if (pollRef.current) clearInterval(pollRef.current); cancelPair(); }; }, []);

  const createReal = async () => {
    if (!user) { setTStatus("Sign in to create a tournament."); return; }
    try { await api.createTournament({ name: `${user.username}'s Arena`, tc: "3+2", rated, durationMin: 60, startsInMin: 1 }); setTStatus("Tournament created!"); loadReal(); }
    catch (e: any) { setTStatus(e.message); }
  };
  const playTournament = async (t: any) => {
    if (!user) { setTStatus("Sign in to join."); return; }
    setTStatus("Joining " + t.name + "…");
    try {
      await api.joinTournament(t.id);
      if (t.status !== "active") { setTStatus("Joined — your game starts when the tournament begins."); loadReal(); return; }
      const go = (gameId: string, color?: string) => { pairRef.current = null; navigate(`/play/${gameId}?color=${color || "white"}&tc=${encodeURIComponent(t.tc)}&rated=${t.rated ? 1 : 0}&tid=${t.id}`); };
      const r = await api.pairTournament(t.id);
      if (r.matched && r.gameId) return go(r.gameId, r.color);
      if (!r.seekId) { setTStatus("Waiting for the tournament to start…"); loadReal(); return; }
      pairRef.current = { tid: t.id, seekId: r.seekId }; // remember so we cancel the seek if the user leaves
      setTStatus("Waiting for an opponent…");
      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = setInterval(async () => {
        try { const p = await api.pollTournamentPair(t.id, r.seekId!); if (p.matched && p.gameId) { if (pollRef.current) clearInterval(pollRef.current); go(p.gameId, p.color); } } catch {}
      }, 1500);
    } catch (e: any) { setTStatus(e.message); }
  };

  // mutated heavily by the live ticker → refs + force-render
  const secs = useRef(2520);
  const standings = useRef<Standing[]>([]);
  // keep latest of these for interval callbacks
  const viewRef = useRef(view);
  const tabRef = useRef(tab);
  const detailIdRef = useRef(detailId);
  viewRef.current = view;
  tabRef.current = tab;
  detailIdRef.current = detailId;

  const list = (): Tourney[] => (tabRef.current === "swiss" ? TOURNEYS.swiss : TOURNEYS.arena);
  const detailOf = () => {
    const t = list()[detailIdRef.current] || TOURNEYS.arena[0];
    return { name: t[1], format: t[2], status: t[3], players: t[4], leader: t[7], finished: t[3] === "finished", icon: t[0] };
  };

  useEffect(() => {
    standings.current = buildStandings();
    refresh();
    const timer = setInterval(() => {
      // standings ticker (1900ms)
      if (viewRef.current === "detail" && !detailOf().finished && standings.current.length) {
        const arr = standings.current;
        for (const s of arr) if (Math.random() < 0.4) s.score += (Math.random() < 0.7 ? 2 : 1);
        arr.sort((a, b) => b.score - a.score);
        arr.forEach((s, i) => { s.fire = s.score - (arr[i + 1] ? arr[i + 1].score : 0) >= 4; });
        refresh();
      }
    }, 1900);
    const sec = setInterval(() => { secs.current -= 2; refresh(); }, 1000);
    return () => { clearInterval(timer); clearInterval(sec); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openDetail = (id: number) => {
    setView("detail");
    setDetailId(id);
    secs.current = 2520;
    standings.current = buildStandings();
    refresh();
  };
  const openFeatured = () => openDetail(0);
  const backList = () => { setView("list"); };
  const setTabReset = (t: Tab) => { setTab(t); setView("list"); };
  const doCreate = () => { setCreated(true); setVariantOpen(false); };
  const pickVariant = (v: string) => { setCVariant(v); setVariantOpen(false); };

  // ----- shared bits -----
  const tabsData: [Tab, string][] = [["arena", "Arena"], ["swiss", "Swiss"], ["create", "Create"]];
  const tabStyle = (m: Tab): CSSProperties => ({ padding: "11px 16px", fontSize: 14, fontWeight: 600, color: tab === m ? "#ececee" : "#8a8a94", borderBottom: "2px solid " + (tab === m ? "#bda1f7" : "transparent"), marginBottom: -1 });

  const Tabs = (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 18, flexWrap: "wrap", gap: 12 }}>
      <div style={{ display: "flex", gap: 4, borderBottom: "1px solid rgba(255,255,255,.06)" }}>
        {tabsData.map(([m, label]) => (
          <button key={m} className="octab" onClick={() => setTabReset(m)} style={tabStyle(m)}>{label}</button>
        ))}
      </div>
    </div>
  );

  const iconStyleList: CSSProperties = { width: 44, height: 44, borderRadius: 12, background: "rgba(183,148,246,.13)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20, color: "#bda1f7", flexShrink: 0 };

  // ===== LIST VIEW =====
  if (view === "list") {
    const showArenaSwiss = tab !== "create";
    const fl = TOURNEYS.arena[0];
    const feat = { name: fl[1], format: fl[2], players: fl[4], left: "42:00", leader: fl[7], leaderScore: fl[8] };
    const createdName = "alex_knight's " + createFmt + (cVariant === "Standard" ? " Blitz" : " " + cVariant);
    const createdFmt = createFmt + " · 3+2 · " + (rated ? "Rated" : "Casual");

    return (
      <main style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", padding: "18px 18px 48px", width: "100%" }}>
        <div style={{ width: "100%", maxWidth: 1080 }}>
          {Tabs}

          {tab === "arena" && (
            <div style={{ marginBottom: 20 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
                <div style={{ fontSize: 14, fontWeight: 700, display: "flex", alignItems: "center", gap: 8 }}><span style={{ width: 7, height: 7, borderRadius: "50%", background: "#86a25e" }} /> Live tournaments</div>
                {user && <button onClick={createReal} style={{ padding: "7px 14px", borderRadius: 9, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: "#1a1024", fontWeight: 700, fontSize: 12.5 }}>＋ Create</button>}
              </div>
              {tStatus && <div style={{ fontSize: 13, color: "#bda1f7", marginBottom: 10 }}>{tStatus}</div>}
              {realT.length === 0 ? (
                <div style={{ background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 14, padding: "18px 16px", color: "#8a8a94", fontSize: 13.5 }}>No live tournaments yet{user ? " — create one to get started." : " — sign in to create one."}</div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {realT.map((t) => (
                    <div key={t.id} style={{ display: "flex", alignItems: "center", gap: 14, background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 13, padding: "13px 16px" }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 14.5, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{t.name}</div>
                        <div style={{ fontSize: 12, color: "#8a8a94", fontFamily: '"Geist Mono",monospace' }}>{t.tc} · {t.rated ? "Rated" : "Casual"} · by {t.creator_name}</div>
                      </div>
                      <span style={{ fontSize: 11, fontWeight: 700, padding: "3px 9px", borderRadius: 6, textTransform: "uppercase", letterSpacing: ".04em", color: t.status === "active" ? "#86a25e" : t.status === "upcoming" ? "#d8a35e" : "#8a8a94", background: t.status === "active" ? "rgba(134,162,94,.14)" : "rgba(255,255,255,.04)" }}>{t.status}</span>
                      <button onClick={() => playTournament(t)} disabled={t.status === "finished"} style={{ padding: "8px 16px", borderRadius: 10, fontWeight: 700, fontSize: 13, background: t.status === "finished" ? "#26262f" : "linear-gradient(140deg,#bda1f7,#9a73ef)", color: t.status === "finished" ? "#8a8a94" : "#1a1024" }}>{t.status === "active" ? "Join & play" : t.status === "upcoming" ? "Join" : "Ended"}</button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {showArenaSwiss && (
            <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
              {/* FEATURED */}
              <div onClick={openFeatured} className="occard" style={{ cursor: "pointer", background: "linear-gradient(120deg,#241c33,#1a1a21)", border: "1px solid rgba(183,148,246,.24)", borderRadius: 18, padding: 22, display: "flex", flexWrap: "wrap", gap: 18, alignItems: "center" }}>
                <div style={{ flex: 1, minWidth: 240 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 8 }}>
                    <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 700, color: "#e8746e", letterSpacing: ".04em" }}>
                      <span style={{ width: 7, height: 7, borderRadius: "50%", background: "#e8746e", boxShadow: "0 0 8px #e8746e" }} />LIVE NOW
                    </span>
                    <span style={{ fontSize: 11, fontWeight: 700, color: "#bda1f7", background: "rgba(183,148,246,.14)", borderRadius: 5, padding: "3px 8px" }}>FEATURED</span>
                  </div>
                  <div style={{ fontSize: 24, fontWeight: 800, letterSpacing: "-.02em" }}>{feat.name}</div>
                  <div style={{ fontSize: 13.5, color: "#9a9aa6", marginTop: 4 }}>{feat.format} · {feat.players} players · {feat.left} left</div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
                  <div style={{ textAlign: "center" }}>
                    <div style={{ fontSize: 11, color: "#8a8a94" }}>Leader</div>
                    <div style={{ fontSize: 15, fontWeight: 700 }}>{feat.leader}</div>
                    <div style={{ fontSize: 12, color: "#86a25e", fontFamily: font.mono }}>{feat.leaderScore} pts</div>
                  </div>
                  <button onClick={(e) => { e.stopPropagation(); openFeatured(); }} style={{ height: 48, padding: "0 26px", borderRadius: 13, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: "#1a1024", fontWeight: 800, fontSize: 15 }}>Join now</button>
                </div>
              </div>

              {/* LIST */}
              <div style={{ display: "flex", flexDirection: "column", gap: 11 }}>
                {list().map((t, i) => {
                  const b = statusBadge(t[3]);
                  const [tl, tv, tc] = timeInfo(t);
                  return (
                    <button key={i} onClick={() => openDetail(i)} className="occard" style={{ textAlign: "left", background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 14, padding: "15px 18px", display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
                      <div style={iconStyleList}>{t[0]}</div>
                      <div style={{ flex: 1, minWidth: 180 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                          <span style={{ fontSize: 16, fontWeight: 700 }}>{t[1]}</span>
                          <span style={b.style}>{b.badge}</span>
                        </div>
                        <div style={{ fontSize: 13, color: "#9a9aa6", marginTop: 2 }}>{t[2]}</div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
                        <div style={{ textAlign: "right" }}>
                          <div style={{ fontSize: 11, color: "#8a8a94" }}>Players</div>
                          <div style={{ fontSize: 15, fontWeight: 700, fontFamily: font.mono }}>{t[4]}</div>
                        </div>
                        <div style={{ textAlign: "right", minWidth: 96 }}>
                          <div style={{ fontSize: 11, color: "#8a8a94" }}>{tl}</div>
                          <div style={{ fontSize: 14, fontWeight: 700, fontFamily: font.mono, color: tc }}>{tv}</div>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* CREATE */}
          {tab === "create" && created && (
            <div style={{ maxWidth: 600, background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 18, padding: "32px 24px", textAlign: "center", animation: "ocpop .2s ease" }}>
              <div style={{ width: 60, height: 60, borderRadius: 17, background: "rgba(124,140,94,.16)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 30, color: "#a3c168", margin: "0 auto" }}>✓</div>
              <div style={{ fontSize: 22, fontWeight: 800, marginTop: 16 }}>Tournament created!</div>
              <div style={{ fontSize: 14, color: "#9a9aa6", marginTop: 4 }}>Your event is scheduled and ready to share.</div>
              <div style={{ background: "#16161b", border: "1px solid rgba(255,255,255,.06)", borderRadius: 14, padding: 16, margin: "20px 0", textAlign: "left", display: "flex", alignItems: "center", gap: 13 }}>
                <div style={{ width: 44, height: 44, borderRadius: 12, background: "rgba(183,148,246,.13)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20, color: "#bda1f7" }}>⚡</div>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 700 }}>{createdName}</div>
                  <div style={{ fontSize: 12.5, color: "#9a9aa6" }}>{createdFmt} · {cVariant} · starts in 10 min</div>
                </div>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button onClick={() => setCreated(false)} className="ocghost" style={{ flex: 1, height: 46, borderRadius: 12, background: "#26262f", border: "1px solid rgba(255,255,255,.07)", color: "#d7d7dd", fontWeight: 600, fontSize: 14 }}>Create another</button>
                <button onClick={openFeatured} style={{ flex: 1.4, height: 46, borderRadius: 12, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: "#1a1024", fontWeight: 800, fontSize: 15 }}>View tournament</button>
              </div>
            </div>
          )}

          {tab === "create" && !created && (
            <div style={{ maxWidth: 600, background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 18, padding: 24 }}>
              <div style={{ fontSize: 20, fontWeight: 800, marginBottom: 4 }}>Create a tournament</div>
              <div style={{ fontSize: 13.5, color: "#9a9aa6", marginBottom: 20 }}>Set up an arena or Swiss event and invite the world.</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                <div>
                  <div style={{ fontSize: 12, color: "#9a9aa6", marginBottom: 6, fontWeight: 600 }}>Name</div>
                  <input defaultValue="alex_knight's Blitz Arena" style={inputSm} />
                </div>
                <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                  <div style={{ flex: 1, minWidth: 120 }}>
                    <div style={{ fontSize: 12, color: "#9a9aa6", marginBottom: 6, fontWeight: 600 }}>Format</div>
                    <div style={{ display: "flex", gap: 6 }}>
                      {["Arena", "Swiss"].map((label) => (
                        <button key={label} onClick={() => setCreateFmt(label)} style={{ flex: 1, padding: "9px 0", borderRadius: 9, fontSize: 13, fontWeight: 600, color: createFmt === label ? "#1a1024" : "#9a9aa6", background: createFmt === label ? "#bda1f7" : "#16161b", border: "1px solid rgba(255,255,255,.06)" }}>{label}</button>
                      ))}
                    </div>
                  </div>
                  <div style={{ flex: 1, minWidth: 120 }}>
                    <div style={{ fontSize: 12, color: "#9a9aa6", marginBottom: 6, fontWeight: 600 }}>Variant</div>
                    <div style={{ position: "relative" }}>
                      <button onClick={() => setVariantOpen((v) => !v)} style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", background: "#16161b", border: "1px solid rgba(255,255,255,.07)", borderRadius: 10, padding: "11px 13px", fontSize: 14, color: "#ececee" }}>
                        {cVariant}<span style={{ color: "#8a8a94", fontSize: 11 }}>{variantOpen ? "▴" : "▾"}</span>
                      </button>
                      {variantOpen && (
                        <div style={{ position: "absolute", top: 48, left: 0, right: 0, background: "#22222b", border: "1px solid rgba(255,255,255,.09)", borderRadius: 11, overflow: "hidden", zIndex: 20, boxShadow: "0 14px 40px rgba(0,0,0,.5)", animation: "ocpop .12s ease" }}>
                          {VARIANTS.map((v) => (
                            <button key={v} onClick={() => pickVariant(v)} className="ocvopt" style={{ width: "100%", textAlign: "left", padding: "10px 13px", fontSize: 13.5, fontWeight: cVariant === v ? 700 : 500, color: cVariant === v ? "#bda1f7" : "#d4d4da", background: cVariant === v ? "rgba(183,148,246,.1)" : "transparent" }}>{v}</button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                  <div style={{ flex: 1, minWidth: 90 }}>
                    <div style={{ fontSize: 12, color: "#9a9aa6", marginBottom: 6, fontWeight: 600 }}>Minutes</div>
                    <input defaultValue="3" style={inputSm} />
                  </div>
                  <div style={{ flex: 1, minWidth: 90 }}>
                    <div style={{ fontSize: 12, color: "#9a9aa6", marginBottom: 6, fontWeight: 600 }}>Increment</div>
                    <input defaultValue="2" style={inputSm} />
                  </div>
                  <div style={{ flex: 1, minWidth: 90 }}>
                    <div style={{ fontSize: 12, color: "#9a9aa6", marginBottom: 6, fontWeight: 600 }}>Duration</div>
                    <input defaultValue="90 min" style={inputSm} />
                  </div>
                </div>
                <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }} onClick={() => setRated((v) => !v)}>
                  <span style={{ width: 40, height: 23, borderRadius: 12, background: rated ? "#bda1f7" : "#33333b", position: "relative", flexShrink: 0, transition: "all .15s", boxShadow: rated ? "inset -17px 0 0 -8px #1a1024" : "inset 17px 0 0 -8px #888" }} />
                  <span style={{ fontSize: 14, fontWeight: 500 }}>Rated</span>
                  <span style={{ fontSize: 12.5, color: "#8a8a94" }}>— results affect player ratings</span>
                </label>
                <button onClick={doCreate} style={{ height: 48, borderRadius: 12, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: "#1a1024", fontWeight: 800, fontSize: 15, marginTop: 6 }}>Create tournament</button>
              </div>
            </div>
          )}
        </div>
      </main>
    );
  }

  // ===== DETAIL VIEW =====
  const d = detailOf();
  const sb = statusBadge(d.status);
  const timerLabel = d.finished ? "Final" : d.status === "upcoming" ? "Starts in" : "Time left";
  const timer = d.finished ? "—" : mmss(secs.current);
  const timerColor = !d.finished && secs.current < 120 ? "#e8746e" : "#ececee";

  const detailIcon: CSSProperties = { width: 56, height: 56, borderRadius: 15, background: "rgba(183,148,246,.16)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 26, color: "#bda1f7", flexShrink: 0 };

  const rows = standings.current.map((s, i) => ({
    name: s.name, rating: s.rating, score: s.score, perf: s.perf,
    fire: s.fire && !d.finished, rank: i + 1, initial: s.name[0].toUpperCase(),
    bg: ["#bda1f7", "#86a25e", "#6fa0c8", "#d8a35e", "#e0976a", "#9bb56a", "#c890e0", "#e0726a"][i % 8],
    rankColor: i === 0 ? "#e8c46a" : i === 1 ? "#c8c8d0" : i === 2 ? "#cd9b6a" : "#6a6a74",
    me: s.name === "alex_knight",
  }));

  const top3 = standings.current.slice(0, 3);
  const order = [1, 0, 2];
  const heights: Record<number, string> = { 0: "78px", 1: "56px", 2: "44px" };
  const medals: Record<number, string> = { 0: "🥇", 1: "🥈", 2: "🥉" };
  const podium = order.map((idx) => {
    const p = top3[idx] || { name: "—", score: 0 };
    return { name: p.name, score: p.score, medal: medals[idx], idx };
  });

  const pairings = PAIRS.map(([w, b, r]) => ({
    white: w, black: b, result: r === "playing" ? "•" : r,
    resStyle: (r === "playing"
      ? { fontSize: 11, color: "#e8746e" }
      : { fontSize: 12, fontWeight: 700, fontFamily: font.mono, color: "#9a9aa6", minWidth: 30, textAlign: "center" }) as CSSProperties,
  }));
  const pairingsLabel = d.finished ? "Final pairings" : "Live pairings";

  const joinStyle: CSSProperties = { height: 40, padding: "0 22px", borderRadius: 11, fontWeight: 800, fontSize: 14, background: joined ? "#26262f" : "linear-gradient(140deg,#bda1f7,#9a73ef)", color: joined ? "#c3c3cb" : "#1a1024", border: joined ? "1px solid rgba(255,255,255,.08)" : "none" };
  const berserkStyle: CSSProperties = { height: 30, padding: "0 16px", borderRadius: 9, fontWeight: 700, fontSize: 12, background: berserk ? "rgba(224,151,106,.18)" : "#22222b", color: berserk ? "#e0976a" : "#8a8a94", border: "1px solid " + (berserk ? "rgba(224,151,106,.35)" : "rgba(255,255,255,.06)") };

  return (
    <main style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", padding: "18px 18px 48px", width: "100%" }}>
      <div style={{ width: "100%", maxWidth: 1080 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <button onClick={backList} style={{ fontSize: 13, color: "#9a9aa6", alignSelf: "flex-start" }}>← All tournaments</button>

          {/* HEADER CARD */}
          <div style={{ background: "linear-gradient(120deg,#241c33,#1a1a21)", border: "1px solid rgba(183,148,246,.2)", borderRadius: 18, padding: 22, display: "flex", flexWrap: "wrap", gap: 18, alignItems: "center" }}>
            <div style={detailIcon}>{d.icon}</div>
            <div style={{ flex: 1, minWidth: 220 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                <span style={{ fontSize: 23, fontWeight: 800, letterSpacing: "-.02em" }}>{d.name}</span>
                <span style={sb.style}>{sb.badge}</span>
              </div>
              <div style={{ fontSize: 13.5, color: "#9a9aa6", marginTop: 3 }}>{d.format} · {d.players} players</div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <div style={{ textAlign: "center" }}>
                <div style={{ fontSize: 11, color: "#8a8a94" }}>{timerLabel}</div>
                <div style={{ fontSize: 24, fontWeight: 800, fontFamily: font.mono, color: timerColor }}>{timer}</div>
              </div>
              {!d.finished && (
                <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                  <button onClick={() => setJoined((v) => !v)} style={joinStyle}>{joined ? "✓ Joined" : "Join"}</button>
                  <button onClick={() => setBerserk((v) => !v)} style={berserkStyle}>⚡ Berserk</button>
                </div>
              )}
            </div>
          </div>

          {/* PODIUM (finished) */}
          {d.finished && (
            <div style={{ display: "flex", gap: 14, alignItems: "flex-end", justifyContent: "center", padding: "8px 0 4px" }}>
              {podium.map((p, k) => (
                <div key={k} style={{ display: "flex", flexDirection: "column", alignItems: "center", width: 120 }}>
                  <div style={{ fontSize: 30 }}>{p.medal}</div>
                  <div style={{ fontSize: 14, fontWeight: 700, marginTop: 8 }}>{p.name}</div>
                  <div style={{ fontSize: 12, color: "#86a25e", fontFamily: font.mono }}>{p.score} pts</div>
                  <div style={{ width: "100%", height: heights[p.idx], marginTop: 10, borderRadius: "10px 10px 0 0", background: p.idx === 0 ? "linear-gradient(#bda1f7,#9a73ef)" : p.idx === 1 ? "#3a3a44" : "#33333b" }} />
                </div>
              ))}
            </div>
          )}

          <div style={{ display: "flex", flexWrap: "wrap", gap: 18, alignItems: "flex-start" }}>
            {/* STANDINGS */}
            <div style={{ flex: "2 1 440px", minWidth: 300, background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 16, overflow: "hidden" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "13px 16px", borderBottom: "1px solid rgba(255,255,255,.05)" }}>
                <span style={{ fontSize: 15, fontWeight: 700 }}>Standings</span>
                <span style={{ fontSize: 12, color: "#8a8a94", fontFamily: font.mono }}>{d.players} players</span>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "34px 1fr 56px 56px", padding: "8px 16px", fontSize: 11, fontWeight: 600, color: "#6a6a74", letterSpacing: ".04em", textTransform: "uppercase", borderBottom: "1px solid rgba(255,255,255,.04)" }}>
                <span>#</span><span>Player</span><span style={{ textAlign: "right" }}>Perf</span><span style={{ textAlign: "right" }}>Score</span>
              </div>
              <div style={{ maxHeight: 420, overflowY: "auto" }}>
                {rows.map((s) => (
                  <div key={s.name} className="ocrow" style={{ display: "grid", gridTemplateColumns: "34px 1fr 56px 56px", alignItems: "center", padding: "9px 16px", borderBottom: "1px solid rgba(255,255,255,.03)", background: s.me ? "rgba(183,148,246,.08)" : "transparent" }}>
                    <span style={{ fontSize: 13, fontWeight: 700, fontFamily: font.mono, color: s.rankColor }}>{s.rank}</span>
                    <div style={{ display: "flex", alignItems: "center", gap: 9, minWidth: 0 }}>
                      <div style={{ width: 28, height: 28, borderRadius: 7, background: s.bg, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 700, color: "#1a1024", flexShrink: 0 }}>{s.initial}</div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13.5, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{s.name} {s.fire && <span style={{ color: "#e0976a" }}>🔥</span>}</div>
                        <div style={{ fontSize: 11, color: "#8a8a94", fontFamily: font.mono }}>{s.rating}</div>
                      </div>
                    </div>
                    <span style={{ fontSize: 12.5, color: "#9a9aa6", fontFamily: font.mono, textAlign: "right", alignSelf: "center" }}>{s.perf}</span>
                    <span style={{ fontSize: 15, fontWeight: 700, fontFamily: font.mono, color: "#cdb8f5", textAlign: "right", alignSelf: "center" }}>{s.score}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* PAIRINGS */}
            <div style={{ flex: "1 1 280px", minWidth: 260, background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 16, overflow: "hidden" }}>
              <div style={{ padding: "13px 16px", fontSize: 15, fontWeight: 700, borderBottom: "1px solid rgba(255,255,255,.05)" }}>{pairingsLabel}</div>
              <div>
                {pairings.map((p, i) => (
                  <Link key={i} to="/watch" className="ocrow" style={{ display: "flex", alignItems: "center", gap: 8, padding: "11px 16px", borderBottom: "1px solid rgba(255,255,255,.03)" }}>
                    <span style={{ flex: 1, fontSize: 12.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", textAlign: "right" }}>{p.white}</span>
                    <span style={p.resStyle}>{p.result}</span>
                    <span style={{ flex: 1, fontSize: 12.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.black}</span>
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
