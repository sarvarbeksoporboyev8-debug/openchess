// Settings — ported from Settings.dc.html.
// DCLogic class -> function component; renderVals data kept verbatim.
// Production enhancement: the whole settings object persists to localStorage
// under "openchess:settings" (hydrated on mount, written back on any change).
import { CSSProperties, useState } from "react";
import Board from "../components/Board";
import { useSession } from "../lib/session";
import { color, font } from "../theme/tokens";

type Section = "board" | "sound" | "play" | "notifications" | "privacy" | "account";

interface BoardOpts { animation: boolean; highlight: boolean; ghost: boolean }
interface Generic {
  sound: { animation: boolean; master: boolean; moveSound: boolean; lowTime: boolean; opponent: boolean; volume: string };
  play: { confirmResign: boolean; premove: boolean; autoQueen: boolean; takebacks: boolean; zen: boolean };
  notifications: { challenges: boolean; messages: boolean; tourney: boolean; forum: boolean };
  privacy: { onlineStatus: boolean; allowChallenges: string; shareGames: boolean; allowMessages: string };
  account: { twoFA?: boolean };
}
interface Settings {
  themeId: string;
  pieceSet: string;
  showCoords: boolean;
  boardOpts: BoardOpts;
  generic: Generic;
}

// [id, name, light, dark, coordLight, coordDark]
const THEMES: [string, string, string, string, string, string][] = [
  ["green", "Green", "#eeeed2", "#769656", "#7a945a", "#e7ecd0"],
  ["wood", "Wood", "#f0d9b5", "#b58863", "#b58863", "#f0d9b5"],
  ["blue", "Ice", "#dee3e6", "#8ca2ad", "#8ca2ad", "#dee3e6"],
  ["slate", "Slate", "#cdd3da", "#5b6b7e", "#5b6b7e", "#cdd3da"],
  ["purple", "Amethyst", "#e6ddf2", "#9a7bc8", "#9a7bc8", "#e6ddf2"],
  ["tournament", "Tournament", "#e8e9e2", "#5c8a4a", "#5c8a4a", "#e8e9e2"],
];

const DEFAULTS: Settings = {
  themeId: "green",
  pieceSet: "classic",
  showCoords: true,
  boardOpts: { animation: true, highlight: true, ghost: true },
  generic: {
    sound: { animation: false, master: true, moveSound: true, lowTime: true, opponent: true, volume: "70%" },
    play: { confirmResign: true, premove: true, autoQueen: false, takebacks: true, zen: false },
    notifications: { challenges: true, messages: true, tourney: true, forum: false },
    privacy: { onlineStatus: true, allowChallenges: "Friends", shareGames: true, allowMessages: "Everyone" },
    account: {},
  },
};

const STORAGE_KEY = "openchess:settings";

function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULTS;
    const saved = JSON.parse(raw);
    return {
      ...DEFAULTS,
      ...saved,
      boardOpts: { ...DEFAULTS.boardOpts, ...(saved.boardOpts || {}) },
      generic: {
        sound: { ...DEFAULTS.generic.sound, ...(saved.generic?.sound || {}) },
        play: { ...DEFAULTS.generic.play, ...(saved.generic?.play || {}) },
        notifications: { ...DEFAULTS.generic.notifications, ...(saved.generic?.notifications || {}) },
        privacy: { ...DEFAULTS.generic.privacy, ...(saved.generic?.privacy || {}) },
        account: { ...DEFAULTS.generic.account, ...(saved.generic?.account || {}) },
      },
    };
  } catch {
    return DEFAULTS;
  }
}

const PREVIEW_FEN = "r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 0 1";

const SECTION_DATA: [Section, string, string][] = [
  ["board", "Board & pieces", "▦"],
  ["sound", "Sound", "♪"],
  ["play", "Game behavior", "♟"],
  ["notifications", "Notifications", "◔"],
  ["privacy", "Privacy", "⚿"],
  ["account", "Account", "◉"],
];

const toggleStyle = (on: boolean): CSSProperties => ({
  width: 42,
  height: 24,
  borderRadius: 13,
  flexShrink: 0,
  background: on ? color.accent : "#33333b",
  position: "relative",
  transition: "all .15s",
  boxShadow: on ? "inset -18px 0 0 -9px #1a1024" : "inset 18px 0 0 -9px #888",
  cursor: "pointer",
  border: "none",
});

export default function Settings() {
  const [section, setSection] = useState<Section>("board");
  const [saved, setSaved] = useState(false);
  const [settings, setSettings] = useState<Settings>(loadSettings);

  // Persist + clear the saved flag on any settings change.
  const update = (next: Settings) => {
    setSettings(next);
    setSaved(false);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch {}
  };

  const setTheme = (id: string) => update({ ...settings, themeId: id });
  const setPieces = (p: string) => update({ ...settings, pieceSet: p });
  const toggleCoords = () => update({ ...settings, showCoords: !settings.showCoords });
  const toggleBoard = (k: keyof BoardOpts) =>
    update({ ...settings, boardOpts: { ...settings.boardOpts, [k]: !settings.boardOpts[k] } });
  const toggleGeneric = <G extends keyof Generic, K extends keyof Generic[G]>(grp: G, k: K) =>
    update({ ...settings, generic: { ...settings.generic, [grp]: { ...settings.generic[grp], [k]: !settings.generic[grp][k] } } });
  const setGenericVal = <G extends keyof Generic, K extends keyof Generic[G]>(grp: G, k: K, v: Generic[G][K]) =>
    update({ ...settings, generic: { ...settings.generic, [grp]: { ...settings.generic[grp], [k]: v } } });

  const save = () => setSaved(true);
  const reset = () => {
    const next: Settings = {
      ...settings,
      themeId: "green",
      pieceSet: "classic",
      showCoords: true,
      boardOpts: { animation: true, highlight: true, ghost: true },
    };
    update(next);
  };

  const th = THEMES.find((t) => t[0] === settings.themeId) || THEMES[0];
  const isBoard = section === "board";

  const saveStyle: CSSProperties = {
    height: 44,
    padding: "0 22px",
    borderRadius: 11,
    fontWeight: 700,
    fontSize: 14,
    background: saved ? "#26262f" : "linear-gradient(140deg,#bda1f7,#9a73ef)",
    color: saved ? "#86bd74" : "#1a1024",
    border: saved ? "1px solid rgba(134,189,116,.3)" : "none",
    cursor: "pointer",
  };

  const sideStyle = (id: Section): CSSProperties => ({
    display: "flex",
    alignItems: "center",
    gap: 11,
    width: "100%",
    padding: "10px 12px",
    borderRadius: 10,
    background: section === id ? "rgba(183,148,246,.13)" : "transparent",
    color: section === id ? "#ececee" : "#9a9aa6",
    transition: "all .1s",
    textAlign: "left",
    cursor: "pointer",
    border: "none",
  });

  return (
    <main style={{ flex: 1, display: "flex", justifyContent: "center", padding: "24px 18px 48px", width: "100%" }}>
      <div style={{ width: "100%", maxWidth: 1080, display: "flex", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>

        {/* SIDEBAR */}
        <aside style={{ flex: "1 1 200px", minWidth: 190, maxWidth: 240, position: "sticky", top: 78, display: "flex", flexDirection: "column", gap: 2 }}>
          <div style={{ fontSize: 22, fontWeight: 800, letterSpacing: "-.02em", padding: "6px 12px 14px" }}>Settings</div>
          {SECTION_DATA.map(([id, label, icon]) => (
            <button key={id} className="ocside" onClick={() => setSection(id)} style={sideStyle(id)}>
              <span style={{ fontSize: 16, width: 20, textAlign: "center" }}>{icon}</span>
              <span style={{ fontWeight: 600, fontSize: 14 }}>{label}</span>
            </button>
          ))}
        </aside>

        {/* CONTENT */}
        <section style={{ flex: "3 1 560px", minWidth: 300, display: "flex", flexDirection: "column", gap: 18 }}>

          {isBoard && <BoardSection th={th} settings={settings} setTheme={setTheme} setPieces={setPieces} toggleCoords={toggleCoords} toggleBoard={toggleBoard} />}

          {!isBoard && <GenericSection section={section} generic={settings.generic} toggleGeneric={toggleGeneric} setGenericVal={setGenericVal} />}

          <div style={{ display: "flex", gap: 10, paddingTop: 4 }}>
            <button onClick={save} style={saveStyle}>{saved ? "✓ Saved" : "Save changes"}</button>
            <button onClick={reset} style={{ height: 44, padding: "0 18px", borderRadius: 11, background: "#1c1c23", border: "1px solid rgba(255,255,255,.07)", color: "#c3c3cb", fontWeight: 600, fontSize: 14, cursor: "pointer" }}>Reset to defaults</button>
          </div>
        </section>
      </div>
    </main>
  );
}

// ----- BOARD SECTION -----
function BoardSection({
  th, settings, setTheme, setPieces, toggleCoords, toggleBoard,
}: {
  th: [string, string, string, string, string, string];
  settings: Settings;
  setTheme: (id: string) => void;
  setPieces: (p: string) => void;
  toggleCoords: () => void;
  toggleBoard: (k: keyof BoardOpts) => void;
}) {
  const light = th[2], dark = th[3];
  const themeName = th[1];
  const pieceLabel = settings.pieceSet === "outline" ? "Outline pieces" : "Classic pieces";

  const pieceSets: [string, string, string, string][] = [
    ["classic", "Classic", "♞", ""],
    ["outline", "Outline", "♘", "color:#ececee"],
  ];

  // [key, label, desc, on, onClick]
  const boardToggles: [keyof BoardOpts | "coords", string, string, boolean, () => void][] = [
    ["coords", "Show coordinates", "Rank and file labels on the board", settings.showCoords, toggleCoords],
    ["highlight", "Highlight last move", "Tint the squares of the most recent move", settings.boardOpts.highlight, () => toggleBoard("highlight")],
    ["animation", "Piece animation", "Animate pieces sliding to their squares", settings.boardOpts.animation, () => toggleBoard("animation")],
  ];

  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 22, alignItems: "flex-start" }}>
      <div style={{ flex: "1 1 260px", minWidth: 240, position: "sticky", top: 78 }}>
        <div style={{ fontSize: 11, fontWeight: 600, color: "#7a7a84", letterSpacing: ".05em", textTransform: "uppercase", marginBottom: 9 }}>Live preview</div>
        <div style={{ borderRadius: 9, overflow: "hidden", boxShadow: "0 14px 40px rgba(0,0,0,.45)" }}>
          <Board fen={PREVIEW_FEN} light={light} dark={dark} coords={settings.showCoords} lastFrom="e2" lastTo="e4" />
        </div>
        <div style={{ fontSize: 12, color: "#8a8a94", textAlign: "center", marginTop: 8, fontFamily: font.mono }}>{themeName} · {pieceLabel}</div>
      </div>

      <div style={{ flex: "1 1 280px", minWidth: 260, display: "flex", flexDirection: "column", gap: 20 }}>
        <div>
          <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 11 }}>Board theme</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(96px,1fr))", gap: 10 }}>
            {THEMES.map(([id, name, tLight, tDark]) => {
              const active = settings.themeId === id;
              return (
                <button key={id} className="ocswatch" onClick={() => setTheme(id)} style={{
                  background: active ? "rgba(183,148,246,.1)" : "#1c1c23",
                  border: "1px solid " + (active ? "rgba(183,148,246,.4)" : "rgba(255,255,255,.06)"),
                  borderRadius: 11, padding: 9, display: "flex", flexDirection: "column", alignItems: "center", cursor: "pointer",
                }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", width: "100%", height: 46, borderRadius: 7, overflow: "hidden" }}>
                    <div style={{ background: tLight }} />
                    <div style={{ background: tDark }} />
                    <div style={{ background: tDark }} />
                    <div style={{ background: tLight }} />
                  </div>
                  <div style={{ fontSize: 11.5, fontWeight: 600, marginTop: 6, color: active ? "#ececee" : "#9a9aa6" }}>{name}</div>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 11 }}>Piece set</div>
          <div style={{ display: "flex", gap: 9 }}>
            {pieceSets.map(([id, name, glyph, glyphCss]) => {
              const active = settings.pieceSet === id;
              return (
                <button key={id} onClick={() => setPieces(id)} style={{
                  flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 6, padding: "13px 0", borderRadius: 12,
                  background: active ? "rgba(183,148,246,.1)" : "#1c1c23",
                  border: "1px solid " + (active ? "rgba(183,148,246,.4)" : "rgba(255,255,255,.06)"),
                  color: active ? "#ececee" : "#c3c3cb", cursor: "pointer",
                }}>
                  <span style={{ fontSize: 30, lineHeight: 1, fontFamily: "'Arial Unicode MS','Segoe UI Symbol',sans-serif", color: glyphCss ? "#ececee" : undefined }}>{glyph}</span>
                  <span style={{ fontSize: 12.5, fontWeight: 600 }}>{name}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          {boardToggles.map(([k, label, desc, on, onClick]) => (
            <button key={k} onClick={onClick} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 4px", borderBottom: "1px solid rgba(255,255,255,.04)", textAlign: "left", background: "none", border: "none", cursor: "pointer" }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 14, fontWeight: 600 }}>{label}</div>
                <div style={{ fontSize: 12, color: "#8a8a94" }}>{desc}</div>
              </div>
              <span style={toggleStyle(on)} />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// ----- GENERIC SECTIONS (toggle / select / value cards) -----
type Row =
  | { label: string; desc: string; kind: "toggle"; on: boolean; onClick: () => void }
  | { label: string; desc: string; kind: "select"; value: string; options: string[]; onSelect: (o: string) => void }
  | { label: string; desc: string; kind: "value"; value: string };
interface Group { title: string; rows: Row[] }

function GenericSection({
  section, generic, toggleGeneric, setGenericVal,
}: {
  section: Section;
  generic: Generic;
  toggleGeneric: <G extends keyof Generic, K extends keyof Generic[G]>(grp: G, k: K) => void;
  setGenericVal: <G extends keyof Generic, K extends keyof Generic[G]>(grp: G, k: K, v: Generic[G][K]) => void;
}) {
  const { user, logout } = useSession();
  let genericTitle = "";
  let genericGroups: Group[] = [];

  const tog = <G extends keyof Generic, K extends keyof Generic[G]>(grp: G, k: K, label: string, desc: string): Row =>
    ({ label, desc, kind: "toggle", on: !!generic[grp][k], onClick: () => toggleGeneric(grp, k) });
  const sel = <G extends keyof Generic, K extends keyof Generic[G]>(grp: G, k: K, label: string, desc: string, options: string[]): Row =>
    ({ label, desc, kind: "select", value: String(generic[grp][k]), options, onSelect: (o) => setGenericVal(grp, k, o as Generic[G][K]) });
  const val = (label: string, desc: string, value: string): Row => ({ label, desc, kind: "value", value });

  if (section === "sound") {
    genericTitle = "Sound";
    genericGroups = [{ title: "Audio", rows: [
      tog("sound", "master", "Master sound", "Enable all sound effects"),
      tog("sound", "moveSound", "Move sounds", "Click when a piece moves or captures"),
      tog("sound", "lowTime", "Low-time warning", "Alert when your clock drops below 20s"),
      tog("sound", "opponent", "Opponent moved", "Play a sound on your opponent's move"),
      val("Volume", "Master output level", generic.sound.volume),
    ] }];
  } else if (section === "play") {
    genericTitle = "Game behavior";
    genericGroups = [{ title: "During the game", rows: [
      tog("play", "confirmResign", "Confirm resignation", "Ask before you resign or offer a draw"),
      tog("play", "premove", "Premoves", "Queue your move during the opponent's turn"),
      tog("play", "autoQueen", "Auto-promote to queen", "Skip the promotion picker"),
      tog("play", "takebacks", "Allow takebacks", "Let opponents request to undo a move"),
      tog("play", "zen", "Zen mode", "Hide ratings and clutter while playing"),
    ] }];
  } else if (section === "notifications") {
    genericTitle = "Notifications";
    genericGroups = [{ title: "Notify me about", rows: [
      tog("notifications", "challenges", "Challenges", "When someone challenges you to a game"),
      tog("notifications", "messages", "Direct messages", "New private messages"),
      tog("notifications", "tourney", "Tournament alerts", "Start reminders for tournaments you've joined"),
      tog("notifications", "forum", "Forum replies", "Replies to your threads and posts"),
    ] }];
  } else if (section === "privacy") {
    genericTitle = "Privacy";
    genericGroups = [{ title: "Visibility", rows: [
      tog("privacy", "onlineStatus", "Show online status", "Let others see when you're online"),
      tog("privacy", "shareGames", "Share my games", "Make your games publicly viewable"),
      sel("privacy", "allowChallenges", "Who can challenge me", "Limit incoming game challenges", ["Everyone", "Friends", "Nobody"]),
      sel("privacy", "allowMessages", "Who can message me", "Limit incoming direct messages", ["Everyone", "Friends", "Nobody"]),
    ] }];
  } else if (section === "account") {
    genericTitle = "Account";
    // Real account data, gated behind auth — never show a fabricated email or a
    // destructive "close account" control to a logged-out (or any) visitor.
    if (!user) {
      genericGroups = [{ title: "Account", rows: [val("Not signed in", "Sign in to view and manage your account", "—")] }];
    } else {
      genericGroups = [{ title: "Profile", rows: [
        val("Username", "Your public display name", user.username),
        val("Email", "Used for sign-in and recovery", user.email || "—"),
        val("Country", "Shown on your profile", user.country || "—"),
        val("Member since", "Account creation date", new Date(user.created_at).toLocaleDateString(undefined, { year: "numeric", month: "short" })),
      ] }];
    }
  }

  const selBtn = (active: boolean): CSSProperties => ({
    fontSize: 12.5, fontWeight: 600, padding: "6px 12px", borderRadius: 8,
    color: active ? "#1a1024" : "#9a9aa6",
    background: active ? color.accent : "#22222b",
    border: "1px solid rgba(255,255,255,.05)", cursor: "pointer",
  });

  return (
    <>
      <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: "-.01em" }}>{genericTitle}</div>
      {genericGroups.map((g) => (
        <div key={g.title} style={{ background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 16, overflow: "hidden" }}>
          <div style={{ padding: "13px 17px", fontSize: 13, fontWeight: 700, color: "#cfcfd6", borderBottom: "1px solid rgba(255,255,255,.05)" }}>{g.title}</div>
          {g.rows.map((r) => (
            <div key={r.label} style={{ display: "flex", alignItems: "center", gap: 14, padding: "14px 17px", borderBottom: "1px solid rgba(255,255,255,.03)" }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 14, fontWeight: 600 }}>{r.label}</div>
                <div style={{ fontSize: 12.5, color: "#8a8a94" }}>{r.desc}</div>
              </div>
              {r.kind === "toggle" && <button onClick={r.onClick} style={toggleStyle(r.on)} />}
              {r.kind === "select" && (
                <div style={{ display: "flex", gap: 5 }}>
                  {r.options.map((o) => (
                    <button key={o} onClick={() => r.onSelect(o)} style={selBtn(r.value === o)}>{o}</button>
                  ))}
                </div>
              )}
              {r.kind === "value" && <span style={{ fontSize: 13.5, color: "#9a9aa6", fontFamily: font.mono }}>{r.value}</span>}
            </div>
          ))}
        </div>
      ))}
      {section === "account" && user && (
        <div style={{ background: "#1c1c23", border: "1px solid rgba(255,255,255,.06)", borderRadius: 16, padding: "16px 17px", display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
          <div style={{ flex: 1, minWidth: 200 }}>
            <div style={{ fontSize: 14, fontWeight: 700 }}>Sign out</div>
            <div style={{ fontSize: 12.5, color: "#9a9aa6" }}>End your session on this device.</div>
          </div>
          <button onClick={() => logout()} style={{ height: 38, padding: "0 16px", borderRadius: 10, background: "#26262f", border: "1px solid rgba(255,255,255,.08)", color: "#d7d7dd", fontWeight: 600, fontSize: 13, cursor: "pointer" }}>Log out</button>
        </div>
      )}
    </>
  );
}
