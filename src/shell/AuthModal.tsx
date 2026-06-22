// Login / register modal — email+password plus social sign-in (Google + Apple).
import { useEffect, useRef, useState } from "react";
import { useSession } from "../lib/session";
import { api } from "../lib/api";
import { color, font, gradient } from "../theme/tokens";

// load an external SDK script once (resolves immediately if already present)
function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) return resolve();
    const s = document.createElement("script");
    s.src = src; s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("failed to load " + src));
    document.head.appendChild(s);
  });
}

export default function AuthModal({ onClose }: { onClose: () => void }) {
  const { login, register, social } = useSession();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [appleReady, setAppleReady] = useState(false);
  const googleBtn = useRef<HTMLDivElement | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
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

  // wire up whichever social providers the backend reports as configured
  useEffect(() => {
    let cancelled = false;
    const finish = (p: Promise<void>) => p.then(() => { if (!cancelled) onClose(); }).catch(() => { if (!cancelled) setError("Sign-in failed — please try again."); });
    api.socialConfig().then(async (cfg) => {
      if (cancelled) return;
      if (cfg.google) {
        try {
          await loadScript("https://accounts.google.com/gsi/client");
          if (cancelled) return;
          const g = (window as any).google;
          if (g?.accounts?.id && googleBtn.current) {
            g.accounts.id.initialize({ client_id: cfg.google, callback: (resp: any) => { if (resp?.credential) finish(social("google", resp.credential)); } });
            g.accounts.id.renderButton(googleBtn.current, { theme: "filled_black", size: "large", text: "continue_with", shape: "pill", width: 308 });
          }
        } catch { /* GIS unavailable — leave the area empty */ }
      }
      if (cfg.apple) {
        try {
          await loadScript("https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js");
          if (cancelled) return;
          const a = (window as any).AppleID;
          if (a?.auth) { a.auth.init({ clientId: cfg.apple, scope: "name email", redirectURI: window.location.origin + "/", usePopup: true }); setAppleReady(true); }
        } catch { /* Apple JS unavailable */ }
      }
    }).catch(() => {});
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const appleSignIn = async () => {
    const a = (window as any).AppleID;
    if (!a?.auth) return;
    try {
      const data = await a.auth.signIn();
      const idToken = data?.authorization?.id_token;
      if (!idToken) return;
      const nm = data?.user?.name ? [data.user.name.firstName, data.user.name.lastName].filter(Boolean).join(" ") : "";
      await social("apple", idToken, nm);
      onClose();
    } catch (e: any) {
      if (e?.error && e.error !== "popup_closed_by_user") setError("Apple sign-in failed.");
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

        {/* social sign-in (rendered only for providers the backend has configured) */}
        <div style={{ display: "flex", flexDirection: "column", gap: 9, alignItems: "center" }}>
          <div ref={googleBtn} style={{ colorScheme: "light" }} />
          {appleReady && (
            <button onClick={appleSignIn} style={{ width: 308, maxWidth: "100%", height: 40, borderRadius: 20, background: "#000", color: "#fff", fontWeight: 600, fontSize: 14, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, border: "1px solid #000" }}>
              <span style={{ fontSize: 16, lineHeight: 1 }}></span> Continue with Apple
            </button>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "16px 0 14px", color: color.textMute, fontSize: 12 }}>
          <div style={{ flex: 1, height: 1, background: color.border }} /> or <div style={{ flex: 1, height: 1, background: color.border }} />
        </div>

        <form onSubmit={submit}>
          <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder={mode === "login" ? "Username or email" : "Username"} style={field} />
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
