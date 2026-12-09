/**
 * CrazyGames identity, client side (slice 6, PLAN section 4.7):
 *  - the platform adapter's user-module surface (getUser mapping, the
 *    IN_GAME_AUTH token request, the voluntary auth prompt, the auth
 *    listener) against a fake SDK;
 *  - the flavour's login surfaces: the auth-prompt modal and the Hunter
 *    Account door offer Login with CrazyGames and NO Google/Apple
 *    buttons in a CrazyGames build, and the linked Account door shows
 *    the two-layer identity (Chef handle + CrazyGames username/avatar).
 * The server half (token verification, account resolution) is pinned by
 * src/test/chefAuthCrazyGames.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CrazyGamesPlatformAdapter,
  type CrazyGamesSdkLike,
  type CrazyGamesUserLike,
} from '../../wl/src/platform.crazygames';
import type { ComputedStats, GameState } from '../../wl/src/types';
import type { ModalHelpers } from '../../wl/src/ui/modals';

function setBuildDefines(build: boolean | undefined, phase?: string): void {
  const g = globalThis as unknown as Record<string, unknown>;
  if (build === undefined) delete g.__WL_CRAZYGAMES_BUILD__;
  else g.__WL_CRAZYGAMES_BUILD__ = build;
  if (phase === undefined) delete g.__WL_CRAZYGAMES_PHASE__;
  else g.__WL_CRAZYGAMES_PHASE__ = phase;
}

const statsStub = {
  dps: 0,
  bossDps: 0,
  equippedCount: 0,
  maxHp: 100,
  maxShield: 0,
  critChance: 0,
  mitigationPct: 0,
} as unknown as ComputedStats;

const helpersStub = {} as unknown as ModalHelpers;

function fakeSdk(user: CrazyGamesUserLike | null, overrides: Partial<CrazyGamesSdkLike['user']> = {}): CrazyGamesSdkLike {
  return {
    environment: 'crazygames',
    user: {
      isUserAccountAvailable: true,
      getUser: async () => user,
      getUserToken: async () => 'cg-token-abc',
      showAuthPrompt: async () => undefined,
      addAuthListener: () => undefined,
      removeAuthListener: () => undefined,
      ...overrides,
    },
  };
}

describe('CrazyGames adapter user module', () => {
  it('maps the portal user to display info', async () => {
    const adapter = new CrazyGamesPlatformAdapter({
      sdk: fakeSdk({ username: 'LootGoblin_7', profilePictureUrl: 'https://img.example/a.png' }),
      setExternalMuteOverride: () => undefined,
    });
    await expect(adapter.getPortalUser()).resolves.toEqual({
      username: 'LootGoblin_7',
      avatarUrl: 'https://img.example/a.png',
    });
  });

  it('resolves null for a portal guest and when accounts are unavailable', async () => {
    const guest = new CrazyGamesPlatformAdapter({ sdk: fakeSdk(null), setExternalMuteOverride: () => undefined });
    await expect(guest.getPortalUser()).resolves.toBeNull();
    const unavailable = new CrazyGamesPlatformAdapter({
      sdk: fakeSdk({ username: 'X' }, { isUserAccountAvailable: false }),
      setExternalMuteOverride: () => undefined,
    });
    await expect(unavailable.getPortalUser()).resolves.toBeNull();
  });

  it('requests the user token with the IN_GAME_AUTH signing key type', async () => {
    const getUserToken = vi.fn(async (_opts?: { signingKeyType?: string }) => 'signed-token');
    const adapter = new CrazyGamesPlatformAdapter({
      sdk: fakeSdk({ username: 'X' }, { getUserToken }),
      setExternalMuteOverride: () => undefined,
    });
    await expect(adapter.getPortalUserToken()).resolves.toBe('signed-token');
    expect(getUserToken).toHaveBeenCalledWith({ signingKeyType: 'IN_GAME_AUTH' });
  });

  it('promptPortalLogin shows the prompt, then reads the user', async () => {
    const showAuthPrompt = vi.fn(async () => undefined);
    const adapter = new CrazyGamesPlatformAdapter({
      sdk: fakeSdk({ username: 'AfterPrompt' }, { showAuthPrompt }),
      setExternalMuteOverride: () => undefined,
    });
    await expect(adapter.promptPortalLogin()).resolves.toEqual({ username: 'AfterPrompt', avatarUrl: null });
    expect(showAuthPrompt).toHaveBeenCalledTimes(1);
  });

  it('auth listener maps users and unsubscribes', async () => {
    const captured: Array<(user: CrazyGamesUserLike | null) => void> = [];
    const removeAuthListener = vi.fn();
    const adapter = new CrazyGamesPlatformAdapter({
      sdk: fakeSdk(null, {
        addAuthListener: (cb) => {
          captured.push(cb);
        },
        removeAuthListener,
      }),
      setExternalMuteOverride: () => undefined,
    });
    const seen: unknown[] = [];
    const off = adapter.addPortalAuthListener((user) => seen.push(user));
    expect(captured).toHaveLength(1);
    captured[0]({ username: 'Mid', profilePictureUrl: 'https://img.example/m.png' });
    captured[0](null);
    expect(seen).toEqual([{ username: 'Mid', avatarUrl: 'https://img.example/m.png' }, null]);
    off();
    expect(removeAuthListener).toHaveBeenCalledTimes(1);
  });
});

describe('CrazyGames login surfaces (slice 6)', () => {
  beforeEach(() => {
    vi.resetModules();
  });
  afterEach(() => {
    setBuildDefines(undefined, undefined);
    vi.resetModules();
  });

  it('auth prompt in a CrazyGames build offers only Login with CrazyGames', async () => {
    setBuildDefines(true, 'full');
    const { renderModal } = await import('../../wl/src/ui/modals');
    const state = { account: { isGuest: true } } as unknown as GameState;
    const res = renderModal({ type: 'authPrompt', reason: 'Sign in to continue.' }, state, statsStub, helpersStub);
    expect(res).not.toBeNull();
    expect(res!.body).toContain('Login with CrazyGames');
    expect(res!.body).toContain('data-link-provider="crazygames"');
    expect(res!.body).not.toContain('Sign in with Google');
    expect(res!.body).not.toContain('Sign in with Apple');
    expect(res!.foot).toContain('Stay as Guest');
  });

  it('auth prompt in a normal build keeps Google and Apple', async () => {
    setBuildDefines(false);
    const { renderModal } = await import('../../wl/src/ui/modals');
    const state = { account: { isGuest: true } } as unknown as GameState;
    const res = renderModal({ type: 'authPrompt', reason: 'Sign in to continue.' }, state, statsStub, helpersStub);
    expect(res).not.toBeNull();
    expect(res!.body).toContain('Sign in with Google');
    expect(res!.body).toContain('Sign in with Apple');
    expect(res!.body).not.toContain('Login with CrazyGames');
  });

  it('Hunter Account door: CrazyGames build hides external logins; linked door shows the portal identity', async () => {
    setBuildDefines(true, 'full');
    const { MockGameService } = await import('../../wl/src/api/mockService');
    const { renderHunterTab } = await import('../../wl/src/ui/tabs/hunterTab');

    const guest = new MockGameService().getState();
    guest.account.isGuest = true;
    guest.account.started = true;
    const guestHtml = renderHunterTab(guest, statsStub, {} as never, {} as never, {});
    expect(guestHtml).toContain('Login with CrazyGames');
    expect(guestHtml).not.toContain('Sign in with Google');
    expect(guestHtml).not.toContain('Sign in with Apple');

    const linked = new MockGameService().getState();
    linked.account.isGuest = false;
    linked.account.started = true;
    linked.account.authProvider = 'crazygames';
    linked.account.portalDisplayName = 'LootGoblin_7';
    linked.account.portalAvatarUrl = 'https://img.example/a.png';
    const linkedHtml = renderHunterTab(linked, statsStub, {} as never, {} as never, {});
    expect(linkedHtml).toContain('CRAZYGAMES');
    expect(linkedHtml).toContain('CrazyGames: LootGoblin_7');
    expect(linkedHtml).toContain('https://img.example/a.png');
  });
});
