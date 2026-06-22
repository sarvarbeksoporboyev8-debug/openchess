// Login / register modal.
import { useState } from "react";
import { useSession } from "../lib/session";
import { color, font, gradient } from "../theme/tokens";

export default function AuthModal({ onClose }: { onClose: () => void }) {
  const { login, register } = useSession();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    // validate up front so the user gets an instant, friendly message (and the raw
    // server identifier "usernameOrEmail…" never surfaces)
    if (!username.trim() || !password || (mode === "register" && !email.trim())) { setError("Please fill in all fields."); return; }
    setBusy(true);
    setError("");
    try {
      if (mode === "login") await login(username, password);
      else await register(username, email, password);
      onClose();
    } catch (err: any) {
      let m = err?.message || "Something went wrong";
      if (/required|usernameoremail/i.test(m)) m = "Please fill in all fields.";
      else if (/invalid credentials/i.test(m)) m = "Incorrect username/email or password.";
      setError(m);
    } finally {
      setBusy(false);
    }
  };

  const field: React.CSSProperties = { width: "100%", height: 44, borderRadius: 11, background: color.inset, border: `1px solid ${color.border}`, color: color.text, padding: "0 14px", fontSize: 14, outline: "none", marginBottom: 10 };

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(8,8,11,.7)", display: "flex", alignItems: "center", justifyContent: "center", backdropFilter: "blur(4px)", zIndex: 60, padding: 18 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: color.surface, border: `1px solid ${color.borderStrong}`, borderRadius: 18, padding: 26, width: 360, maxWidth: "100%", animation: "ocpop .16s ease", boxShadow: "0 24px 70px rgba(0,0,0,.6)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 18 }}>
          <div style={{ width: 30, height: 30, borderRadius: 8, background: gradient.logo, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, color: "#fff" }}>♞</div>
          <div style={{ fontSize: 19, fontWeight: 800 }}>{mode === "login" ? "Sign in" : "Create account"}</div>
        </div>

        <form onSubmit={submit}>
          <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder={mode === "login" ? "Username or email" : "Username"} autoFocus style={field} />
          {mode === "register" && <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" type="email" style={field} />}
          <input value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" type="password" style={field} />
          {error && <div style={{ fontSize: 13, color: "#e0726a", margin: "2px 0 10px" }}>{error}</div>}
          <button type="submit" disabled={busy} style={{ width: "100%", height: 46, borderRadius: 12, background: gradient.accent, color: color.accentInk, fontWeight: 800, fontSize: 15, opacity: busy ? 0.6 : 1 }}>
            {busy ? (mode === "login" ? "Signing in…" : "Creating account…") : mode === "login" ? "Sign in" : "Create account"}
          </button>
        </form>

        <div style={{ marginTop: 14, textAlign: "center", fontSize: 13, color: color.textMute }}>
          {mode === "login" ? "New to OpenChess? " : "Already have an account? "}
          <button onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); }} style={{ color: color.accent, fontWeight: 600, fontFamily: font.sans }}>
            {mode === "login" ? "Create one" : "Sign in"}
          </button>
        </div>
      </div>
    </div>
  );
}
