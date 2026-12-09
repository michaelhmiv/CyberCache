/**
 * CrazyGames identity (src/server/auth/crazygames.ts + POST
 * /api/auth/crazygames, CrazyGames slice 6, PLAN section 4.7).
 *
 * Modelled on chefAuthGoogle.test.ts: a locally generated RSA key stands
 * in for the CrazyGames user-portal JWKS. Pins the token checks (RS256
 * signature, expiry, the gameId binding, a required userId) and the
 * account-resolution cases from PLAN 4.7: auto-register, returning user,
 * guest upgrade in place, linked-account-wins over a guest session,
 * shared-device switch, and the audit A-12 conflict standing for a
 * non-guest caller.
 */
import express from 'express';
import { generateKeyPairSync, createSign, type KeyObject } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  resetCrazyGamesKeyCache,
  verifyCrazyGamesToken,
  CrazyGamesTokenError,
} from '../server/auth/crazygames';
import { mountAuthRoutes } from '../server/auth/routes';
import { InMemoryAuthStore } from '../server/auth/store';

const GAME_ID = 'test-game-123';
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...(publicKey.export({ format: 'jwk' }) as Record<string, unknown>), kid: 'cg-key-1', alg: 'RS256', use: 'sig' };
const fetcher = async () => ({ keys: [jwk] });

function cgToken(claims: Record<string, unknown>, key: KeyObject = privateKey): string {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'cg-key-1' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({
    userId: 'cg-user-1',
    gameId: GAME_ID,
    username: 'LootGoblin_7',
    profilePictureUrl: 'https://images.crazygames.com/avatar.png',
    iat: Math.floor(Date.now() / 1000) - 10,
    exp: Math.floor(Date.now() / 1000) + 600,
    ...claims,
  })).toString('base64url');
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${payload}`);
  return `${header}.${payload}.${signer.sign(key).toString('base64url')}`;
}

describe('verifyCrazyGamesToken', () => {
  it('accepts a properly signed token and extracts the identity', async () => {
    resetCrazyGamesKeyCache();
    const identity = await verifyCrazyGamesToken(cgToken({}), GAME_ID, fetcher);
    expect(identity).toEqual({
      subject: 'cg-user-1',
      username: 'LootGoblin_7',
      avatarUrl: 'https://images.crazygames.com/avatar.png',
    });
  });

  it('rejects a token minted for a different game', async () => {
    resetCrazyGamesKeyCache();
    await expect(verifyCrazyGamesToken(cgToken({ gameId: 'someone-elses-game' }), GAME_ID, fetcher))
      .rejects.toBeInstanceOf(CrazyGamesTokenError);
    await expect(verifyCrazyGamesToken(cgToken({}), 'a-different-configured-game', fetcher))
      .rejects.toBeInstanceOf(CrazyGamesTokenError);
  });

  it('rejects expiry, bad signatures, and a missing userId', async () => {
    resetCrazyGamesKeyCache();
    await expect(verifyCrazyGamesToken(cgToken({ exp: Math.floor(Date.now() / 1000) - 5 }), GAME_ID, fetcher))
      .rejects.toBeInstanceOf(CrazyGamesTokenError);
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
    await expect(verifyCrazyGamesToken(cgToken({}, other.privateKey), GAME_ID, fetcher))
      .rejects.toBeInstanceOf(CrazyGamesTokenError);
    await expect(verifyCrazyGamesToken(cgToken({ userId: undefined }), GAME_ID, fetcher))
      .rejects.toBeInstanceOf(CrazyGamesTokenError);
  });
});

describe('POST /api/auth/crazygames', () => {
  let base = '';
  let server: ReturnType<typeof express.application.listen>;
  const store = new InMemoryAuthStore();
  const JWT_SECRET = 'test-secret-at-least-32-chars-long!!';

  beforeAll(async () => {
    resetCrazyGamesKeyCache();
    const app = express();
    app.use(express.json());
    mountAuthRoutes(app, store, {
      jwtSecret: JWT_SECRET,
      crazyGamesGameId: GAME_ID,
      crazyGamesJwksFetcher: fetcher,
      rateLimitPerMinute: 0,
    });
    await new Promise<void>((resolve) => { server = app.listen(0, () => resolve()); });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  async function post(path: string, body: unknown, token?: string) {
    const res = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
    return { status: res.status, json: res.status === 204 ? null : await res.json() };
  }

  it('auto-registers a new CrazyGames user with no email and stores the display snapshot', async () => {
    const res = await post('/api/auth/crazygames', { token: cgToken({ userId: 'cg-new' }) });
    expect(res.status).toBe(200);
    expect(res.json.account.email).toBeNull();
    expect(res.json.account.isGuest).toBe(false);
    await expect(store.getIdentityDisplay('crazygames', 'cg-new'))
      .resolves.toEqual({ displayName: 'LootGoblin_7', avatarUrl: 'https://images.crazygames.com/avatar.png' });
  });

  it('returns the same account for a returning user and refreshes the snapshot', async () => {
    const first = await post('/api/auth/crazygames', { token: cgToken({ userId: 'cg-return' }) });
    const second = await post('/api/auth/crazygames', {
      token: cgToken({ userId: 'cg-return', username: 'Renamed_9', profilePictureUrl: 'https://images.crazygames.com/new.png' }),
    });
    expect(second.json.account.id).toBe(first.json.account.id);
    await expect(store.getIdentityDisplay('crazygames', 'cg-return'))
      .resolves.toEqual({ displayName: 'Renamed_9', avatarUrl: 'https://images.crazygames.com/new.png' });
  });

  it('upgrades a guest session in place, preserving the account id', async () => {
    const guest = await post('/api/auth/guest', {});
    expect(guest.status).toBe(201);
    const upgraded = await post('/api/auth/crazygames', { token: cgToken({ userId: 'cg-upgrade' }) }, guest.json.accessToken);
    expect(upgraded.status).toBe(200);
    expect(upgraded.json.account.id).toBe(guest.json.account.id);
    expect(upgraded.json.account.isGuest).toBe(false);
  });

  it('linked account wins over a guest session (guest abandoned, PLAN 4.7)', async () => {
    const owner = await post('/api/auth/crazygames', { token: cgToken({ userId: 'cg-owner' }) });
    const guest = await post('/api/auth/guest', {});
    const switched = await post('/api/auth/crazygames', { token: cgToken({ userId: 'cg-owner' }) }, guest.json.accessToken);
    expect(switched.status).toBe(200);
    expect(switched.json.account.id).toBe(owner.json.account.id);
    expect(switched.json.account.id).not.toBe(guest.json.account.id);
  });

  it('shared device: the client discards the prior session and the bare login lands on the token account', async () => {
    // PLAN 4.7 assigns the discard to the client: at boot the flavour
    // compares the SDK user with the session it stored and drops a
    // mismatched stored session BEFORE calling this endpoint, so the
    // switch arrives as a bare login for the current device's user.
    const userA = await post('/api/auth/crazygames', { token: cgToken({ userId: 'cg-a' }) });
    const userB = await post('/api/auth/crazygames', { token: cgToken({ userId: 'cg-b' }) });
    expect(userB.json.account.id).not.toBe(userA.json.account.id);
    const again = await post('/api/auth/crazygames', { token: cgToken({ userId: 'cg-b' }) });
    expect(again.json.account.id).toBe(userB.json.account.id);
  });

  it('a mismatched non-guest bearer is a conflict, never a silent switch (A-12)', async () => {
    const userA = await post('/api/auth/crazygames', { token: cgToken({ userId: 'cg-a2' }) });
    await post('/api/auth/crazygames', { token: cgToken({ userId: 'cg-b2' }) });
    const res = await post('/api/auth/crazygames', { token: cgToken({ userId: 'cg-b2' }) }, userA.json.accessToken);
    expect(res.status).toBe(409);
    expect(res.json.error).toBe('identity_link_conflict');
  });

  it('keeps the A-12 conflict for a non-guest caller whose identity lives elsewhere', async () => {
    const email = await post('/api/auth/register', { email: 'holder@example.com', password: 'correct horse battery' });
    expect(email.status).toBe(201);
    const res = await post('/api/auth/crazygames', { token: cgToken({ userId: 'cg-owner' }) }, email.json.accessToken);
    expect(res.status).toBe(409);
    expect(res.json.error).toBe('identity_link_conflict');
  });

  it('rejects a wrong-game token with a stable 401 error code', async () => {
    const res = await post('/api/auth/crazygames', { token: cgToken({ gameId: 'not-our-game' }) });
    expect(res.status).toBe(401);
    expect(res.json.error).toBe('invalid_crazygames_token');
  });
});

describe('POST /api/auth/crazygames without a configured game id', () => {
  it('is not mounted (fails closed)', async () => {
    const app = express();
    app.use(express.json());
    mountAuthRoutes(app, new InMemoryAuthStore(), { jwtSecret: 'test-secret-at-least-32-chars-long!!' });
    const srv = app.listen(0);
    await new Promise<void>((resolve) => srv.on('listening', () => resolve()));
    const port = (srv.address() as AddressInfo).port;
    const res = await fetch(`http://127.0.0.1:${port}/api/auth/crazygames`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: 'whatever' }),
    });
    expect(res.status).toBe(404);
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  });
});
