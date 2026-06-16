// Community — ported from Community.dc.html.
// Profile / Leaderboards / Players / Teams / Forum / Inbox tabs.
// DCLogic class -> function component; renderVals data kept verbatim.
import { CSSProperties, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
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

// [label, value, peak, trend, code]
const RATINGS: [string, number, number, string, string][] = [
  ["Bullet", 1722, 1810, "+12", "BU"],
  ["Blitz", 1834, 1902, "+8", "BL"],
  ["Rapid", 1908, 1955, "−4", "RA"],
  ["Classical", 1840, 1871, "+0", "CL"],
  ["Puzzles", 1532, 1604, "+22", "PZ"],
];

const HIST: Record<string, number[]> = {
  Bullet: [1640, 1668, 1655, 1690, 1712, 1700, 1735, 1722, 1748, 1730, 1718, 1722],
  Blitz: [1700, 1690, 1726, 1748, 1735, 1772, 1801, 1788, 1820, 1842, 1826, 1834],
  Rapid: [1850, 1872, 1860, 1888, 1905, 1955, 1940, 1922, 1944, 1930, 1916, 1908],
  Classical: [1790, 1808, 1822, 1815, 1838, 1855, 1840, 1862, 1848, 1833, 1846, 1840],
  Puzzles: [1410, 1440, 1422, 1466, 1488, 1470, 1510, 1532, 1521, 1546, 1518, 1532],
};

// [opponent, oppRating, result, variant, opening, meta]
const GAMES: [string, number, string, string, string, string][] = [
  ["wins_with_pawns", 1812, "win", "Blitz", "Sicilian Najdorf", "32 moves · 2h ago"],
  ["rookie_no_more", 1798, "loss", "Blitz", "Ruy López", "41 moves · 5h ago"],
  ["endgame_emma", 1855, "draw", "Rapid", "Queen's Gambit", "58 moves · 1d ago"],
  ["g_pawnstorm", 1740, "win", "Blitz", "London System", "27 moves · 1d ago"],
  ["caro_kann_kid", 1869, "win", "Rapid", "Caro-Kann", "44 moves · 2d ago"],
  ["zwischenzug_z", 1901, "loss", "Bullet", "King's Indian", "36 moves · 2d ago"],
  ["silent_bishop", 1780, "win", "Blitz", "Italian Game", "29 moves · 3d ago"],
  ["frodo_b", 1822, "draw", "Classical", "Nimzo-Indian", "67 moves · 4d ago"],
  ["miss_scholar", 1690, "win", "Blitz", "Scandinavian", "22 moves · 4d ago"],
];

// [icon, name, desc, color]
const TROPHIES: [string, string, string, string][] = [
  ["♛", "Blitz Marathon 2025", "Top 100 finish", "#e8c46a"],
  ["⚡", "30-puzzle streak", "Personal best", "#bda1f7"],
  ["★", "Verified account", "Fair-play certified", "#6fa0c8"],
  ["♞", "1000 games milestone", "Played 1,000 blitz games", "#86a25e"],
];

// [name, rating, country, trend]
const LB: Record<string, [string, number, string, string][]> = {
  Bullet: [["shadowmate", 2978, "NO", "+5"], ["quick_knight", 2944, "US", "+12"], ["zugzwang_zoe", 2910, "DE", "−3"], ["pawnstormer", 2888, "IN", "+8"], ["flagfall_99", 2871, "RU", "+1"], ["bongcloud_fan", 2855, "BR", "−6"], ["tempo_tom", 2840, "FR", "+4"], ["bullet_betty", 2828, "GB", "+9"], ["h4_attacker", 2811, "PL", "−2"], ["nps_ned", 2799, "CA", "+3"]],
  Blitz: [["deep_pawn", 2840, "US", "+7"], ["endgame_emma", 2812, "FR", "+3"], ["pin_to_win", 2799, "AR", "−5"], ["rookie_no_more", 2785, "GB", "+2"], ["the_lucena", 2770, "ES", "+6"], ["prophylaxis", 2762, "NL", "−1"], ["blitz_betty", 2750, "SE", "+4"], ["calc_king", 2738, "DE", "+8"], ["fork_finder", 2721, "IT", "−3"], ["zeitnot", 2710, "AT", "+1"]],
  Rapid: [["slow_n_steady", 2755, "SE", "+2"], ["positional_pat", 2740, "CA", "+5"], ["iqp_lover", 2728, "PL", "−4"], ["berlin_wall", 2715, "GB", "+3"], ["maroczy_bind", 2702, "HU", "+7"], ["fortress_b", 2695, "IT", "−2"], ["quiet_move", 2680, "JP", "+1"], ["the_squeeze", 2668, "US", "+6"], ["space_advantage", 2655, "BR", "−3"], ["zugzwanger", 2641, "DE", "+4"]],
  Classical: [["deep_think", 2710, "RU", "+3"], ["the_professor", 2698, "DE", "+1"], ["slow_burn", 2685, "US", "+5"], ["patient_pat", 2672, "FR", "−2"], ["wall_builder", 2660, "NL", "+4"], ["long_game_len", 2648, "GB", "+2"], ["endgame_eddie", 2635, "ES", "−1"], ["calm_carl", 2622, "SE", "+6"], ["grind_it_out", 2610, "CA", "+3"], ["steady_sam", 2598, "AU", "−4"]],
};

// [name, rating, country, online]
const PLAYERS: [string, number, string, number][] = [
  ["wins_with_pawns", 1812, "US", 1], ["rookie_no_more", 2785, "GB", 1], ["endgame_emma", 2812, "FR", 0],
  ["g_pawnstorm", 1740, "BR", 1], ["caro_kann_kid", 1869, "DE", 0], ["zwischenzug_z", 2076, "PL", 1],
  ["silent_bishop", 1934, "NL", 0], ["miss_scholar", 1556, "IN", 1], ["frodo_b", 1822, "NZ", 0],
  ["the_lucena", 2770, "ES", 1], ["tempo_tom", 2840, "FR", 1], ["deep_pawn", 2840, "US", 0],
];

type TeamMember = [string, string, number, string, string]; // name, role, rating, initial, bg
// [name, members, icon, bg, desc, leader, members[]]
const TEAMS: [string, number, string, string, string, string, TeamMember[]][] = [
  ["Knights of the Round Table", 1284, "♞", "rgba(183,148,246,.18)", "A friendly club for classical players. Weekly team matches and study sessions.", "the_professor", [["the_professor", "Leader", 2698, "TP", "#bda1f7"], ["slow_burn", "Member", 2685, "SB", "#86a25e"], ["patient_pat", "Member", 2672, "PP", "#6fa0c8"], ["wall_builder", "Member", 2660, "WB", "#d8a35e"], ["calm_carl", "Member", 2622, "CC", "#e0976a"], ["alex_knight", "Member", 1834, "A", "#bda1f7"]]],
  ["Blitz Brigade", 3421, "⚡", "rgba(134,162,94,.18)", "Fast and furious. Daily blitz arenas and a no-tilt policy (mostly).", "deep_pawn", [["deep_pawn", "Leader", 2840, "DP", "#86a25e"], ["pin_to_win", "Member", 2799, "PW", "#6fa0c8"], ["zeitnot", "Member", 2710, "ZN", "#d8a35e"]]],
  ["Endgame Academy", 892, "♚", "rgba(111,160,200,.18)", "We study rook endgames so you don't have to suffer. Lessons every Sunday.", "the_lucena", [["the_lucena", "Leader", 2770, "TL", "#6fa0c8"], ["fortress_b", "Member", 2695, "FB", "#bda1f7"]]],
  ["Gambit Gang", 2105, "♟", "rgba(216,163,94,.18)", "If it's not a sacrifice, we're not interested. Romantic chess lives here.", "gambit_greg", [["gambit_greg", "Leader", 2104, "GG", "#d8a35e"], ["h4_attacker", "Member", 2811, "HA", "#e0726a"]]],
  ["Puzzle Pushers", 1576, "◎", "rgba(189,161,247,.18)", "Daily puzzle streaks, storm leaderboards, and tactics drills for all levels.", "fork_finder", [["fork_finder", "Leader", 2721, "FF", "#bda1f7"], ["tactic_tina", "Member", 2010, "TT", "#86a25e"]]],
];

// [name, threads, icon]
const FORUMCATS: [string, number, string][] = [
  ["General Discussion", 1842, "◈"], ["Game Analysis", 967, "♟"], ["Openings Theory", 1203, "◳"], ["Off-topic", 654, "☷"],
];

type ThreadPost = [string, string, string, string]; // author, initial, time, body
// [title, author, category, time, replies, posts[]]
const THREADS: [string, string, string, string, number, ThreadPost[]][] = [
  ["Best response to the London System?", "caro_kann_kid", "Openings Theory", "12m", 34, [["caro_kann_kid", "CK", "12m", "I keep running into the London and my pieces feel passive. What's the most ambitious setup for Black?"], ["the_professor", "TP", "9m", "…d5, …Nf6, …c5 and an early …Qb6 hitting b2 is the principled try. Don't let White get the Stonewall pawn chain for free."], ["g_pawnstorm", "GP", "4m", "Or just play …c5 and …Nc6 and meet Bf4 with …e6/…Bd6 trading the good bishop. Solid and easy to play."]]],
  ["My first win against a 2000!", "miss_scholar", "General Discussion", "1h", 18, [["miss_scholar", "MS", "1h", "After a year of grinding I finally beat a 2000-rated player with a back-rank trick. So happy I had to share."], ["wins_with_pawns", "WP", "47m", "Congrats! Back-rank tactics are so satisfying. Onwards to 2100."]]],
  ["Is the Najdorf still good for club players?", "g_pawnstorm", "Openings Theory", "3h", 51, [["g_pawnstorm", "GP", "3h", "Everyone says the Najdorf is too theoretical for sub-2000. But isn't the middlegame understanding worth it?"], ["zwischenzug_z", "ZZ", "2h", "Absolutely. You don't need to memorise 20 moves — just understand the plans (…e5, …b5, queenside play) and you'll be fine."]]],
  ["Annotated: my 67-move Nimzo grind", "frodo_b", "Game Analysis", "5h", 9, [["frodo_b", "FB", "5h", "Posting my long Nimzo-Indian game. Would love feedback on the endgame technique around move 50."]]],
  ["Weekly puzzle storm thread", "fork_finder", "General Discussion", "8h", 73, [["fork_finder", "FF", "8h", "Drop your best Storm score this week! I managed 47 — combo of the year."]]],
  ["What clock do you use OTB?", "silent_bishop", "Off-topic", "1d", 26, [["silent_bishop", "SB", "1d", "Looking for a reliable digital clock for my local club. Recommendations?"]]],
];

type ConvoMsg = [string, string]; // who, text
// [name, initial, bg, time, preview, unread, messages[]]
const CONVOS: [string, string, string, string, string, number, ConvoMsg[]][] = [
  ["wins_with_pawns", "WP", "#86a25e", "1m", "gg that was a great game!", 1, [["them", "gg that was a great game!"], ["me", "thanks! that knight sac caught me off guard"], ["them", "haha it was a bluff, glad it worked 😄"], ["them", "rematch tomorrow?"]]],
  ["Knights of the Round Table", "♞", "#bda1f7", "2h", "Team match Sunday 3pm — be there!", 1, [["them", "Reminder: team match vs Blitz Brigade this Sunday 3pm UTC"], ["me", "I'll be there. Which board am I on?"], ["them", "Board 4. Good luck!"]]],
  ["endgame_emma", "EE", "#6fa0c8", "1d", "that rook endgame was brutal", 0, [["them", "that rook endgame was brutal"], ["me", "Lucena saved me, barely"], ["them", "textbook bridge, well done"]]],
  ["g_pawnstorm", "GP", "#d8a35e", "3d", "see the forum thread I tagged you in", 0, [["them", "see the forum thread I tagged you in"], ["me", "yep replying now"]]],
];

const AVATAR_BGS = ["#bda1f7", "#86a25e", "#6fa0c8", "#d8a35e", "#e0976a", "#9bb56a", "#c890e0", "#e0726a"];
const avatarBg = (i: number) => AVATAR_BGS[i % 8];

const TABS: [Tab, string][] = [
  ["profile", "Profile"], ["leaders", "Leaderboards"], ["players", "Players"],
  ["teams", "Teams"], ["forum", "Forum"], ["inbox", "Inbox"],
];

const trendStyle = (t: string): CSSProperties => ({
  fontSize: 12, fontWeight: 700, fontFamily: font.mono,
  color: t.startsWith("+") && t !== "+0" ? "#86a25e" : t.startsWith("−") ? "#e0726a" : "#6a6a74",
});

const resCol: Record<string, string> = { win: "#86a25e", loss: "#e0726a", draw: "#8a8a94" };

const card: CSSProperties = { background: color.surface, border: `1px solid ${color.border}`, borderRadius: 16 };

export default function Community() {
  const navigate = useNavigate();

  const [tab, setTab] = useState<Tab>("profile");
  const [chartVar, setChartVar] = useState("Blitz");
  const [resultFilter, setResultFilter] = useState("All");
  const [lbTab, setLbTab] = useState("Blitz");
  const [search, setSearch] = useState("");
  const [following, setFollowing] = useState(false);
  const [teamId, setTeamId] = useState<number | null>(null);
  const [threadId, setThreadId] = useState<number | null>(null);
  const [convId, setConvId] = useState(0);
  const [convoRead, setConvoRead] = useState<Record<number, boolean>>({});

  const changeTab = (t: Tab) => { setTab(t); setTeamId(null); setThreadId(null); };
  const openConv = (i: number) => { setConvId(i); setConvoRead((m) => ({ ...m, [i]: true })); };

  return (
    <main style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", padding: "18px 18px 48px", width: "100%" }}>
      <div style={{ width: "100%", maxWidth: 1120 }}>
        {/* TABS */}
        <div style={{ display: "flex", gap: 4, marginBottom: 18, borderBottom: `1px solid ${color.border}`, overflowX: "auto", scrollbarWidth: "none" }}>
          {TABS.map(([m, label]) => (
            <button key={m} className="octab" onClick={() => changeTab(m)} style={{ padding: "11px 15px", fontSize: 14, fontWeight: 600, whiteSpace: "nowrap", color: tab === m ? "#ececee" : "#8a8a94", borderBottom: `2px solid ${tab === m ? "#bda1f7" : "transparent"}`, marginBottom: -1, transition: "all .12s" }}>{label}</button>
          ))}
        </div>

        {tab === "profile" && <Profile chartVar={chartVar} setChartVar={setChartVar} resultFilter={resultFilter} setResultFilter={setResultFilter} following={following} setFollowing={setFollowing} navigate={navigate} />}
        {tab === "leaders" && <Leaderboards lbTab={lbTab} setLbTab={setLbTab} />}
        {tab === "players" && <Players search={search} setSearch={setSearch} />}
        {tab === "teams" && <Teams teamId={teamId} setTeamId={setTeamId} />}
        {tab === "forum" && <Forum />}
        {tab === "inbox" && <Inbox convId={convId} openConv={openConv} convoRead={convoRead} />}
      </div>
    </main>
  );
}

// ----- PROFILE -----
function Profile({ chartVar, setChartVar, resultFilter, setResultFilter, following, setFollowing, navigate }: {
  chartVar: string; setChartVar: (v: string) => void;
  resultFilter: string; setResultFilter: (v: string) => void;
  following: boolean; setFollowing: (v: boolean) => void;
  navigate: ReturnType<typeof useNavigate>;
}) {
  const hist = HIST[chartVar] || HIST.Blitz;
  const mn = Math.min(...hist) - 12, mx = Math.max(...hist) + 12;
  const xOf = (i: number) => (i / (hist.length - 1)) * 100;
  const yOf = (v: number) => 50 - ((v - mn) / (mx - mn)) * 48;
  const chartPath = "M " + hist.map((v, i) => xOf(i).toFixed(2) + " " + yOf(v).toFixed(2)).join(" L ");
  const chartArea = "M 0 52 L " + hist.map((v, i) => xOf(i).toFixed(2) + " " + yOf(v).toFixed(2)).join(" L ") + " L 100 52 Z";
  const change = hist[hist.length - 1] - hist[0];
  const chartChange = (change >= 0 ? "+" : "") + change + " over 90 days";

  const rf = ["All", "Win", "Loss", "Draw"];
  const games = GAMES.filter((g) => resultFilter === "All" || g[2] === resultFilter.toLowerCase());

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* header card */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 18, alignItems: "center", ...card, padding: "20px 22px" }}>
        <div style={{ width: 78, height: 78, borderRadius: 18, background: "linear-gradient(135deg,#3a3a46,#26262e)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 34, fontWeight: 800, color: "#cdb8f5", border: "1px solid rgba(255,255,255,.07)", flexShrink: 0 }}>A</div>
        <div style={{ flex: 1, minWidth: 220 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span style={{ fontSize: 24, fontWeight: 800, letterSpacing: "-.02em" }}>alex_knight</span>
            <span style={{ fontSize: 11, fontWeight: 700, color: "#9a9aa6", background: "#262630", borderRadius: 5, padding: "3px 7px", fontFamily: font.mono }}>US</span>
            <span style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 12, color: "#86a25e", fontWeight: 600 }}><span style={{ width: 7, height: 7, borderRadius: "50%", background: "#86a25e" }} />Online</span>
          </div>
          <div style={{ fontSize: 13.5, color: "#9a9aa6", marginTop: 4 }}>Member since March 2021 · Plays the Najdorf and the London. Always up for a blitz.</div>
          <div style={{ display: "flex", gap: 18, marginTop: 10 }}>
            <span style={{ fontSize: 13, color: "#c3c3cb" }}><b style={{ fontFamily: font.mono }}>412</b> <span style={{ color: "#8a8a94" }}>followers</span></span>
            <span style={{ fontSize: 13, color: "#c3c3cb" }}><b style={{ fontFamily: font.mono }}>156</b> <span style={{ color: "#8a8a94" }}>following</span></span>
            <span style={{ fontSize: 13, color: "#c3c3cb" }}><b style={{ fontFamily: font.mono }}>3,847</b> <span style={{ color: "#8a8a94" }}>games</span></span>
          </div>
        </div>
        <div style={{ display: "flex", gap: 9 }}>
          <button onClick={() => setFollowing(!following)} className="ocghost" style={{ height: 42, padding: "0 20px", borderRadius: 11, fontWeight: 700, fontSize: 13.5, display: "flex", alignItems: "center", background: following ? "#26262f" : "linear-gradient(140deg,#bda1f7,#9a73ef)", color: following ? "#c3c3cb" : "#1a1024", border: following ? "1px solid rgba(255,255,255,.08)" : "none" }}>{following ? "✓ Following" : "Follow"}</button>
          <a href="#" className="ocghost" style={{ height: 42, padding: "0 16px", borderRadius: 11, background: "#1c1c23", border: "1px solid rgba(255,255,255,.08)", fontWeight: 600, fontSize: 13.5, display: "flex", alignItems: "center", color: "#c3c3cb" }}>Challenge</a>
        </div>
      </div>

      {/* rating cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(150px,1fr))", gap: 12 }}>
        {RATINGS.map(([label, value, peak, trend]) => (
          <button key={label} onClick={() => setChartVar(label)} className="ocrate" style={{ textAlign: "left", background: chartVar === label ? "rgba(183,148,246,.1)" : "#1c1c23", border: `1px solid ${chartVar === label ? "rgba(183,148,246,.34)" : "rgba(255,255,255,.06)"}`, borderRadius: 13, padding: "13px 15px", transition: "all .12s" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ fontSize: 12.5, color: "#9a9aa6", fontWeight: 600 }}>{label}</span>
              <span style={trendStyle(trend)}>{trend}</span>
            </div>
            <div style={{ fontSize: 26, fontWeight: 800, fontFamily: font.mono, marginTop: 3 }}>{value}</div>
            <div style={{ fontSize: 11.5, color: "#6a6a74", fontFamily: font.mono }}>peak {peak}</div>
          </button>
        ))}
      </div>

      {/* chart */}
      <div style={{ ...card, padding: 18 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
          <span style={{ fontSize: 15, fontWeight: 700 }}>{chartVar} rating</span>
          <span style={{ fontSize: 12.5, color: "#86a25e", fontWeight: 600 }}>{chartChange}</span>
        </div>
        <div style={{ position: "relative", height: 160 }}>
          <svg viewBox="0 0 100 52" preserveAspectRatio="none" style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}>
            <path d={chartArea} fill="rgba(183,148,246,.13)" />
            <path d={chartPath} fill="none" stroke="#bda1f7" strokeWidth="1.3" vectorEffect="non-scaling-stroke" />
          </svg>
        </div>
      </div>

      {/* recent games + trophies */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 18, alignItems: "flex-start" }}>
        <div style={{ flex: "2 1 460px", minWidth: 300, ...card, overflow: "hidden" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 16px", borderBottom: "1px solid rgba(255,255,255,.05)", flexWrap: "wrap", gap: 10 }}>
            <span style={{ fontSize: 15, fontWeight: 700 }}>Recent games</span>
            <div style={{ display: "flex", gap: 5 }}>
              {rf.map((label) => (
                <button key={label} onClick={() => setResultFilter(label)} style={{ fontSize: 12, fontWeight: 600, padding: "5px 11px", borderRadius: 8, color: resultFilter === label ? "#1a1024" : "#9a9aa6", background: resultFilter === label ? "#bda1f7" : "#22222b" }}>{label}</button>
              ))}
            </div>
          </div>
          <div style={{ maxHeight: 340, overflowY: "auto" }}>
            {games.map(([opponent, oppRating, result, , opening, meta], i) => {
              const resultLetter = result === "win" ? "W" : result === "loss" ? "L" : "½";
              const resultText = result === "win" ? "Won" : result === "loss" ? "Lost" : "Draw";
              return (
                <a key={opponent + i} href="/analysis" onClick={(e) => { e.preventDefault(); navigate("/analysis"); }} className="ocrow" style={{ display: "grid", gridTemplateColumns: "20px 1fr auto", gap: 11, alignItems: "center", padding: "11px 16px", borderBottom: "1px solid rgba(255,255,255,.03)" }}>
                  <span style={{ fontSize: 11, fontWeight: 800, fontFamily: font.mono, color: resCol[result] }}>{resultLetter}</span>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{opponent} <span style={{ color: "#8a8a94", fontFamily: font.mono, fontSize: 12 }}>{oppRating}</span></div>
                    <div style={{ fontSize: 12, color: "#8a8a94", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{opening}</div>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: resCol[result] }}>{resultText}</div>
                    <div style={{ fontSize: 11.5, color: "#6a6a74", fontFamily: font.mono }}>{meta}</div>
                  </div>
                </a>
              );
            })}
          </div>
        </div>
        <div style={{ flex: "1 1 260px", minWidth: 240, ...card, padding: 18 }}>
          <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 13 }}>Trophies</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 11 }}>
            {TROPHIES.map(([icon, name, desc, col]) => (
              <div key={name} style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div style={{ width: 40, height: 40, borderRadius: 11, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 19, color: col, background: "rgba(255,255,255,.05)" }}>{icon}</div>
                <div><div style={{ fontSize: 13.5, fontWeight: 600 }}>{name}</div><div style={{ fontSize: 12, color: "#8a8a94" }}>{desc}</div></div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ----- LEADERBOARDS -----
function Leaderboards({ lbTab, setLbTab }: { lbTab: string; setLbTab: (v: string) => void }) {
  const lbTabs = ["Bullet", "Blitz", "Rapid", "Classical"];
  const list = LB[lbTab] || [];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {lbTabs.map((label) => (
          <button key={label} onClick={() => setLbTab(label)} style={{ padding: "9px 16px", fontSize: 13.5, fontWeight: 600, borderRadius: 10, color: lbTab === label ? "#1a1024" : "#9a9aa6", background: lbTab === label ? "#bda1f7" : "#1c1c23", border: `1px solid ${lbTab === label ? "transparent" : "rgba(255,255,255,.06)"}` }}>{label}</button>
        ))}
      </div>
      <div style={{ ...card, overflow: "hidden" }}>
        {list.map(([name, rating, c, trend], i) => {
          const rankColor = i === 0 ? "#e8c46a" : i === 1 ? "#c8c8d0" : i === 2 ? "#cd9b6a" : "#6a6a74";
          return (
            <div key={name} className="ocrow" style={{ display: "flex", alignItems: "center", gap: 13, padding: "12px 18px", borderBottom: "1px solid rgba(255,255,255,.03)" }}>
              <span style={{ fontSize: 14, fontWeight: 700, fontFamily: font.mono, width: 24, color: rankColor }}>{i + 1}</span>
              <div style={{ width: 34, height: 34, borderRadius: 9, background: avatarBg(i), display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 700, color: "#1a1024" }}>{name[0].toUpperCase()}</div>
              <span style={{ fontSize: 10, fontWeight: 700, color: "#9a9aa6", background: "#262630", borderRadius: 4, padding: "2px 6px", fontFamily: font.mono }}>{c}</span>
              <span style={{ flex: 1, fontSize: 14, fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{name}</span>
              <span style={trendStyle(trend)}>{trend}</span>
              <span style={{ fontSize: 15, fontWeight: 700, fontFamily: font.mono, color: "#cdb8f5", width: 54, textAlign: "right" }}>{rating}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ----- PLAYERS -----
function Players({ search, setSearch }: { search: string; setSearch: (v: string) => void }) {
  const players = PLAYERS.filter((p) => p[0].toLowerCase().includes(search.toLowerCase()));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, background: "#1c1c23", border: "1px solid rgba(255,255,255,.07)", borderRadius: 13, padding: "4px 4px 4px 16px", maxWidth: 480 }}>
        <span style={{ color: "#6a6a74", fontSize: 16 }}>⌕</span>
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search players…" style={{ flex: 1, background: "transparent", border: "none", outline: "none", padding: "11px 6px", fontSize: 14, color: "#ececee" }} />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(240px,1fr))", gap: 12 }}>
        {players.map(([name, rating, c, online], i) => (
          <div key={name} className="occard" style={{ display: "flex", alignItems: "center", gap: 12, background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 13, padding: "13px 15px" }}>
            <div style={{ width: 40, height: 40, borderRadius: 10, background: avatarBg(i), display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, fontWeight: 700, color: "#1a1024", flexShrink: 0 }}>{name[0].toUpperCase()}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{name}</div>
              <div style={{ fontSize: 12, color: "#8a8a94" }}>{c} · <span style={{ fontFamily: font.mono }}>{rating}</span></div>
            </div>
            <span style={{ width: 8, height: 8, borderRadius: "50%", flexShrink: 0, background: online ? "#86a25e" : "#4a4a52" }} />
          </div>
        ))}
      </div>
    </div>
  );
}

// ----- TEAMS -----
function Teams({ teamId, setTeamId }: { teamId: number | null; setTeamId: (v: number | null) => void }) {
  if (teamId != null) {
    const t = TEAMS[teamId];
    const [name, members, icon, bg, desc, leader, teamMembers] = t;
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <button onClick={() => setTeamId(null)} style={{ fontSize: 13, color: "#9a9aa6", alignSelf: "flex-start" }}>← All teams</button>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "center", ...card, padding: 20 }}>
          <div style={{ width: 60, height: 60, borderRadius: 14, background: bg, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 26, flexShrink: 0 }}>{icon}</div>
          <div style={{ flex: 1, minWidth: 200 }}>
            <div style={{ fontSize: 21, fontWeight: 800 }}>{name}</div>
            <div style={{ fontSize: 13, color: "#9a9aa6", marginTop: 3 }}>{desc}</div>
            <div style={{ fontSize: 12.5, color: "#8a8a94", marginTop: 6, fontFamily: font.mono }}>{members} members · led by {leader}</div>
          </div>
          <button className="ocghost" style={{ height: 42, padding: "0 20px", borderRadius: 11, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: "#1a1024", fontWeight: 700, fontSize: 14 }}>Join team</button>
        </div>
        <div style={{ ...card, overflow: "hidden" }}>
          <div style={{ padding: "13px 16px", fontSize: 14, fontWeight: 700, borderBottom: "1px solid rgba(255,255,255,.05)" }}>Members</div>
          {teamMembers.map(([mName, role, rating, initial, mBg]) => (
            <div key={mName} className="ocrow" style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 16px", borderBottom: "1px solid rgba(255,255,255,.03)" }}>
              <div style={{ width: 32, height: 32, borderRadius: 8, background: mBg, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700, color: "#1a1024" }}>{initial}</div>
              <span style={{ flex: 1, fontSize: 13.5, fontWeight: 500 }}>{mName}</span>
              <span style={{ fontSize: 11.5, color: "#8a8a94" }}>{role}</span>
              <span style={{ fontSize: 13, fontFamily: font.mono, color: "#cdb8f5" }}>{rating}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(260px,1fr))", gap: 14 }}>
      {TEAMS.map(([name, members, icon, bg, desc], i) => (
        <button key={name} onClick={() => setTeamId(i)} className="occard" style={{ textAlign: "left", background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 14, padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ width: 44, height: 44, borderRadius: 12, background: bg, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 21 }}>{icon}</div>
            <div><div style={{ fontSize: 15.5, fontWeight: 700 }}>{name}</div><div style={{ fontSize: 12, color: "#8a8a94", fontFamily: font.mono }}>{members} members</div></div>
          </div>
          <div style={{ fontSize: 13, color: "#9a9aa6", lineHeight: 1.45 }}>{desc}</div>
        </button>
      ))}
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

  const loadList = () => api.forumThreads().then((r) => setThreads(r.threads)).catch(() => setThreads([]));
  useEffect(() => { loadList(); }, []);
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
        {FORUMCATS.map(([name, threads, icon]) => (
          <div key={name} className="ocrow" style={{ display: "flex", alignItems: "center", gap: 11, padding: "12px 16px", borderBottom: "1px solid rgba(255,255,255,.03)", cursor: "pointer" }}>
            <div style={{ width: 30, height: 30, borderRadius: 8, background: "rgba(183,148,246,.13)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, color: "#bda1f7" }}>{icon}</div>
            <div style={{ flex: 1 }}><div style={{ fontSize: 13.5, fontWeight: 600 }}>{name}</div><div style={{ fontSize: 11.5, color: "#8a8a94", fontFamily: font.mono }}>{threads} threads</div></div>
          </div>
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
function Inbox({ convId, openConv, convoRead }: { convId: number; openConv: (i: number) => void; convoRead: Record<number, boolean> }) {
  const ac = CONVOS[convId];
  const [, , activeConvBg, , , , messages] = ac;
  const activeConvName = ac[0];
  const activeConvInitial = ac[1];
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "stretch", height: 520 }}>
      <div style={{ flex: "1 1 240px", minWidth: 220, maxWidth: 320, ...card, overflow: "hidden", display: "flex", flexDirection: "column" }}>
        <div style={{ padding: "13px 16px", fontSize: 14, fontWeight: 700, borderBottom: "1px solid rgba(255,255,255,.05)" }}>Messages</div>
        <div style={{ overflowY: "auto", flex: 1 }}>
          {CONVOS.map(([name, initial, bg, time, preview, unread], i) => {
            const isUnread = !!unread && !convoRead[i];
            return (
              <button key={name} onClick={() => openConv(i)} className="ocrow" style={{ display: "flex", alignItems: "center", gap: 11, width: "100%", padding: "11px 14px", borderBottom: "1px solid rgba(255,255,255,.03)", background: convId === i ? "rgba(183,148,246,.08)" : "transparent" }}>
                <div style={{ width: 38, height: 38, borderRadius: 10, background: bg, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, fontWeight: 700, color: "#1a1024", flexShrink: 0 }}>{initial}</div>
                <div style={{ flex: 1, minWidth: 0, textAlign: "left" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}><span style={{ fontSize: 13.5, fontWeight: 600, flex: 1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{name}</span><span style={{ fontSize: 11, color: "#6a6a74" }}>{time}</span></div>
                  <div style={{ fontSize: 12.5, color: "#8a8a94", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{preview}</div>
                </div>
                {isUnread && <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#bda1f7", flexShrink: 0 }} />}
              </button>
            );
          })}
        </div>
      </div>
      <div style={{ flex: "2 1 360px", minWidth: 280, ...card, overflow: "hidden", display: "flex", flexDirection: "column" }}>
        <div style={{ padding: "13px 16px", fontSize: 14, fontWeight: 700, borderBottom: "1px solid rgba(255,255,255,.05)", display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ width: 32, height: 32, borderRadius: 8, background: activeConvBg, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700, color: "#1a1024" }}>{activeConvInitial}</div>{activeConvName}
        </div>
        <div style={{ flex: 1, overflowY: "auto", padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
          {messages.map(([who, text], i) => (
            <div key={i} style={{ display: "flex", justifyContent: who === "me" ? "flex-end" : "flex-start" }}>
              <div style={{ maxWidth: "78%", padding: "9px 13px", borderRadius: who === "me" ? "13px 13px 4px 13px" : "13px 13px 13px 4px", fontSize: 13.5, lineHeight: 1.4, background: who === "me" ? "#bda1f7" : "#26262f", color: who === "me" ? "#1a1024" : "#ececee" }}>{text}</div>
            </div>
          ))}
        </div>
        <div style={{ display: "flex", gap: 8, borderTop: "1px solid rgba(255,255,255,.05)", padding: "10px 12px" }}>
          <input placeholder="Message…" style={{ flex: 1, background: "#16161b", border: "1px solid rgba(255,255,255,.06)", borderRadius: 10, outline: "none", padding: "10px 13px", fontSize: 13.5, color: "#ececee" }} />
          <button style={{ padding: "0 18px", borderRadius: 10, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: "#1a1024", fontWeight: 700, fontSize: 13.5 }}>Send</button>
        </div>
      </div>
    </div>
  );
}
