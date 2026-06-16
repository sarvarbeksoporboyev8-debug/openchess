// Terms of Service + Privacy Policy. Exported as two route components.
// Plain-language starting templates — have them reviewed before public launch.
import { Link } from "react-router-dom";
import { color } from "../theme/tokens";

function Shell({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <main style={{ flex: 1, display: "flex", justifyContent: "center", padding: "28px 18px 56px", width: "100%" }}>
      <article style={{ width: "100%", maxWidth: 760 }}>
        <h1 style={{ margin: 0, fontSize: 28, fontWeight: 800, letterSpacing: "-.02em" }}>{title}</h1>
        <div style={{ fontSize: 13, color: color.textMute, marginTop: 4, marginBottom: 22 }}>Last updated {updated}</div>
        <div style={{ fontSize: 15, lineHeight: 1.7, color: "#cfcfd6" }}>{children}</div>
        <div style={{ marginTop: 28, fontSize: 13 }}>
          <Link to="/terms" style={{ color: color.accent }}>Terms</Link>
          <span style={{ color: color.textFaint, margin: "0 8px" }}>·</span>
          <Link to="/privacy" style={{ color: color.accent }}>Privacy</Link>
          <span style={{ color: color.textFaint, margin: "0 8px" }}>·</span>
          <Link to="/" style={{ color: color.accent }}>Home</Link>
        </div>
      </article>
    </main>
  );
}

const h2: React.CSSProperties = { fontSize: 18, fontWeight: 700, color: color.text, margin: "22px 0 6px" };

export function Terms() {
  return (
    <Shell title="Terms of Service" updated="June 2026">
      <p>Welcome to OpenChess. By creating an account or using the site you agree to these terms.</p>
      <h2 style={h2}>Your account</h2>
      <p>You are responsible for activity under your account and for keeping your password secure. One person, one account; don't impersonate others. We may suspend accounts that abuse the service.</p>
      <h2 style={h2}>Fair play</h2>
      <p>No engine assistance, result manipulation, sandbagging, or rating manipulation in rated games, tournaments, or puzzles. Accounts found cheating may be closed and their results voided.</p>
      <h2 style={h2}>Conduct</h2>
      <p>Be respectful in chat, the forum, and studies. No harassment, hate speech, spam, or illegal content. We may remove content and restrict accounts that break these rules.</p>
      <h2 style={h2}>Content</h2>
      <p>You keep ownership of studies and posts you create, and grant OpenChess a licence to host and display them. Don't post content you don't have the rights to.</p>
      <h2 style={h2}>No warranty</h2>
      <p>The service is provided "as is", without warranty. We may change or discontinue features at any time. To the extent permitted by law, OpenChess is not liable for indirect or incidental damages.</p>
      <h2 style={h2}>Contact</h2>
      <p>Questions about these terms? Reach us through the site.</p>
    </Shell>
  );
}

export function Privacy() {
  return (
    <Shell title="Privacy Policy" updated="June 2026">
      <p>This policy explains what OpenChess collects and how it's used.</p>
      <h2 style={h2}>What we collect</h2>
      <p>Account data you provide (username, email, password — stored only as a salted hash). Gameplay data you generate (games, moves, ratings, puzzle attempts, studies, forum posts). Basic technical data needed to run the service (e.g. your IP is used transiently for rate-limiting and abuse prevention).</p>
      <h2 style={h2}>How we use it</h2>
      <p>To run your account, match and rate your games, show profiles and leaderboards, power community features, and keep the site secure. We do not sell your personal data.</p>
      <h2 style={h2}>Cookies</h2>
      <p>We use a single session token to keep you signed in. No third-party advertising or tracking cookies.</p>
      <h2 style={h2}>Data location & retention</h2>
      <p>Data is stored on Cloudflare infrastructure. We keep account and game data while your account is active. You can request deletion of your account and associated data.</p>
      <h2 style={h2}>Your choices</h2>
      <p>You can edit your settings, and request access to or deletion of your data through the site.</p>
    </Shell>
  );
}
