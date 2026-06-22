// Community — ported from Community.dc.html.
// Profile / Leaderboards / Players / Teams / Forum / Inbox tabs.
// DCLogic class -> function component; renderVals data kept verbatim.
import { CSSProperties, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import { useSession } from "../lib/session";
import { color, font } from "../theme/tokens";

const ago = (ts: number) => {
  const s = Math.max(1, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return s + "s";
  if (s < 3600) return Math.floor(s / 60) + "m";
  if (s < 86400) return Math.floor(s / 3600) + "h";
  return Math.floor(s / 86400) + "d";
};

type Tab = "profile" | "leaders" | "players" | "teams" | "forum" | "inbox";

const AVATAR_BGS = ["#bda1f7", "#86a25e", "#6fa0c8", "#d8a35e", "#e0976a", "#9bb56a", "#c890e0", "#e0726a"];
const avatarBg = (i: number) => AVATAR_BGS[i % 8];

const TABS: [Tab, string][] = [
  ["profile", "Profile"], ["leaders", "Leaderboards"], ["players", "Players"],
  ["teams", "Teams"], ["forum", "Forum"], ["inbox", "Inbox"],
];

const resCol: Record<string, string> = { win: "#86a25e", loss: "#e0726a", draw: "#8a8a94" };

const card: CSSProperties = { background: color.surface, border: `1px solid ${color.border}`, borderRadius: 16 };

export default function Community() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const messageTo = params.get("to");

  const [tab, setTab] = useState<Tab>(messageTo ? "inbox" : "profile");
  const [lbTab, setLbTab] = useState("Blitz");
  const [search, setSearch] = useState("");
  const [teamId, setTeamId] = useState<number | null>(null);

  const changeTab = (t: Tab) => { setTab(t); setTeamId(null); if (messageTo) { params.delete("to"); setParams(params, { replace: true }); } };

  return (
    <main style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", padding: "18px 18px 48px", width: "100%" }}>
      <div style={{ width: "100%", maxWidth: 1120 }}>
        {/* TABS */}
        <div style={{ display: "flex", gap: 4, marginBottom: 18, borderBottom: `1px solid ${color.border}`, overflowX: "auto", scrollbarWidth: "none" }}>
          {TABS.map(([m, label]) => (
            <button key={m} className="octab" onClick={() => changeTab(m)} style={{ padding: "11px 15px", fontSize: 14, fontWeight: 600, whiteSpace: "nowrap", color: tab === m ? "#ececee" : "#8a8a94", borderBottom: `2px solid ${tab === m ? "#bda1f7" : "transparent"}`, marginBottom: -1, transition: "all .12s" }}>{label}</button>
          ))}
        </div>

        {tab === "profile" && <Profile navigate={navigate} />}
        {tab === "leaders" && <Leaderboards lbTab={lbTab} setLbTab={setLbTab} />}
        {tab === "players" && <Players search={search} setSearch={setSearch} />}
        {tab === "teams" && <Teams teamId={teamId} setTeamId={setTeamId} />}
        {tab === "forum" && <Forum />}
        {tab === "inbox" && <Inbox initialTo={messageTo} />}
      </div>
    </main>
  );
}

// ----- PROFILE -----
function Profile({ navigate }: { navigate: ReturnType<typeof useNavigate> }) {
  const { user } = useSession();
  const [data, setData] = useState<any>(null);
  useEffect(() => { if (user) api.profile(user.username).then(setData).catch(() => {}); }, [user]);
  if (!user) return <div style={{ ...card, padding: 22, color: color.textMute, fontSize: 14 }}>Sign in to view your profile.</div>;

  const joined = new Date(user.created_at).toLocaleDateString(undefined, { year: "numeric", month: "short" });
  const cats: [string, string][] = [["bullet", "Bullet"], ["blitz", "Blitz"], ["rapid", "Rapid"], ["classical", "Classical"], ["puzzle", "Puzzle"]];
  const games: any[] = data?.recentGames || [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 18, alignItems: "center", ...card, padding: "20px 22px" }}>
        <div style={{ width: 78, height: 78, borderRadius: 18, background: "linear-gradient(135deg,#3a3a46,#26262e)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 34, fontWeight: 800, color: "#cdb8f5", border: "1px solid rgba(255,255,255,.07)", flexShrink: 0 }}>{user.username[0].toUpperCase()}</div>
        <div style={{ flex: 1, minWidth: 220 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span style={{ fontSize: 24, fontWeight: 800, letterSpacing: "-.02em" }}>{user.username}</span>
            {user.country && <span style={{ fontSize: 11, fontWeight: 700, color: "#9a9aa6", background: "#262630", borderRadius: 5, padding: "3px 7px", fontFamily: font.mono }}>{user.country}</span>}
          </div>
          <div style={{ fontSize: 13.5, color: "#9a9aa6", marginTop: 4 }}>Member since {joined}</div>
          {data && <div style={{ display: "flex", gap: 18, marginTop: 10 }}>
            <span style={{ fontSize: 13, color: "#c3c3cb" }}><b style={{ fontFamily: font.mono }}>{data.followers}</b> <span style={{ color: "#8a8a94" }}>followers</span></span>
            <span style={{ fontSize: 13, color: "#c3c3cb" }}><b style={{ fontFamily: font.mono }}>{data.following}</b> <span style={{ color: "#8a8a94" }}>following</span></span>
          </div>}
        </div>
        <div style={{ display: "flex", gap: 9 }}>
          <button onClick={() => navigate(`/user/${user.username}`)} className="ocghost" style={{ height: 42, padding: "0 18px", borderRadius: 11, fontWeight: 700, fontSize: 13.5, display: "flex", alignItems: "center", background: "#26262f", color: "#c3c3cb", border: "1px solid rgba(255,255,255,.08)" }}>View full profile</button>
          <button onClick={() => navigate("/settings")} className="ocghost" style={{ height: 42, padding: "0 18px", borderRadius: 11, fontWeight: 700, fontSize: 13.5, display: "flex", alignItems: "center", background: "#26262f", color: "#c3c3cb", border: "1px solid rgba(255,255,255,.08)" }}>Edit profile</button>
        </div>
      </div>

      {/* real ratings */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(150px,1fr))", gap: 12 }}>
        {cats.map(([key, label]) => {
          const r = user.ratings[key];
          const has = r && r.games > 0;
          return (
            <div key={key} style={{ background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 13, padding: "13px 15px" }}>
              <div style={{ fontSize: 12.5, color: "#9a9aa6", fontWeight: 600 }}>{label}</div>
              <div style={{ fontSize: 26, fontWeight: 800, fontFamily: font.mono, marginTop: 3, color: has ? "#ececee" : "#5e5e68" }}>{has ? Math.round(r.rating) : "—"}</div>
              <div style={{ fontSize: 11.5, color: "#6a6a74", fontFamily: font.mono }}>{has ? `${r.games} games` : "unrated"}</div>
            </div>
          );
        })}
      </div>

      {/* real recent games */}
      <div style={{ ...card, overflow: "hidden" }}>
        <div style={{ padding: "14px 16px", borderBottom: "1px solid rgba(255,255,255,.05)", fontSize: 15, fontWeight: 700 }}>Recent games</div>
        {games.length === 0 ? (
          <div style={{ padding: 20, color: color.textFaint, fontSize: 13.5 }}>No games yet.</div>
        ) : games.map((g) => {
          const isWhite = g.white_id != null ? g.white_id === user.id : g.white_name === user.username;
          const opp = isWhite ? g.black_name : g.white_name;
          const won = (isWhite && g.result === "1-0") || (!isWhite && g.result === "0-1");
          const draw = g.result === "1/2-1/2";
          const res = draw ? "draw" : won ? "win" : "loss";
          return (
            <div key={g.id} style={{ display: "grid", gridTemplateColumns: "20px 1fr auto", gap: 11, alignItems: "center", padding: "11px 16px", borderBottom: "1px solid rgba(255,255,255,.03)" }}>
              <span style={{ fontSize: 11, fontWeight: 800, fontFamily: font.mono, color: resCol[res] }}>{draw ? "½" : won ? "W" : "L"}</span>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>vs {opp}</div>
                <div style={{ fontSize: 12, color: "#8a8a94" }}>{g.category} · {g.time_control}</div>
              </div>
              <div style={{ fontSize: 13, fontWeight: 600, color: resCol[res], textAlign: "right" }}>{draw ? "Draw" : won ? "Won" : "Lost"}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ----- LEADERBOARDS -----
function Leaderboards({ lbTab, setLbTab }: { lbTab: string; setLbTab: (v: string) => void }) {
  const navigate = useNavigate();
  const lbTabs = ["Bullet", "Blitz", "Rapid", "Classical"];
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => { setRows(null); api.leaderboard(lbTab.toLowerCase(), 50).then((r) => setRows(r.players)).catch(() => setRows([])); }, [lbTab]);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {lbTabs.map((label) => (
          <button key={label} onClick={() => setLbTab(label)} style={{ padding: "9px 16px", fontSize: 13.5, fontWeight: 600, borderRadius: 10, color: lbTab === label ? "#1a1024" : "#9a9aa6", background: lbTab === label ? "#bda1f7" : "#1c1c23", border: `1px solid ${lbTab === label ? "transparent" : "rgba(255,255,255,.06)"}` }}>{label}</button>
        ))}
      </div>
      <div style={{ ...card, overflow: "hidden" }}>
        {rows === null ? <div style={{ padding: 22, color: color.textMute, fontSize: 13.5 }}>Loading…</div>
          : rows.length === 0 ? <div style={{ padding: 22, color: color.textFaint, fontSize: 13.5 }}>No ranked players yet — play 5+ rated {lbTab.toLowerCase()} games to appear here.</div>
          : rows.map((p: any, i: number) => {
          const rankColor = i === 0 ? "#e8c46a" : i === 1 ? "#c8c8d0" : i === 2 ? "#cd9b6a" : "#6a6a74";
          return (
            <button key={p.username + i} onClick={() => navigate(`/user/${p.username}`)} className="ocrow" style={{ width: "100%", textAlign: "left", display: "flex", alignItems: "center", gap: 13, padding: "12px 18px", borderBottom: "1px solid rgba(255,255,255,.03)" }}>
              <span style={{ fontSize: 14, fontWeight: 700, fontFamily: font.mono, width: 24, color: rankColor }}>{i + 1}</span>
              <div style={{ width: 34, height: 34, borderRadius: 9, background: avatarBg(i), display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 700, color: "#1a1024" }}>{p.username[0].toUpperCase()}</div>
              <span style={{ fontSize: 10, fontWeight: 700, color: "#9a9aa6", background: "#262630", borderRadius: 4, padding: "2px 6px", fontFamily: font.mono }}>{p.country || "··"}</span>
              <span style={{ flex: 1, fontSize: 14, fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.username}</span>
              <span style={{ fontSize: 15, fontWeight: 700, fontFamily: font.mono, color: "#cdb8f5", width: 54, textAlign: "right" }}>{Math.round(p.rating)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ----- PLAYERS -----
function Players({ search, setSearch }: { search: string; setSearch: (v: string) => void }) {
  const navigate = useNavigate();
  const [rows, setRows] = useState<{ username: string; country: string | null; rating: number | null }[] | null>(null);
  useEffect(() => {
    const t = setTimeout(() => api.players(search.trim() || undefined).then((r) => setRows(r.players)).catch(() => setRows([])), 250);
    return () => clearTimeout(t);
  }, [search]);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, background: "#1c1c23", border: "1px solid rgba(255,255,255,.07)", borderRadius: 13, padding: "4px 4px 4px 16px", maxWidth: 480 }}>
        <span style={{ color: "#6a6a74", fontSize: 16 }}>⌕</span>
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search players…" style={{ flex: 1, background: "transparent", border: "none", outline: "none", padding: "11px 6px", fontSize: 14, color: "#ececee" }} />
      </div>
      {rows === null ? <div style={{ color: color.textMute, fontSize: 13.5 }}>Loading…</div>
        : rows.length === 0 ? <div style={{ color: color.textFaint, fontSize: 13.5 }}>No players found.</div>
        : <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(240px,1fr))", gap: 12 }}>
          {rows.map((p, i) => (
            <button key={p.username + i} onClick={() => navigate(`/user/${p.username}`)} className="occard" style={{ textAlign: "left", display: "flex", alignItems: "center", gap: 12, background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 13, padding: "13px 15px" }}>
              <div style={{ width: 40, height: 40, borderRadius: 10, background: avatarBg(i), display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, fontWeight: 700, color: "#1a1024", flexShrink: 0 }}>{p.username[0].toUpperCase()}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.username}</div>
                <div style={{ fontSize: 12, color: "#8a8a94" }}>{p.country || "··"} · <span style={{ fontFamily: font.mono }}>{p.rating ? Math.round(p.rating) : "—"}</span></div>
              </div>
            </button>
          ))}
        </div>}
    </div>
  );
}

// ----- TEAMS -----
function Teams({ teamId, setTeamId }: { teamId: number | null; setTeamId: (v: number | null) => void }) {
  const { user } = useSession();
  const navigate = useNavigate();
  const [teams, setTeams] = useState<any[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [nt, setNt] = useState({ name: "", description: "" });
  const [err, setErr] = useState("");

  const loadList = () => api.teams().then((r) => setTeams(r.teams)).catch(() => setTeams([]));
  useEffect(() => { if (teamId == null) loadList(); }, [teamId]);

  const submitTeam = async () => {
    setErr("");
    if (!nt.name.trim()) return;
    try { const { id } = await api.createTeam(nt.name.trim(), nt.description.trim()); setCreating(false); setNt({ name: "", description: "" }); setTeamId(id); }
    catch (e: any) { setErr(e.message); }
  };

  if (teamId != null) return <TeamDetail id={teamId} back={() => setTeamId(null)} navigate={navigate} />;

  if (creating) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 560, ...card, borderRadius: 14, padding: 18 }}>
        <div style={{ fontSize: 16, fontWeight: 800 }}>New team</div>
        <input value={nt.name} onChange={(e) => setNt({ ...nt, name: e.target.value })} placeholder="Team name" maxLength={60} style={{ height: 44, borderRadius: 11, background: color.inset, border: `1px solid ${color.border}`, color: color.text, padding: "0 14px", fontSize: 14, outline: "none" }} />
        <textarea value={nt.description} onChange={(e) => setNt({ ...nt, description: e.target.value })} placeholder="What's this team about?" maxLength={2000} style={{ minHeight: 100, borderRadius: 11, background: color.inset, border: `1px solid ${color.border}`, color: color.text, padding: 12, fontSize: 14, outline: "none", resize: "vertical", fontFamily: "inherit" }} />
        {err && <div style={{ color: "#e0726a", fontSize: 13 }}>{err}</div>}
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={() => setCreating(false)} style={{ flex: 1, height: 44, borderRadius: 11, background: color.raised2, border: `1px solid ${color.border}`, color: "#d7d7dd", fontWeight: 600 }}>Cancel</button>
          <button onClick={submitTeam} style={{ flex: 1.6, height: 44, borderRadius: 11, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: color.accentInk, fontWeight: 800 }}>Create team</button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ fontSize: 14, fontWeight: 700 }}>Teams</div>
        {user && <button onClick={() => { setErr(""); setCreating(true); }} style={{ padding: "8px 15px", borderRadius: 9, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: "#1a1024", fontWeight: 700, fontSize: 12.5 }}>＋ New team</button>}
      </div>
      {teams === null ? <div style={{ color: color.textMute, fontSize: 13.5 }}>Loading…</div>
        : teams.length === 0 ? <div style={{ ...card, padding: "18px 16px", color: color.textFaint, fontSize: 13.5 }}>No teams yet{user ? " — create the first one." : " — sign in to create one."}</div>
        : <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(260px,1fr))", gap: 14 }}>
          {teams.map((t, i) => (
            <button key={t.id} onClick={() => setTeamId(t.id)} className="occard" style={{ textAlign: "left", background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 14, padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div style={{ width: 44, height: 44, borderRadius: 12, background: avatarBg(i), display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, fontWeight: 800, color: "#1a1024" }}>{t.name[0].toUpperCase()}</div>
                <div style={{ minWidth: 0 }}><div style={{ fontSize: 15.5, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{t.name}</div><div style={{ fontSize: 12, color: "#8a8a94", fontFamily: font.mono }}>{t.members} member{t.members === 1 ? "" : "s"}</div></div>
              </div>
              {t.description && <div style={{ fontSize: 13, color: "#9a9aa6", lineHeight: 1.45, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{t.description}</div>}
            </button>
          ))}
        </div>}
    </div>
  );
}

function TeamDetail({ id, back, navigate }: { id: number; back: () => void; navigate: ReturnType<typeof useNavigate> }) {
  const { user } = useSession();
  const [data, setData] = useState<{ team: any; members: any[]; isMember: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => api.team(id).then(setData).catch(() => {});
  useEffect(() => { load(); }, [id]);
  if (!data) return <div style={{ color: color.textMute }}>Loading…</div>;
  const { team, members, isMember } = data;
  const isLeader = !!user && team.leader_id === user.id;
  const toggle = async () => {
    setBusy(true);
    try { isMember ? await api.leaveTeam(id) : await api.joinTeam(id); await load(); }
    catch {} finally { setBusy(false); }
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <button onClick={back} style={{ fontSize: 13, color: "#9a9aa6", alignSelf: "flex-start" }}>← All teams</button>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "center", ...card, padding: 20 }}>
        <div style={{ width: 60, height: 60, borderRadius: 14, background: avatarBg(0), display: "flex", alignItems: "center", justifyContent: "center", fontSize: 26, fontWeight: 800, color: "#1a1024", flexShrink: 0 }}>{team.name[0].toUpperCase()}</div>
        <div style={{ flex: 1, minWidth: 200 }}>
          <div style={{ fontSize: 21, fontWeight: 800 }}>{team.name}</div>
          {team.description && <div style={{ fontSize: 13, color: "#9a9aa6", marginTop: 3 }}>{team.description}</div>}
          <div style={{ fontSize: 12.5, color: "#8a8a94", marginTop: 6, fontFamily: font.mono }}>{members.length} member{members.length === 1 ? "" : "s"}{team.leader_name && ` · led by ${team.leader_name}`}</div>
        </div>
        {user && (
          <button onClick={toggle} disabled={busy || isLeader} title={isLeader ? "You lead this team" : ""} style={{ height: 42, padding: "0 20px", borderRadius: 11, background: isMember ? color.raised2 : "linear-gradient(140deg,#bda1f7,#9a73ef)", color: isMember ? "#d7d7dd" : "#1a1024", border: isMember ? `1px solid ${color.border}` : "none", fontWeight: 700, fontSize: 14, opacity: isLeader ? 0.6 : 1 }}>{isLeader ? "Leader" : isMember ? "Leave team" : "Join team"}</button>
        )}
      </div>
      <div style={{ ...card, overflow: "hidden" }}>
        <div style={{ padding: "13px 16px", fontSize: 14, fontWeight: 700, borderBottom: "1px solid rgba(255,255,255,.05)" }}>Members</div>
        {members.map((m, i) => (
          <button key={m.username} onClick={() => navigate(`/user/${m.username}`)} className="ocrow" style={{ width: "100%", textAlign: "left", display: "flex", alignItems: "center", gap: 12, padding: "11px 16px", borderBottom: "1px solid rgba(255,255,255,.03)" }}>
            <div style={{ width: 32, height: 32, borderRadius: 8, background: avatarBg(i), display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700, color: "#1a1024" }}>{m.username[0].toUpperCase()}</div>
            <span style={{ flex: 1, fontSize: 13.5, fontWeight: 500 }}>{m.username}</span>
            <span style={{ fontSize: 11.5, color: m.role === "leader" ? "#cdb8f5" : "#8a8a94" }}>{m.role === "leader" ? "Leader" : "Member"}</span>
            <span style={{ fontSize: 13, fontFamily: font.mono, color: "#cdb8f5", width: 44, textAlign: "right" }}>{m.rating ? Math.round(m.rating) : "—"}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ----- FORUM -----
const FORUM_CATEGORIES = ["general", "openings", "endgames", "offtopic"];

function Forum() {
  const { user } = useSession();
  const [threads, setThreads] = useState<any[] | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [detail, setDetail] = useState<{ thread: any; posts: any[] } | null>(null);
  const [composing, setComposing] = useState(false);
  const [nc, setNc] = useState({ category: "general", title: "", body: "" });
  const [reply, setReply] = useState("");
  const [err, setErr] = useState("");
  const [cats, setCats] = useState<Record<string, number>>({});
  const [activeCat, setActiveCat] = useState<string | null>(null);

  const loadList = (cat?: string | null) => api.forumThreads(cat || undefined).then((r) => setThreads(r.threads)).catch(() => setThreads([]));
  useEffect(() => { loadList(activeCat); }, [activeCat]);
  useEffect(() => { api.forumCategories().then((r) => { const m: Record<string, number> = {}; for (const c of r.categories) m[c.category] = c.n; setCats(m); }).catch(() => {}); }, [threads]);
  const open = (id: number) => { setOpenId(id); setDetail(null); api.forumThread(id).then(setDetail).catch(() => {}); };

  const submitThread = async () => {
    setErr("");
    if (!nc.title.trim() || !nc.body.trim()) return;
    try { const { id } = await api.createThread(nc.category, nc.title.trim(), nc.body.trim()); setComposing(false); setNc({ category: "general", title: "", body: "" }); await loadList(); open(id); }
    catch (e: any) { setErr(e.message); }
  };
  const submitReply = async () => {
    if (!reply.trim() || openId == null) return;
    try { await api.replyThread(openId, reply.trim()); setReply(""); api.forumThread(openId).then(setDetail); loadList(); }
    catch (e: any) { setErr(e.message); }
  };

  // ---- thread detail ----
  if (openId != null) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 760 }}>
        <button onClick={() => { setOpenId(null); setDetail(null); }} style={{ fontSize: 13, color: "#9a9aa6", alignSelf: "flex-start" }}>← Forum</button>
        {!detail ? <div style={{ color: color.textMute }}>Loading…</div> : (
          <>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800, letterSpacing: "-.01em" }}>{detail.thread.title}</h1>
            <div style={{ display: "flex", gap: 13, ...card, borderRadius: 14, padding: "15px 16px" }}>
              <div style={{ width: 38, height: 38, borderRadius: 10, background: avatarBg(1), display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, fontWeight: 700, color: "#1a1024", flexShrink: 0 }}>{(detail.thread.author_name[0] || "?").toUpperCase()}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}><span style={{ fontSize: 13.5, fontWeight: 600 }}>{detail.thread.author_name}</span><span style={{ fontSize: 11.5, color: "#6a6a74" }}>{ago(detail.thread.created_at)} ago · {detail.thread.category}</span></div>
                <div style={{ fontSize: 14, lineHeight: 1.55, color: "#cfcfd6", marginTop: 5, whiteSpace: "pre-wrap" }}>{detail.thread.body}</div>
              </div>
            </div>
            {detail.posts.map((p, i) => (
              <div key={p.id} style={{ display: "flex", gap: 13, ...card, borderRadius: 14, padding: "15px 16px" }}>
                <div style={{ width: 38, height: 38, borderRadius: 10, background: avatarBg(i + 2), display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, fontWeight: 700, color: "#1a1024", flexShrink: 0 }}>{(p.author_name[0] || "?").toUpperCase()}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}><span style={{ fontSize: 13.5, fontWeight: 600 }}>{p.author_name}</span><span style={{ fontSize: 11.5, color: "#6a6a74" }}>{ago(p.created_at)} ago</span></div>
                  <div style={{ fontSize: 14, lineHeight: 1.55, color: "#cfcfd6", marginTop: 5, whiteSpace: "pre-wrap" }}>{p.body}</div>
                </div>
              </div>
            ))}
            {user ? (
              <div style={{ display: "flex", gap: 8, ...card, borderRadius: 14, padding: "8px 8px 8px 16px" }}>
                <input value={reply} onChange={(e) => setReply(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submitReply()} placeholder="Write a reply…" style={{ flex: 1, background: "transparent", border: "none", outline: "none", fontSize: 14, color: "#ececee" }} />
                <button onClick={submitReply} style={{ padding: "0 18px", borderRadius: 10, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: "#1a1024", fontWeight: 700, fontSize: 13.5 }}>Post</button>
              </div>
            ) : <div style={{ ...card, borderRadius: 14, padding: "14px 16px", color: color.textMute, fontSize: 13.5 }}>Sign in to reply.</div>}
            {err && <div style={{ color: "#e0726a", fontSize: 13 }}>{err}</div>}
          </>
        )}
      </div>
    );
  }

  // ---- compose ----
  if (composing) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 620, ...card, borderRadius: 14, padding: 18 }}>
        <div style={{ fontSize: 16, fontWeight: 800 }}>New thread</div>
        <div style={{ display: "flex", gap: 7 }}>
          {FORUM_CATEGORIES.map((c) => (
            <button key={c} onClick={() => setNc({ ...nc, category: c })} style={{ padding: "7px 13px", borderRadius: 9, fontSize: 13, fontWeight: 600, textTransform: "capitalize", background: nc.category === c ? color.accent : color.inset, color: nc.category === c ? color.accentInk : color.textDim, border: `1px solid ${color.border}` }}>{c}</button>
          ))}
        </div>
        <input value={nc.title} onChange={(e) => setNc({ ...nc, title: e.target.value })} placeholder="Title" maxLength={140} style={{ height: 44, borderRadius: 11, background: color.inset, border: `1px solid ${color.border}`, color: color.text, padding: "0 14px", fontSize: 14, outline: "none" }} />
        <textarea value={nc.body} onChange={(e) => setNc({ ...nc, body: e.target.value })} placeholder="Say something…" style={{ minHeight: 120, borderRadius: 11, background: color.inset, border: `1px solid ${color.border}`, color: color.text, padding: 12, fontSize: 14, outline: "none", resize: "vertical", fontFamily: "inherit" }} />
        {err && <div style={{ color: "#e0726a", fontSize: 13 }}>{err}</div>}
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={() => setComposing(false)} style={{ flex: 1, height: 44, borderRadius: 11, background: color.raised2, border: `1px solid ${color.border}`, color: "#d7d7dd", fontWeight: 600 }}>Cancel</button>
          <button onClick={submitThread} style={{ flex: 1.6, height: 44, borderRadius: 11, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: color.accentInk, fontWeight: 800 }}>Post thread</button>
        </div>
      </div>
    );
  }

  // ---- list ----
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 18, alignItems: "flex-start" }}>
      <div style={{ flex: "1 1 220px", minWidth: 200, maxWidth: 280, ...card, overflow: "hidden" }}>
        <div style={{ padding: "13px 16px", fontSize: 14, fontWeight: 700, borderBottom: "1px solid rgba(255,255,255,.05)" }}>Categories</div>
        <button onClick={() => setActiveCat(null)} className="ocrow" style={{ width: "100%", textAlign: "left", display: "flex", alignItems: "center", gap: 11, padding: "12px 16px", borderBottom: "1px solid rgba(255,255,255,.03)", background: activeCat === null ? color.inset : "transparent" }}>
          <div style={{ flex: 1, fontSize: 13.5, fontWeight: 600 }}>All threads</div>
          <span style={{ fontSize: 11.5, color: "#8a8a94", fontFamily: font.mono }}>{Object.values(cats).reduce((a, b) => a + b, 0)}</span>
        </button>
        {FORUM_CATEGORIES.map((c) => (
          <button key={c} onClick={() => setActiveCat(c)} className="ocrow" style={{ width: "100%", textAlign: "left", display: "flex", alignItems: "center", gap: 11, padding: "12px 16px", borderBottom: "1px solid rgba(255,255,255,.03)", background: activeCat === c ? color.inset : "transparent" }}>
            <div style={{ flex: 1, fontSize: 13.5, fontWeight: 600, textTransform: "capitalize" }}>{c}</div>
            <span style={{ fontSize: 11.5, color: "#8a8a94", fontFamily: font.mono }}>{cats[c] || 0}</span>
          </button>
        ))}
      </div>
      <div style={{ flex: "2 1 420px", minWidth: 300, ...card, overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 16px", borderBottom: "1px solid rgba(255,255,255,.05)" }}>
          <span style={{ fontSize: 14, fontWeight: 700 }}>Recent threads</span>
          {user && <button onClick={() => { setErr(""); setComposing(true); }} style={{ padding: "7px 14px", borderRadius: 9, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: color.accentInk, fontWeight: 700, fontSize: 12.5 }}>New thread</button>}
        </div>
        {threads === null ? (
          <div style={{ padding: 22, color: color.textMute, fontSize: 13.5 }}>Loading…</div>
        ) : threads.length === 0 ? (
          <div style={{ padding: 22, color: color.textFaint, fontSize: 13.5 }}>No threads yet — start the first one.</div>
        ) : threads.map((t) => (
          <button key={t.id} onClick={() => open(t.id)} className="ocrow" style={{ width: "100%", textAlign: "left", display: "flex", alignItems: "center", gap: 12, padding: "13px 16px", borderBottom: "1px solid rgba(255,255,255,.03)" }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{t.title}</div>
              <div style={{ fontSize: 12, color: "#8a8a94" }}>{t.author_name} · in {t.category} · {ago(t.last_at)} ago</div>
            </div>
            <div style={{ textAlign: "right", flexShrink: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 700, fontFamily: font.mono, color: "#cdb8f5" }}>{t.replies}</div>
              <div style={{ fontSize: 11, color: "#6a6a74" }}>replies</div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

// ----- INBOX -----
function Inbox({ initialTo }: { initialTo?: string | null }) {
  const { user } = useSession();
  const [convos, setConvos] = useState<any[] | null>(null);
  const [active, setActive] = useState<string | null>(initialTo || null);
  const [thread, setThread] = useState<{ partner: any; messages: any[]; me: number } | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState("");

  const loadConvos = () => api.conversations().then((r) => setConvos(r.conversations)).catch(() => setConvos([]));
  useEffect(() => { if (user) loadConvos(); }, [user]);
  // poll the open thread so replies arrive without a refresh
  useEffect(() => {
    setErr("");
    if (!active) { setThread(null); return; }
    let alive = true;
    const load = () => api.messages(active).then((d) => { if (alive) { setThread(d); setErr(""); } }).catch((e) => { if (alive && !thread) setErr(e.message === "not found" ? `No player “${active}”.` : "Couldn't load this conversation."); });
    load();
    const t = setInterval(load, 5000);
    return () => { alive = false; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const send = async () => {
    if (!active || !draft.trim()) return;
    setSending(true);
    setErr("");
    try { await api.sendMessage(active, draft.trim()); setDraft(""); const d = await api.messages(active); setThread(d); loadConvos(); }
    catch (e: any) { setErr(e.message || "Couldn't send message"); }
    finally { setSending(false); }
  };

  if (!user) return <div style={{ ...card, padding: 22, color: color.textMute, fontSize: 14 }}>Sign in to read and send messages.</div>;

  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "stretch", height: 520 }}>
      <div style={{ flex: "1 1 240px", minWidth: 220, maxWidth: 320, ...card, overflow: "hidden", display: "flex", flexDirection: "column" }}>
        <div style={{ padding: "13px 16px", fontSize: 14, fontWeight: 700, borderBottom: "1px solid rgba(255,255,255,.05)" }}>Messages</div>
        <div style={{ overflowY: "auto", flex: 1 }}>
          {convos === null ? <div style={{ padding: 16, color: color.textMute, fontSize: 13 }}>Loading…</div>
            : convos.length === 0 ? <div style={{ padding: 16, color: color.textFaint, fontSize: 13 }}>No messages yet. Open a player's profile to start a conversation.</div>
            : convos.map((c, i) => {
              const isUnread = c.unread > 0 && active !== c.username;
              return (
                <button key={c.other_id} onClick={() => setActive(c.username)} className="ocrow" style={{ display: "flex", alignItems: "center", gap: 11, width: "100%", padding: "11px 14px", borderBottom: "1px solid rgba(255,255,255,.03)", background: active === c.username ? "rgba(183,148,246,.08)" : "transparent" }}>
                  <div style={{ width: 38, height: 38, borderRadius: 10, background: avatarBg(i), display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, fontWeight: 700, color: "#1a1024", flexShrink: 0 }}>{c.username[0].toUpperCase()}</div>
                  <div style={{ flex: 1, minWidth: 0, textAlign: "left" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}><span style={{ fontSize: 13.5, fontWeight: 600, flex: 1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.username}</span><span style={{ fontSize: 11, color: "#6a6a74" }}>{ago(c.last_at)}</span></div>
                    <div style={{ fontSize: 12.5, color: "#8a8a94", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.last_body}</div>
                  </div>
                  {isUnread && <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#bda1f7", flexShrink: 0 }} />}
                </button>
              );
            })}
        </div>
      </div>
      <div style={{ flex: "2 1 360px", minWidth: 280, ...card, overflow: "hidden", display: "flex", flexDirection: "column" }}>
        {!active || !thread ? (
          <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", color: err ? "#e0726a" : color.textFaint, fontSize: 13.5, padding: 20, textAlign: "center" }}>{err || (active ? "Loading…" : "Select a conversation.")}</div>
        ) : (
          <>
            <div style={{ padding: "13px 16px", fontSize: 14, fontWeight: 700, borderBottom: "1px solid rgba(255,255,255,.05)", display: "flex", alignItems: "center", gap: 10 }}>
              <div style={{ width: 32, height: 32, borderRadius: 8, background: avatarBg(0), display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700, color: "#1a1024" }}>{thread.partner.username[0].toUpperCase()}</div>{thread.partner.username}
            </div>
            <div style={{ flex: 1, overflowY: "auto", padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
              {thread.messages.length === 0 ? <div style={{ color: color.textFaint, fontSize: 13, margin: "auto" }}>No messages yet — say hello.</div>
                : thread.messages.map((m) => {
                  const mine = m.sender_id === thread.me;
                  return (
                    <div key={m.id} style={{ display: "flex", justifyContent: mine ? "flex-end" : "flex-start" }}>
                      <div style={{ maxWidth: "78%", padding: "9px 13px", borderRadius: mine ? "13px 13px 4px 13px" : "13px 13px 13px 4px", fontSize: 13.5, lineHeight: 1.4, background: mine ? "#bda1f7" : "#26262f", color: mine ? "#1a1024" : "#ececee", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{m.body}</div>
                    </div>
                  );
                })}
            </div>
            {err && <div style={{ padding: "0 14px", fontSize: 12, color: "#e0726a" }}>{err}</div>}
            <div style={{ display: "flex", gap: 8, borderTop: "1px solid rgba(255,255,255,.05)", padding: "10px 12px" }}>
              <input value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()} placeholder="Message…" style={{ flex: 1, background: "#16161b", border: "1px solid rgba(255,255,255,.06)", borderRadius: 10, outline: "none", padding: "10px 13px", fontSize: 13.5, color: "#ececee" }} />
              <button onClick={send} disabled={sending || !draft.trim()} style={{ padding: "0 18px", borderRadius: 10, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: "#1a1024", fontWeight: 700, fontSize: 13.5, opacity: sending || !draft.trim() ? 0.5 : 1 }}>Send</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
