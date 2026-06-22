// Variants — ported from Variants.dc.html.
// DCLogic class -> function component; VARIANTS data kept verbatim.
import { CSSProperties, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import Board from "../components/Board";
import { randomChess960Fen, START_FEN } from "../engine/chess";
import { useSession } from "../lib/session";
import { seek, pollSeek, cancelSeek } from "../lib/online";
import { color, font } from "../theme/tokens";

interface Variant {
  id: string;
  name: string;
  icon: string;
  tagline: string;
  players: number;
  difficulty: number;
  fen: string;
  intro: string;
  rules: string[];
}

const VARIANTS: Variant[] = [
  {
    id: "chess960", name: "Chess960", icon: "🎲", tagline: "Fischer Random — the back rank is shuffled.", players: 1842, difficulty: 3,
    fen: "nrbqkbrn/pppppppp/8/8/8/8/PPPPPPPP/NRBQKBRN w KQkq - 0 1",
    intro: "Also called Fischer Random. The pieces on the back rank are placed at random (one of 960 legal arrangements), identical for both sides. Opening theory goes out the window — you have to think from move one.",
    rules: ["The back-rank pieces are shuffled, but bishops always start on opposite colors and the king always sits between the two rooks.", "Castling still exists: the king and rook end on their usual c1/g1 (or c8/g8) squares, however they started.", "All other rules — checkmate, en passant, promotion — are unchanged."],
  },
  {
    id: "crazyhouse", name: "Crazyhouse", icon: "♻", tagline: "Captured pieces switch sides and can be dropped.", players: 734, difficulty: 4,
    fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    intro: "When you capture an enemy piece, it joins your reserve — and on a later turn you can 'drop' it onto an empty square instead of moving. Material is never really gone, so attacks are relentless.",
    rules: ["A captured piece flips color and goes to the capturing player's pocket.", "Instead of a normal move, you may drop a pocketed piece on any empty square (pawns not on the 1st or 8th rank).", "Dropping a piece to give checkmate is fully legal — and very common."],
  },
  {
    id: "kingofthehill", name: "King of the Hill", icon: "⛰", tagline: "March your king to the center to win.", players: 521, difficulty: 2,
    fen: "rnbqkbnr/pppppppp/8/3PP3/3pp3/8/PPP2PPP/RNBQKBNR w KQkq - 0 1",
    intro: "An extra way to win: get your king safely to one of the four central squares (d4, e4, d5, e5). Suddenly the king is an attacker, and racing it to the hill becomes a real plan.",
    rules: ["Moving your king to d4, e4, d5 or e5 wins the game instantly.", "You still can't move into check — the king must reach the center safely.", "Normal checkmate also still wins, so you must juggle attack, defense, and the king-march."],
  },
  {
    id: "threecheck", name: "Three-check", icon: "✓", tagline: "Check the enemy king three times and win.", players: 612, difficulty: 2,
    fen: "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2",
    intro: "Checkmate still wins — but so does delivering check three times. Every check counts, so even 'harmless' checks become precious, and exposed kings are far more dangerous.",
    rules: ["Give check three times (not necessarily in a row) and you win immediately.", "A double check counts as a single check toward the total.", "Because checks win games, kings get hunted early — opening sacrifices for a check sequence are common."],
  },
  {
    id: "antichess", name: "Antichess", icon: "🙃", tagline: "Lose all your pieces on purpose.", players: 488, difficulty: 3,
    fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1",
    intro: "The goal is reversed: the first player to lose all their pieces (or get stalemated) wins. Capturing is compulsory, which turns the whole game into a forcing puzzle.",
    rules: ["If you can capture, you must — and if several captures are available, you choose which.", "There is no check or checkmate; the king is an ordinary piece and can be captured.", "You win by losing all your pieces or having no legal move. Pawns may promote to a king."],
  },
  {
    id: "atomic", name: "Atomic", icon: "💥", tagline: "Captures explode — and take neighbors with them.", players: 559, difficulty: 4,
    fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    intro: "Every capture sets off an explosion that wipes out the capturing piece, the captured piece, and all non-pawn pieces on the eight adjacent squares. You can win by blowing up the enemy king.",
    rules: ["On a capture, the capturing piece and every adjacent non-pawn piece are removed along with the captured piece.", "If the explosion destroys a king, that side loses — even if it was your own capture.", "Kings cannot capture (it would blow themselves up), and adjacent kings can't be exploded apart."],
  },
  {
    id: "horde", name: "Horde", icon: "⚔", tagline: "36 pawns versus a full army.", players: 297, difficulty: 3,
    fen: "rnbqkbnr/pppppppp/8/1PP2PP1/PPPPPPPP/PPPPPPPP/PPPPPPPP/PPPPPPPP w kq - 0 1",
    intro: "An asymmetric battle. White has 36 pawns and nothing else; Black has a standard army. White wins by checkmating Black; Black wins by capturing every last white pawn.",
    rules: ["White is a horde of pawns — no pieces, no king to checkmate.", "White wins by checkmating the black king; Black wins by capturing all of the pawns.", "White's first-rank pawns may advance two squares, and Black can give check freely since the horde has no king."],
  },
  {
    id: "racingkings", name: "Racing Kings", icon: "🏁", tagline: "No checks — just race both kings to rank 8.", players: 263, difficulty: 3,
    fen: "8/8/8/8/8/8/krbnNBRK/qrbnNBRQ w - - 0 1",
    intro: "There are no pawns and no checks allowed at all. Both kings start on the first rank and race to the eighth — the first to arrive wins. Timing and tempo are everything.",
    rules: ["Giving check is completely illegal — you may never attack the enemy king.", "The first king to reach the eighth rank wins the game.", "If White reaches rank 8 and Black can immediately follow, the game is a draw — so move order matters enormously."],
  },
];

export default function Variants() {
  const navigate = useNavigate();
  const { user } = useSession();
  const [view, setView] = useState<"grid" | "detail">("grid");
  const [variantId, setVariantId] = useState<string | null>(null);
  const [fen960, setFen960] = useState<string | null>(null);
  const [pos960, setPos960] = useState(518);
  const [spinning, setSpinning] = useState(false);
  const [searching, setSearching] = useState(false);
  const seekId = useRef<string | null>(null);
  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  // online matchmaking for a variant (casual, 5+3) — pairs only with the same variant
  const playOnline = async (variant: string) => {
    setSearching(true);
    try {
      const go = (id: string, color?: string) => { stopSearch(); navigate(`/play/${id}?color=${color || "white"}&tc=5%2B3&rated=0`); };
      const r = await seek("5+3", false, variant);
      if (r.matched && r.gameId) return go(r.gameId, r.color);
      seekId.current = r.seekId || null;
      pollTimer.current = setInterval(async () => {
        if (!seekId.current) return;
        try { const p = await pollSeek(seekId.current); if (p.matched && p.gameId) go(p.gameId, p.color); } catch {}
      }, 1200);
    } catch { stopSearch(); }
  };
  const stopSearch = () => {
    if (pollTimer.current) clearInterval(pollTimer.current);
    pollTimer.current = null;
    if (seekId.current) { cancelSeek(seekId.current).catch(() => {}); seekId.current = null; }
    setSearching(false);
  };

  const roll = () => {
    setFen960(randomChess960Fen());
    setPos960(1 + ((Math.random() * 960) | 0));
  };

  const open = (id: string) => {
    setView("detail");
    setVariantId(id);
    if (id === "chess960") roll();
  };
  const backGrid = () => setView("grid");
  const shuffle960 = () => {
    setSpinning(true);
    setTimeout(() => {
      roll();
      setSpinning(false);
    }, 360);
  };

  return (
    <main style={{ flex: 1, display: "flex", justifyContent: "center", padding: "24px 18px 48px", width: "100%" }}>
      <div style={{ width: "100%", maxWidth: 1100 }}>

        {/* GRID */}
        {view === "grid" && (
          <>
            <div style={{ marginBottom: 22 }}>
              <h1 style={{ margin: 0, fontSize: 25, fontWeight: 800, letterSpacing: "-.02em" }}>Variants</h1>
              <p style={{ margin: "5px 0 0", fontSize: 14.5, color: color.textDim, maxWidth: 600 }}>Chess, but with a twist. Each variant changes one rule — and everything that follows. Pick one to learn the rules and starting position.</p>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(280px,1fr))", gap: 16 }}>
              {VARIANTS.map((v) => (
                <button key={v.id} onClick={() => open(v.id)} className="occard" style={{ textAlign: "left", background: color.surface, border: `1px solid ${color.border}`, borderRadius: 16, overflow: "hidden", display: "flex", flexDirection: "column" }}>
                  <div style={{ display: "flex", gap: 14, padding: "15px 16px 12px" }}>
                    <div style={{ flex: "0 0 88px", width: 88 }}><Board fen={v.fen} /></div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 16, fontWeight: 700 }}>{v.name}</div>
                      <div style={{ fontSize: 12.5, color: color.textDim, lineHeight: 1.4, marginTop: 3 }}>{v.tagline}</div>
                    </div>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 16px", borderTop: "1px solid rgba(255,255,255,.05)", marginTop: "auto" }}>
                    <span style={{ display: "flex", gap: 3, alignItems: "center" }}>{[0, 1, 2, 3, 4].map((i) => (<span key={i} style={{ width: 7, height: 7, borderRadius: "50%", background: i < v.difficulty ? "#bda1f7" : "#33333b" }} />))}</span>
                    <span style={{ fontSize: 12.5, fontWeight: 700, color: "#bda1f7" }}>Learn →</span>
                  </div>
                </button>
              ))}
            </div>
          </>
        )}

        {/* DETAIL */}
        {view === "detail" && (() => {
          const v = VARIANTS.find((x) => x.id === variantId) || VARIANTS[0];
          const is960 = v.id === "chess960";
          const fen = is960 && fen960 ? fen960 : v.fen;
          // variants with real engine support — playable vs computer
          const playable = ["chess960", "threecheck", "kingofthehill", "racingkings", "antichess", "horde", "atomic", "crazyhouse"].includes(v.id);
          // start position: 960 = rolled board; three-check/KOTH keep the standard start;
          // racing kings / horde / antichess use their own setup FEN (incl. correct castling rights)
          const playFen = v.id === "chess960" ? fen : (v.id === "threecheck" || v.id === "kingofthehill") ? START_FEN : v.fen;
          const playHref = `/game?variant=${v.id}&fen=${encodeURIComponent(playFen)}`;
          const spinStyle: CSSProperties = { display: "inline-block", fontSize: 16, animation: spinning ? "ocspin .36s linear" : "none" };
          return (
            <>
              <button onClick={backGrid} style={{ fontSize: 13, color: color.textDim, marginBottom: 16 }}>← All variants</button>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 26, alignItems: "flex-start" }}>
                <div style={{ flex: "1 1 300px", minWidth: 280, maxWidth: 400, position: "sticky", top: 78 }}>
                  <div style={{ borderRadius: 9, overflow: "hidden", boxShadow: "0 14px 40px rgba(0,0,0,.45)" }}><Board fen={fen} coords /></div>
                  {is960 && (
                    <button onClick={shuffle960} className="ocghost" style={{ width: "100%", marginTop: 11, height: 44, borderRadius: 11, background: color.surface, border: "1px solid rgba(255,255,255,.07)", color: "#d7d7dd", fontWeight: 600, fontSize: 13.5, display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
                      <span style={spinStyle}>⟳</span> Shuffle position <span style={{ fontFamily: font.mono, color: "#bda1f7" }}>#{pos960}</span>
                    </button>
                  )}
                  <div style={{ fontSize: 11.5, color: color.textFaint, textAlign: "center", marginTop: 9, fontFamily: font.mono, wordBreak: "break-all", padding: "0 6px" }}>{fen}</div>
                </div>

                <div style={{ flex: "1 1 340px", minWidth: 300, display: "flex", flexDirection: "column", gap: 20 }}>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}><span style={{ fontSize: 27 }}>{v.icon}</span><h1 style={{ margin: 0, fontSize: 28, fontWeight: 800, letterSpacing: "-.02em" }}>{v.name}</h1></div>
                    <p style={{ margin: "8px 0 0", fontSize: 15.5, lineHeight: 1.55, color: "#cfcfd6" }}>{v.intro}</p>
                  </div>

                  <div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: "#cfcfd6", letterSpacing: ".02em", marginBottom: 10 }}>How it differs</div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
                      {v.rules.map((r, i) => (
                        <div key={i} style={{ display: "flex", gap: 11, alignItems: "flex-start", background: "#1a1a21", border: "1px solid rgba(255,255,255,.05)", borderRadius: 12, padding: "13px 15px" }}><span style={{ color: "#bda1f7", fontSize: 15, lineHeight: 1.4 }}>▸</span><span style={{ fontSize: 14, lineHeight: 1.5, color: "#cfcfd6" }}>{r}</span></div>
                      ))}
                    </div>
                  </div>

                  <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
                    <div style={{ flex: 1, minWidth: 120, background: color.surface, border: `1px solid ${color.border}`, borderRadius: 13, padding: "13px 15px" }}><div style={{ fontSize: 12, color: color.textMute }}>Difficulty</div><div style={{ display: "flex", gap: 3, marginTop: 6 }}>{[0, 1, 2, 3, 4].map((i) => (<span key={i} style={{ width: 9, height: 9, borderRadius: "50%", background: i < v.difficulty ? "#bda1f7" : "#33333b" }} />))}</div></div>
                  </div>

                  {playable ? (
                    /* implemented at the engine level — vs the computer or online vs a human */
                    searching ? (
                      <div style={{ background: "#1a1a21", border: "1px solid rgba(255,255,255,.06)", borderRadius: 13, padding: "16px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                        <span style={{ fontSize: 14, color: "#d7d7dd" }}>Searching for a {v.name} opponent…</span>
                        <button onClick={stopSearch} style={{ height: 38, padding: "0 16px", borderRadius: 10, background: color.surface, border: `1px solid ${color.border}`, color: "#c3c3cb", fontWeight: 600, fontSize: 13.5 }}>Cancel</button>
                      </div>
                    ) : (
                      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                        <Link to={playHref} className="ocplay" style={{ flex: "1 1 180px", height: 48, borderRadius: 12, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: "#1a1024", fontWeight: 800, fontSize: 15, display: "flex", alignItems: "center", justifyContent: "center" }}>vs Computer</Link>
                        {user
                          ? <button onClick={() => playOnline(v.id)} className="ocghost" style={{ flex: "1 1 180px", height: 48, borderRadius: 12, background: color.surface, border: "1px solid rgba(255,255,255,.08)", color: "#d7d7dd", fontWeight: 700, fontSize: 15 }}>Play online</button>
                          : <Link to={playHref} className="ocghost" style={{ flex: "1 1 180px", height: 48, borderRadius: 12, background: color.surface, border: "1px solid rgba(255,255,255,.08)", color: color.textMute, fontWeight: 600, fontSize: 13, display: "flex", alignItems: "center", justifyContent: "center" }}>Sign in for online play</Link>}
                      </div>
                    )
                  ) : (
                    /* the remaining variants' rule engines aren't built yet — don't pretend this
                       position plays by variant rules (it wouldn't); offer standard chess. */
                    <div style={{ background: "#1a1a21", border: "1px solid rgba(255,255,255,.06)", borderRadius: 13, padding: "14px 16px" }}>
                      <div style={{ fontSize: 13.5, fontWeight: 700, color: "#d7d7dd" }}>Online play coming soon</div>
                      <div style={{ fontSize: 13, color: color.textMute, marginTop: 4, lineHeight: 1.5 }}>{v.name} isn't playable yet — the rules above are here to learn it. Want a game now?</div>
                      <Link to="/" className="ocplay" style={{ marginTop: 11, height: 44, borderRadius: 11, background: "linear-gradient(140deg,#bda1f7,#9a73ef)", color: "#1a1024", fontWeight: 800, fontSize: 14, display: "flex", alignItems: "center", justifyContent: "center" }}>Play standard chess</Link>
                    </div>
                  )}
                </div>
              </div>
            </>
          );
        })()}
      </div>
    </main>
  );
}
