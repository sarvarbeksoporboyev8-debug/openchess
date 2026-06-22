// App shell — header + primary nav, ported from Home.dc.html.
import { Suspense, useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { primaryNav } from "./nav";
import { color, font, gradient } from "../theme/tokens";
import { useSession } from "../lib/session";
import { displayRating } from "../lib/api";
import AuthModal from "./AuthModal";

export default function AppShell() {
  const loc = useLocation();
  const { user, logout } = useSession();
  const [showAuth, setShowAuth] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  // collapse the primary nav into a hamburger on narrow screens (previously the nav
  // was a hidden-scroll row, so most links were unreachable/undiscoverable on mobile)
  const [isMobile, setIsMobile] = useState(typeof window !== "undefined" && window.innerWidth < 880);
  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 880);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  useEffect(() => { setNavOpen(false); }, [loc.pathname]); // close the mobile menu on navigation
  return (
    <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column", background: color.bg }}>
      <header
        style={{
          display: "flex",
          alignItems: "center",
          gap: 22,
          height: 58,
          padding: "0 18px",
          background: color.surfaceAlt,
          borderBottom: `1px solid ${color.border}`,
          position: "sticky",
          top: 0,
          zIndex: 30,
          flexShrink: 0,
        }}
      >
        <Link to="/" style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
          <div
            style={{
              width: 30,
              height: 30,
              borderRadius: 8,
              background: gradient.logo,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 18,
              color: "#fff",
              boxShadow: "0 2px 8px rgba(138,99,232,.4)",
            }}
          >
            ♞
          </div>
          <span style={{ fontWeight: 800, fontSize: 18, letterSpacing: "-.02em" }}>OpenChess</span>
        </Link>

        {isMobile ? (
          <button onClick={() => setNavOpen((v) => !v)} aria-label="Menu" style={{ width: 38, height: 38, borderRadius: 9, display: "flex", alignItems: "center", justifyContent: "center", color: color.text, fontSize: 20, background: color.raised, border: `1px solid ${color.border}` }}>☰</button>
        ) : (
          <nav style={{ display: "flex", gap: 1, overflowX: "auto", scrollbarWidth: "none" }}>
            {primaryNav.map((item) => {
              const active = item.path === "/" ? loc.pathname === "/" : loc.pathname.startsWith(item.path);
              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  className="ocnav"
                  style={{ padding: "8px 13px", borderRadius: 9, fontSize: 14, fontWeight: 600, whiteSpace: "nowrap", color: active ? color.text : color.textDim, background: active ? color.accentSoft : "transparent", transition: "all .12s" }}
                >
                  {item.label}
                </NavLink>
              );
            })}
          </nav>
        )}

        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
          <button
            className="ocsound"
            title="Sound"
            style={{ width: 36, height: 36, borderRadius: 9, display: "flex", alignItems: "center", justifyContent: "center", color: color.textDim, fontSize: 16 }}
          >
            ♪
          </button>
          {user ? (
            <div style={{ position: "relative" }}>
              <button
                onClick={() => setMenuOpen((v) => !v)}
                title="Account"
                style={{ display: "flex", alignItems: "center", gap: 9, padding: "4px 10px 4px 5px", borderRadius: 10, background: color.raised, border: `1px solid ${color.border}`, cursor: "pointer" }}
              >
                <div style={{ width: 28, height: 28, borderRadius: 7, background: "linear-gradient(135deg,#3a3a46,#26262e)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 700, color: "#cdb8f5" }}>
                  {user.username[0].toUpperCase()}
                </div>
                <div style={{ lineHeight: 1.05, textAlign: "left" }}>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>{user.username}</div>
                  <div style={{ fontSize: 11, color: color.textMute, fontFamily: font.mono }}>{Math.round(displayRating(user))}</div>
                </div>
              </button>
              {menuOpen && (
                <div style={{ position: "absolute", right: 0, top: 44, background: color.surface, border: `1px solid ${color.borderStrong}`, borderRadius: 11, padding: 6, minWidth: 150, boxShadow: "0 12px 40px rgba(0,0,0,.5)", zIndex: 40 }}>
                  <Link to={`/user/${user.username}`} onClick={() => setMenuOpen(false)} className="ocnav" style={{ display: "block", padding: "9px 11px", borderRadius: 8, fontSize: 13.5, color: color.textDim }}>Profile</Link>
                  <Link to="/settings" onClick={() => setMenuOpen(false)} className="ocnav" style={{ display: "block", padding: "9px 11px", borderRadius: 8, fontSize: 13.5, color: color.textDim }}>Settings</Link>
                  <button onClick={() => { setMenuOpen(false); logout(); }} className="ocnav" style={{ display: "block", width: "100%", textAlign: "left", padding: "9px 11px", borderRadius: 8, fontSize: 13.5, color: color.textDim }}>Sign out</button>
                </div>
              )}
            </div>
          ) : (
            <button onClick={() => setShowAuth(true)} style={{ padding: "9px 16px", borderRadius: 10, background: gradient.accent, color: color.accentInk, fontWeight: 700, fontSize: 13.5 }}>Sign in</button>
          )}
        </div>
      </header>

      {isMobile && navOpen && (
        <div style={{ position: "sticky", top: 58, zIndex: 29, background: color.surfaceAlt, borderBottom: `1px solid ${color.border}`, padding: 8, display: "flex", flexDirection: "column", gap: 2, boxShadow: "0 12px 30px rgba(0,0,0,.4)" }}>
          {primaryNav.map((item) => {
            const active = item.path === "/" ? loc.pathname === "/" : loc.pathname.startsWith(item.path);
            return (
              <NavLink key={item.path} to={item.path} onClick={() => setNavOpen(false)} style={{ padding: "11px 13px", borderRadius: 9, fontSize: 15, fontWeight: 600, color: active ? color.text : color.textDim, background: active ? color.accentSoft : "transparent" }}>
                {item.label}
              </NavLink>
            );
          })}
        </div>
      )}

      <Suspense fallback={<div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", color: color.textMute, padding: 48 }}>Loading…</div>}>
        <Outlet />
      </Suspense>
      <footer style={{ marginTop: "auto", borderTop: `1px solid ${color.border}`, padding: "16px 18px", display: "flex", flexWrap: "wrap", gap: 14, alignItems: "center", justifyContent: "center", fontSize: 12.5, color: color.textMute }}>
        <span>© 2026 OpenChess</span>
        <Link to="/terms" style={{ color: color.textDim }}>Terms</Link>
        <Link to="/privacy" style={{ color: color.textDim }}>Privacy</Link>
      </footer>
      {showAuth && <AuthModal onClose={() => setShowAuth(false)} />}
    </div>
  );
}
