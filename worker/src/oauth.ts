// Social sign-in token verification — Google + Apple OIDC ID tokens.
// Ported from the Lilt project's functions/_shared/oauth.js (same author/infra).
//
// Both providers issue RS256-signed JWTs. We verify the signature against the
// provider's published JWKS (WebCrypto, RSASSA-PKCS1-v1_5 + SHA-256 — runs
// unchanged on Workers), then check iss / aud / exp / iat / sub. No client
// secret is needed: the frontend obtains an ID token via Google Identity
// Services / Apple JS, and the server only verifies it.

export class OAuthError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export interface SocialIdentity {
  provider: "google" | "apple";
  sub: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
}

const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
const GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const APPLE_ISSUER = "https://appleid.apple.com";
const APPLE_JWKS_URL = "https://appleid.apple.com/auth/keys";
const CLOCK_SKEW_MS = 5 * 60 * 1000;
const JWKS_TIMEOUT_MS = 10 * 1000;
const MAX_TOKEN_LEN = 8192;

function b64urlToBytes(s: string): Uint8Array {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
  const bin = atob(b64 + pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
function b64urlToJson(s: string): any {
  return JSON.parse(new TextDecoder().decode(b64urlToBytes(s)));
}

async function fetchJwks(url: string): Promise<any[]> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), JWKS_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new OAuthError("oauth_unavailable", `Identity provider keys unavailable (${res.status})`, 503);
    const data: any = await res.json();
    return Array.isArray(data?.keys) ? data.keys : [];
  } catch (err: any) {
    if (err instanceof OAuthError) throw err;
    const detail = err?.name === "AbortError" ? "timed out" : String(err?.message || err);
    throw new OAuthError("oauth_unavailable", `Identity provider keys unavailable (${detail})`, 503);
  } finally {
    clearTimeout(timeoutId);
  }
}

// Verify an RS256 OIDC ID token end-to-end. Throws OAuthError(401,
// invalid_token) on any verification failure (the caller surfaces one opaque
// 401 so a probe can't learn WHICH check failed); 503 if the JWKS can't be
// fetched. `audiences`/`issuers` are the accepted allow-lists.
async function verifyOidcToken(idToken: string, opts: { jwksUrl: string; issuers: string[]; audiences: string[] }): Promise<any> {
  if (typeof idToken !== "string" || idToken.length === 0 || idToken.length > MAX_TOKEN_LEN)
    throw new OAuthError("invalid_token", "Invalid identity token", 401);
  const parts = idToken.split(".");
  if (parts.length !== 3) throw new OAuthError("invalid_token", "Invalid identity token", 401);
  const [headerB64, payloadB64, sigB64] = parts;

  let header: any, payload: any;
  try { header = b64urlToJson(headerB64); payload = b64urlToJson(payloadB64); }
  catch { throw new OAuthError("invalid_token", "Invalid identity token", 401); }

  // Pin RS256 — never honor the token's self-declared alg (prevents 'none' and
  // the HS256/RSA-public-key alg-confusion bypass).
  if (header?.alg !== "RS256") throw new OAuthError("invalid_token", "Invalid identity token", 401);

  const keys = await fetchJwks(opts.jwksUrl);
  const jwk = keys.find((k) => k && k.kty === "RSA" && k.kid === header.kid && (k.alg === undefined || k.alg === "RS256"));
  if (!jwk) throw new OAuthError("invalid_token", "Invalid identity token", 401);

  let ok = false;
  try {
    const key = await crypto.subtle.importKey(
      "jwk",
      { kty: "RSA", n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlToBytes(sigB64), new TextEncoder().encode(`${headerB64}.${payloadB64}`));
  } catch { throw new OAuthError("invalid_token", "Invalid identity token", 401); }
  if (!ok) throw new OAuthError("invalid_token", "Invalid identity token", 401);

  // --- claim checks (signature already proven) ---
  const nowMs = Date.now();
  if (!opts.issuers.includes(String(payload?.iss ?? ""))) throw new OAuthError("invalid_token", "Invalid identity token", 401);
  const audClaim = payload?.aud;
  const auds = Array.isArray(audClaim) ? audClaim : [audClaim];
  if (!auds.some((a) => opts.audiences.includes(a))) throw new OAuthError("invalid_token", "Invalid identity token", 401);
  if (typeof payload?.exp !== "number" || payload.exp * 1000 + CLOCK_SKEW_MS < nowMs) throw new OAuthError("invalid_token", "Invalid identity token", 401);
  if (typeof payload?.iat === "number" && payload.iat * 1000 - CLOCK_SKEW_MS > nowMs) throw new OAuthError("invalid_token", "Invalid identity token", 401);
  if (typeof payload?.sub !== "string" || payload.sub.length === 0) throw new OAuthError("invalid_token", "Invalid identity token", 401);
  return payload;
}

function audienceList(...vars: (string | undefined)[]): string[] {
  return vars.filter(Boolean).join(",").split(",").map((s) => s.trim()).filter(Boolean);
}
// Google sends email_verified as a boolean; Apple as the STRING "true".
function claimIsTrue(value: any): boolean { return value === true || value === "true"; }

// Verify a provider ID token and return a normalized identity. Reads accepted
// audiences from env (GOOGLE_CLIENT_ID[S] / APPLE_CLIENT_ID[S]).
export async function verifySocialToken(env: any, provider: string, idToken: string): Promise<SocialIdentity> {
  if (provider === "google") {
    const audiences = audienceList(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_IDS);
    if (audiences.length === 0) throw new OAuthError("oauth_not_configured", "Google sign-in is not configured", 500);
    const p = await verifyOidcToken(idToken, { jwksUrl: GOOGLE_JWKS_URL, issuers: GOOGLE_ISSUERS, audiences });
    return {
      provider: "google",
      sub: String(p.sub),
      email: typeof p.email === "string" ? p.email.trim().toLowerCase() : null,
      emailVerified: claimIsTrue(p.email_verified),
      name: typeof p.name === "string" ? p.name : null,
    };
  }
  if (provider === "apple") {
    const audiences = audienceList(env.APPLE_CLIENT_ID, env.APPLE_CLIENT_IDS);
    if (audiences.length === 0) throw new OAuthError("oauth_not_configured", "Apple sign-in is not configured", 500);
    const p = await verifyOidcToken(idToken, { jwksUrl: APPLE_JWKS_URL, issuers: [APPLE_ISSUER], audiences });
    const email = typeof p.email === "string" ? p.email.trim().toLowerCase() : null;
    // Apple never puts a name in the ID token (it's delivered once, out of band);
    // the route accepts a display name from the client body separately.
    return {
      provider: "apple",
      sub: String(p.sub),
      email,
      emailVerified: email != null && (p.email_verified === undefined || claimIsTrue(p.email_verified)),
      name: null,
    };
  }
  throw new OAuthError("invalid_provider", "Unsupported sign-in provider", 422);
}
