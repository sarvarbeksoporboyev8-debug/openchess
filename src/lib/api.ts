// Typed client for the OpenChess Worker API.
// Dev: calls go to /api (Vite proxies to the local Worker). Prod: set
// VITE_API_BASE to the deployed Worker origin.
const BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? "";

export interface Ratings { [cat: string]: { rating: number; rd: number; games: number } }
export interface User {
  id: number;
  username: string;
  country: string | null;
  title: string | null;
  avatar_key: string | null;
  created_at: number;
  ratings: Ratings;
  email?: string; // only present on /api/me (the authenticated self), never public profiles
}

// session token (Bearer) — survives across origins where cookies can't
const TOKEN_KEY = "oc:token";
export const getToken = () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } };
export const setToken = (t: string | null) => { try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch {} };

async function req<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { ...(opts.headers as Record<string, string> | undefined) };
  if (opts.body) headers["Content-Type"] = "application/json";
  const tok = getToken();
  if (tok) headers["Authorization"] = `Bearer ${tok}`;
  const res = await fetch(BASE + path, { credentials: "include", ...opts, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // an expired/invalid SESSION: drop the stale token so the UI falls back to
    // signed-out. Exclude /api/auth/* — a wrong-password 401 there is about the
    // submitted credentials, not the current session, and must not log the user out.
    if (res.status === 401 && getToken() && !path.startsWith("/api/auth/")) { setToken(null); window.dispatchEvent(new Event("oc:unauthorized")); }
    throw new Error((data as any).error || `HTTP ${res.status}`);
  }
  return data as T;
}

export const api = {
  me: () => req<{ user: User | null }>("/api/me"),
  register: async (username: string, email: string, password: string) => {
    const r = await req<{ user: User; token: string }>("/api/auth/register", { method: "POST", body: JSON.stringify({ username, email, password }) });
    setToken(r.token);
    return r;
  },
  login: async (usernameOrEmail: string, password: string) => {
    const r = await req<{ user: User; token: string }>("/api/auth/login", { method: "POST", body: JSON.stringify({ usernameOrEmail, password }) });
    setToken(r.token);
    return r;
  },
  logout: async () => { const r = await req<{ ok: true }>("/api/auth/logout", { method: "POST" }); setToken(null); return r; },
  // social sign-in (Google + Apple via ID token; no client secret)
  socialConfig: () => req<{ google: string | null; apple: string | null }>("/api/auth/social/config"),
  social: async (provider: "google" | "apple", idToken: string, name?: string) => {
    const r = await req<{ user: User; token: string }>("/api/auth/social", { method: "POST", body: JSON.stringify({ provider, idToken, name }) });
    setToken(r.token);
    return r;
  },
  profile: (username: string) => req<User & { recentGames: any[]; followers: number; following: number; isFollowing: boolean }>(`/api/users/${encodeURIComponent(username)}`),
  leaderboard: (category = "blitz", limit = 50) => req<{ category: string; players: any[] }>(`/api/leaderboard?category=${category}&limit=${limit}`),
  stats: () => req<{ members: number; gamesInPlay: number }>("/api/stats"),
  players: (q?: string) => req<{ players: { username: string; country: string | null; rating: number | null }[] }>(`/api/players${q ? `?q=${encodeURIComponent(q)}` : ""}`),
  nextPuzzle: (rating = 1200) => req<{ puzzle: { id: string; fen: string; moves: string; rating: number; themes: string[] } }>(`/api/puzzles/next?rating=${rating}`),
  puzzleBatch: (rating = 1200, n = 30) => req<{ puzzles: { id: string; fen: string; moves: string; rating: number; themes: string[] }[] }>(`/api/puzzles/batch?rating=${rating}&n=${n}`),
  attemptPuzzle: (id: string, solved: boolean, ms?: number) =>
    req<{ ok: true }>(`/api/puzzles/${encodeURIComponent(id)}/attempt`, { method: "POST", body: JSON.stringify({ solved, ms }) }),
  puzzleStats: () => req<{ solved: number; attempts: number; byTheme: { theme: string; solved: number; total: number }[] }>("/api/puzzles/stats"),
  saveGame: (game: Record<string, unknown>) => req<{ id: number; ratingDelta: any }>("/api/games", { method: "POST", body: JSON.stringify(game) }),
  watchLive: () => req<{ games: { id: string; white: string; black: string; tc: string; started_at: number }[] }>("/api/watch/live"),
  // community: forum + follows
  forumThreads: (category?: string) => req<{ threads: any[] }>(`/api/forum/threads${category ? `?category=${encodeURIComponent(category)}` : ""}`),
  forumCategories: () => req<{ categories: { category: string; n: number }[] }>("/api/forum/categories"),
  createThread: (category: string, title: string, body: string) => req<{ id: number }>("/api/forum/threads", { method: "POST", body: JSON.stringify({ category, title, body }) }),
  forumThread: (id: number | string) => req<{ thread: any; posts: any[] }>(`/api/forum/threads/${id}`),
  replyThread: (id: number | string, body: string) => req<{ ok: true }>(`/api/forum/threads/${id}/posts`, { method: "POST", body: JSON.stringify({ body }) }),
  follow: (username: string) => req<{ following: boolean }>(`/api/follow/${encodeURIComponent(username)}`, { method: "POST" }),
  unfollow: (username: string) => req<{ following: boolean }>(`/api/follow/${encodeURIComponent(username)}`, { method: "DELETE" }),
  // teams (clubs)
  teams: () => req<{ teams: { id: number; name: string; description: string; leader_id: number | null; leader_name: string | null; members: number }[] }>("/api/teams"),
  team: (id: number | string) => req<{ team: any; members: { username: string; role: string; joined_at: number; rating: number | null }[]; isMember: boolean }>(`/api/teams/${id}`),
  createTeam: (name: string, description: string) => req<{ id: number }>("/api/teams", { method: "POST", body: JSON.stringify({ name, description }) }),
  joinTeam: (id: number | string) => req<{ joined: boolean }>(`/api/teams/${id}/join`, { method: "POST" }),
  leaveTeam: (id: number | string) => req<{ joined: boolean }>(`/api/teams/${id}/leave`, { method: "POST" }),
  // direct messages (inbox)
  conversations: () => req<{ conversations: { other_id: number; username: string; country: string | null; last_at: number; last_body: string; unread: number }[] }>("/api/messages"),
  messages: (username: string) => req<{ partner: { username: string; country: string | null }; messages: { id: number; sender_id: number; body: string; created_at: number }[]; me: number }>(`/api/messages/${encodeURIComponent(username)}`),
  sendMessage: (username: string, body: string) => req<{ id: number }>(`/api/messages/${encodeURIComponent(username)}`, { method: "POST", body: JSON.stringify({ body }) }),
  // studies
  studies: (opts: { category?: string; mine?: boolean } = {}) => {
    const q = new URLSearchParams();
    if (opts.category) q.set("category", opts.category);
    if (opts.mine) q.set("mine", "1");
    const qs = q.toString();
    return req<{ studies: any[] }>(`/api/studies${qs ? "?" + qs : ""}`);
  },
  createStudy: (title: string, category: string, visibility: string, chapters: { name: string; startFen: string; pgn: string }[]) =>
    req<{ id: number }>("/api/studies", { method: "POST", body: JSON.stringify({ title, category, visibility, chapters }) }),
  study: (id: number | string) => req<{ study: any; chapters: any[]; liked: boolean }>(`/api/studies/${id}`),
  likeStudy: (id: number | string) => req<{ liked: boolean; likes: number }>(`/api/studies/${id}/like`, { method: "POST" }),
  deleteStudy: (id: number | string) => req<{ ok: true }>(`/api/studies/${id}`, { method: "DELETE" }),
  studyComments: (id: number | string) => req<{ comments: { id: number; author_name: string; body: string; created_at: number }[] }>(`/api/studies/${id}/comments`),
  addStudyComment: (id: number | string, body: string) => req<{ id: number; author_name: string; body: string; created_at: number }>(`/api/studies/${id}/comments`, { method: "POST", body: JSON.stringify({ body }) }),
  // tournaments
  tournaments: () => req<{ tournaments: any[] }>("/api/tournaments"),
  tournamentDetail: (id: number | string) => req<{ tournament: any; standings: any[] }>(`/api/tournaments/${id}`),
  createTournament: (t: { name: string; tc?: string; variant?: string; rated?: boolean; startsInMin?: number; durationMin?: number }) => req<{ id: number }>("/api/tournaments", { method: "POST", body: JSON.stringify(t) }),
  tournament: (id: number | string) => req<{ tournament: any; standings: any[] }>(`/api/tournaments/${id}`),
  joinTournament: (id: number | string) => req<{ joined: boolean }>(`/api/tournaments/${id}/join`, { method: "POST" }),
  pairTournament: (id: number | string) => req<{ matched: boolean; gameId?: string; color?: string; seekId?: string }>(`/api/tournaments/${id}/pair`, { method: "POST" }),
  pollTournamentPair: (id: number | string, seekId: string) => req<{ matched: boolean; gameId?: string; color?: string }>(`/api/tournaments/${id}/pair/${seekId}`),
  cancelTournamentPair: (id: number | string, seekId: string) => req<{ ok: true }>(`/api/tournaments/${id}/pair/${seekId}`, { method: "DELETE" }),
  // correspondence
  corrGames: () => req<{ games: any[] }>("/api/correspondence"),
  corrOpen: () => req<{ games: any[] }>("/api/correspondence/open"),
  corrNew: (t: { daysPerMove?: number; rated?: boolean; color?: string }) => req<{ id: number }>("/api/correspondence/new", { method: "POST", body: JSON.stringify(t) }),
  corrAccept: (id: number | string) => req<{ id: number }>(`/api/correspondence/${id}/accept`, { method: "POST" }),
  corrGame: (id: number | string) => req<{ game: any; moves: any[] }>(`/api/correspondence/${id}`),
  corrMove: (id: number | string, from: number, to: number, promo?: string) => req<{ ok: boolean; status: string; result: string | null; san: string }>(`/api/correspondence/${id}/move`, { method: "POST", body: JSON.stringify({ from, to, promo }) }),
  corrResign: (id: number | string) => req<{ ok: boolean; result: string }>(`/api/correspondence/${id}/resign`, { method: "POST" }),
  corrCancel: (id: number | string) => req<{ ok: boolean }>(`/api/correspondence/${id}/cancel`, { method: "POST" }),
  // broadcasts
  broadcasts: () => req<{ broadcasts: any[] }>("/api/broadcasts"),
  createBroadcast: (name: string, description: string) => req<{ id: number }>("/api/broadcasts", { method: "POST", body: JSON.stringify({ name, description }) }),
  broadcast: (id: number | string) => req<{ broadcast: any; games: any[] }>(`/api/broadcasts/${id}`),
  pushBroadcastGame: (id: number | string, g: { round: number; boardNo: number; white: string; black: string; result: string; pgn: string }) => req<{ ok: true }>(`/api/broadcasts/${id}/games`, { method: "POST", body: JSON.stringify(g) }),
  // self-hosted observability
  clientLog: (message: string, stack: string, path: string) => req<{ ok: true }>("/api/clientlog", { method: "POST", body: JSON.stringify({ message, stack, path }) }).catch(() => ({ ok: true as const })),
  adminErrors: (kind?: string) => req<{ errors: any[] }>(`/api/admin/errors${kind ? `?kind=${kind}` : ""}`),
  // import an external game (chess.com / lichess) for analysis
  importGame: (url: string) => req<{ pgn: string; white: string; black: string; result: string; date?: string; site: string; url: string; ply?: number }>(`/api/import/game?url=${encodeURIComponent(url)}`),
};

/** best displayable rating: prefer blitz, else any with games, else 1500 */
export function displayRating(u: User): number {
  const r = u.ratings;
  if (r.blitz?.games) return r.blitz.rating;
  const played = Object.values(r).find((x) => x.games > 0);
  return played ? played.rating : r.blitz?.rating ?? 1500;
}
