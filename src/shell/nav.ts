// Canonical route + nav config. Primary nav mirrors the prototype header
// (Play / Puzzles / Learn / Theory / Watch / Community / Tools).

export interface RouteDef {
  path: string;
  label: string;
  /** show in the top nav bar */
  primary?: boolean;
}

export const routes: RouteDef[] = [
  { path: "/", label: "Play", primary: true },
  { path: "/puzzles", label: "Puzzles", primary: true },
  { path: "/learn", label: "Learn", primary: true },
  { path: "/theory", label: "Theory", primary: true },
  { path: "/watch", label: "Watch", primary: true },
  { path: "/community", label: "Community", primary: true },
  { path: "/analysis", label: "Tools", primary: true },
  // secondary routes (reached from tiles / sub-nav)
  { path: "/game", label: "Game" },
  { path: "/variants", label: "Variants" },
  { path: "/correspondence", label: "Correspondence" },
  { path: "/studies", label: "Studies" },
  { path: "/broadcasts", label: "Broadcasts" },
  { path: "/tournaments", label: "Tournaments" },
  { path: "/settings", label: "Settings" },
];

export const primaryNav = routes.filter((r) => r.primary);
