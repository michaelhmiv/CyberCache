/**
 * CrazyGames identity verification (CrazyGames slice 6, PLAN section 4.7).
 *
 * The CrazyGames client calls `sdk.user.getUserToken({ signingKeyType:
 * 'IN_GAME_AUTH' })` and hands the resulting JWT to the Chef. The Chef
 * verifies it properly: RS256 signature against the CrazyGames user-portal
 * JWKS, expiry, and the gameId claim matching THIS game (configured via
 * CHEF_CRAZYGAMES_GAME_ID — the route is not mounted until it is set, so
 * verification fails closed). The verified userId then maps to an account
 * via auth_identities (provider 'crazygames'), exactly like Google/Apple.
 *
 * A CrazyGames token carries no email: the identity it yields is
 * { subject: userId, email: null } plus a display snapshot (username,
 * profilePictureUrl) that the auth store keeps on the identity row and
 * refreshes on every verified login.
 *
 * The fetched CrazyGames docs do not state an `iss` claim value for these
 * tokens, so — unlike the Google verifier — this one does not invent an
 * issuer allowlist: the trust anchors are the JWKS source itself, the
 * RS256 signature, the expiry, and the gameId binding.
 */
import { createPublicKey, createVerify, type KeyObject } from 'node:crypto';

export interface CrazyGamesIdentity {
  subject: string;
  username: string | null;
  avatarUrl: string | null;
}

export type CrazyGamesJwksFetcher = () => Promise<{ keys: Record<string, unknown>[] }>;

const JWKS_URL = 'https://userportal.crazygames.com/.well-known/jwks.json';
const CACHE_MS = 60 * 60 * 1000;

let cachedKeys: { fetchedAt: number; keys: Map<string, KeyObject> } | null = null;

export const defaultCrazyGamesJwksFetcher: CrazyGamesJwksFetcher = async () => {
  const res = await fetch(JWKS_URL);
  if (!res.ok) throw new Error(`CrazyGames JWKS fetch failed: ${res.status}`);
  return (await res.json()) as { keys: Record<string, unknown>[] };
};

async function keyFor(kid: string, fetcher: CrazyGamesJwksFetcher): Promise<KeyObject | null> {
  if (!cachedKeys || Date.now() - cachedKeys.fetchedAt > CACHE_MS) {
    const jwks = await fetcher();
    const keys = new Map<string, KeyObject>();
    for (const jwk of jwks.keys) {
      if (typeof jwk.kid === 'string') {
        try {
          keys.set(jwk.kid, createPublicKey({ key: jwk as never, format: 'jwk' }));
        } catch { /* skip unusable key */ }
      }
    }
    cachedKeys = { fetchedAt: Date.now(), keys };
  }
  return cachedKeys.keys.get(kid) ?? null;
}

/** Test hook: drop the JWKS cache between cases. */
export function resetCrazyGamesKeyCache(): void {
  cachedKeys = null;
}

export class CrazyGamesTokenError extends Error {
  constructor(public readonly reason: string) {
    super(`CrazyGames user token rejected: ${reason}`);
  }
}

function claimString(payload: Record<string, unknown>, key: string): string | null {
  const value = payload[key];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export async function verifyCrazyGamesToken(
  token: string,
  expectedGameId: string,
  fetcher: CrazyGamesJwksFetcher = defaultCrazyGamesJwksFetcher,
  now = new Date(),
): Promise<CrazyGamesIdentity> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new CrazyGamesTokenError('malformed');
  const [headerB64, payloadB64, signatureB64] = parts;
  let header: { alg?: string; kid?: string };
  let payload: Record<string, unknown>;
  try {
    header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    throw new CrazyGamesTokenError('malformed');
  }
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw new CrazyGamesTokenError('bad_header');
  const key = await keyFor(header.kid, fetcher);
  if (!key) throw new CrazyGamesTokenError('unknown_kid');
  const verifier = createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  let signatureOk: boolean;
  try {
    signatureOk = verifier.verify(key, Buffer.from(signatureB64, 'base64url'));
  } catch {
    throw new CrazyGamesTokenError('bad_signature');
  }
  if (!signatureOk) throw new CrazyGamesTokenError('bad_signature');

  const exp = typeof payload.exp === 'number' ? payload.exp : null;
  if (exp === null || exp * 1000 <= now.getTime()) throw new CrazyGamesTokenError('expired');

  // The token must belong to THIS game: a token minted for another
  // CrazyGames title is a valid CrazyGames token but not one of ours.
  if (claimString(payload, 'gameId') !== expectedGameId) throw new CrazyGamesTokenError('wrong_game');

  const subject = claimString(payload, 'userId');
  if (!subject) throw new CrazyGamesTokenError('missing_user');

  return {
    subject,
    username: claimString(payload, 'username'),
    avatarUrl: claimString(payload, 'profilePictureUrl'),
  };
}
