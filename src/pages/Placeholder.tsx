// Temporary page for routes not yet ported. Replaced phase by phase.
import { color } from "../theme/tokens";

export default function Placeholder({ name }: { name: string }) {
  return (
    <main style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <div style={{ textAlign: "center", maxWidth: 420 }}>
        <div style={{ fontSize: 40, marginBottom: 12 }}>♞</div>
        <h1 style={{ margin: "0 0 8px", fontSize: 24, fontWeight: 800, letterSpacing: "-.02em" }}>{name}</h1>
        <p style={{ margin: 0, fontSize: 14, color: color.textMute, lineHeight: 1.5 }}>
          This page is part of OpenChess and will be ported in an upcoming phase.
        </p>
      </div>
    </main>
  );
}
