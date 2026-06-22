// User profile — ratings + recent games from /api/users/:username.
import { useEffect, useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { api, User } from "../lib/api";
import { useSession } from "../lib/session";
import { color, font } from "../theme/tokens";

const CATS = ["bullet", "blitz", "rapid", "classical", "puzzle"];
const CAT_LABEL: Record<string, string> = { bullet: "Bullet", blitz: "Blitz", rapid: "Rapid", classical: "Classical", puzzle: "Puzzle" };

export default function Profile() {
  const { username } = useParams();
  const navigate = useNavigate();
  const { user } = useSession();
  const [data, setData] = useState<(User & { recentGames: any[]; followers: number; following: number; isFollowing: boolean }) | null>(null);
  const [error, setError] = useState("");
  const [following, setFollowing] = useState(false);
  const [followers, setFollowers] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setData(null);
    setError("");
    if (!username) return;
    api.profile(username).then((d) => { setData(d); setFollowing(d.isFollowing); setFollowers(d.followers); }).catch((e) => setError(e.message));
  }, [username]);

  const toggleFollow = async () => {
    if (!username || busy) return;
    setBusy(true);
    try {
      if (following) { await api.unfollow(username); setFollowing(false); setFollowers((n) => Math.max(0, n - 1)); }
      else { await api.follow(username); setFollowing(true); setFollowers((n) => n + 1); }
    } catch {}
    finally { setBusy(false); }
  };

  if (error) return <main style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}><div style={{ color: color.textMute }}>{error === "not found" ? `No player “${username}”` : error}</div></main>;
  if (!data) return <main style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}><div style={{ color: color.textMute }}>Loading…</div></main>;

  const joined = new Date(data.created_at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

  return (
    <main style={{ flex: 1, display: "flex", justifyContent: "center", padding: "24px 18px 48px", width: "100%" }}>
      <div style={{ width: "100%", maxWidth: 900, display: "flex", flexDirection: "column", gap: 20 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div style={{ width: 64, height: 64, borderRadius: 16, background: "linear-gradient(135deg,#3a3a46,#26262e)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 30, fontWeight: 700, color: "#cdb8f5" }}>
            {data.username[0].toUpperCase()}
          </div>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              {data.title && <span style={{ fontSize: 12, fontWeight: 800, color: "#d8a35e", background: "rgba(216,163,94,.14)", borderRadius: 5, padding: "2px 7px" }}>{data.title}</span>}
              <h1 style={{ margin: 0, fontSize: 26, fontWeight: 800, letterSpacing: "-.02em" }}>{data.username}</h1>
            </div>
            <div style={{ fontSize: 13, color: color.textMute, marginTop: 2 }}>{data.country ? data.country + " · " : ""}Joined {joined}</div>
            <div style={{ fontSize: 13, color: color.textDim, marginTop: 6, display: "flex", gap: 14 }}>
              <span><b style={{ color: color.text }}>{followers}</b> followers</span>
              <span><b style={{ color: color.text }}>{data.following}</b> following</span>
            </div>
          </div>
          {user && user.username !== data.username && (
            <div style={{ marginLeft: "auto", display: "flex", gap: 9 }}>
              <button onClick={() => navigate(`/community?to=${encodeURIComponent(data.username)}`)} style={{ padding: "10px 18px", borderRadius: 11, fontWeight: 700, fontSize: 14, border: `1px solid ${color.border}`, background: color.surface, color: color.textDim }}>Message</button>
              <button onClick={toggleFollow} disabled={busy} style={{ padding: "10px 20px", borderRadius: 11, fontWeight: 700, fontSize: 14, border: following ? `1px solid ${color.border}` : "none", background: following ? color.surface : "linear-gradient(140deg,#bda1f7,#9a73ef)", color: following ? color.textDim : color.accentInk }}>
                {following ? "Following ✓" : "Follow"}
              </button>
            </div>
          )}
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(150px,1fr))", gap: 12 }}>
          {CATS.map((cat) => {
            const r = data.ratings[cat];
            const has = r && r.games > 0;
            return (
              <div key={cat} style={{ background: color.surface, border: `1px solid ${color.border}`, borderRadius: 14, padding: "14px 16px" }}>
                <div style={{ fontSize: 12.5, color: color.textMute }}>{CAT_LABEL[cat]}</div>
                <div style={{ fontSize: 26, fontWeight: 800, fontFamily: font.mono, marginTop: 3, color: has ? color.text : "#55555e" }}>{has ? Math.round(r.rating) : "—"}</div>
                <div style={{ fontSize: 12, color: color.textFaint }}>{has ? `${r.games} games` : "unrated"}</div>
              </div>
            );
          })}
        </div>

        <div style={{ background: color.surface, border: `1px solid ${color.border}`, borderRadius: 14, overflow: "hidden" }}>
          <div style={{ padding: "13px 16px", borderBottom: `1px solid ${color.borderSoft}`, fontSize: 14.5, fontWeight: 700 }}>Recent games</div>
          {data.recentGames.length === 0 ? (
            <div style={{ padding: "26px 16px", textAlign: "center", color: color.textFaint, fontSize: 13.5 }}>No games yet.</div>
          ) : (
            data.recentGames.map((g) => {
              // key on the stored player id (not the spoofable display name)
              const isWhite = g.white_id != null ? g.white_id === data.id : g.white_name === data.username;
              const won = (isWhite && g.result === "1-0") || (!isWhite && g.result === "0-1");
              const draw = g.result === "1/2-1/2";
              const opp = isWhite ? g.black_name : g.white_name;
              return (
                <div key={g.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 16px", borderBottom: `1px solid rgba(255,255,255,.03)` }}>
                  <span style={{ width: 8, height: 8, borderRadius: 2, background: draw ? "#8a8a94" : won ? "#86a25e" : "#d98b80", flexShrink: 0 }} />
                  <span style={{ flex: 1, fontSize: 14, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    vs <span style={{ fontWeight: 600 }}>{opp}</span>
                    <span style={{ color: color.textMute, fontSize: 12.5 }}> · {isWhite ? "White" : "Black"}</span>
                  </span>
                  {g.category && <span style={{ fontSize: 11.5, color: color.textMute, fontFamily: font.mono }}>{g.time_control || g.category}</span>}
                  <span style={{ fontSize: 13, fontWeight: 700, fontFamily: font.mono, color: draw ? "#8a8a94" : won ? "#86a25e" : "#d98b80", width: 40, textAlign: "right" }}>{draw ? "½–½" : won ? "Win" : "Loss"}</span>
                </div>
              );
            })
          )}
        </div>

        <Link to="/" style={{ fontSize: 13, color: color.accent }}>← Back to play</Link>
      </div>
    </main>
  );
}
