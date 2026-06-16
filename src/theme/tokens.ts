// Design tokens extracted from the OpenChess prototype's inline styles.
// Keep these the single source of truth for the dark palette so ported pages
// reference names instead of re-hardcoding hex values.

export const color = {
  bg: "#131318",          // app background
  surface: "#1c1c23",     // cards / panels
  surfaceAlt: "#191920",  // header
  raised: "#222229",      // tiles / inputs
  raised2: "#26262f",     // hover / steppers
  inset: "#16161b",       // sunken inputs

  border: "rgba(255,255,255,.06)",
  borderSoft: "rgba(255,255,255,.04)",
  borderStrong: "rgba(255,255,255,.09)",

  text: "#ececee",
  textDim: "#9a9aa6",
  textMute: "#8a8a94",
  textFaint: "#6a6a74",

  accent: "#bda1f7",       // primary purple
  accentDeep: "#9a73ef",
  accentInk: "#1a1024",    // text on accent
  accentSoft: "rgba(183,148,246,.14)",

  live: "#e8746e",         // live/red
  green: "#86a25e",        // blitz / online
  gold: "#d8a35e",         // bullet
  blue: "#6fa0c8",         // rapid
  violet: "#b290e0",       // classical
} as const;

// time-control category → accent color
export const tcColor: Record<string, string> = {
  Bullet: color.gold,
  Blitz: color.green,
  Rapid: color.blue,
  Classical: color.violet,
  Custom: color.textMute,
};

export const font = {
  sans: '"Hanken Grotesk",system-ui,-apple-system,sans-serif',
  mono: '"Geist Mono",monospace',
} as const;

export const gradient = {
  accent: "linear-gradient(140deg,#bda1f7,#9a73ef)",
  logo: "linear-gradient(140deg,#bda1f7,#8a63e8)",
} as const;
