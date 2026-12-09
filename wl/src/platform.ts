// Platform-agnostic adapter for CyberCache: Wasteland Loot.
// Decouples persistence and rewarded ads from any single storefront or SDK so the
// creator can plug in CrazyGames SDK (web) or iOS native bridges (AdMob/iCloud)
// via setPlatformAdapter(...) without modifying game logic.

export type PlatformKind = 'web' | 'ios' | 'android' | 'crazygames' | 'pillowfort';

export interface RewardedAdResult {
  rewarded: boolean;
  provider: string;
  adUnitId?: string;
  reason?: string;
}

/**
 * Player-safe toast copy for a not-rewarded attempt (consumes the adapter's
 * RewardedAdResult; adapters own the reason strings, this only tidies the
 * unavailable cases so the player is never left at a dead button):
 *  - adblock-flavoured reasons become an explicit "unavailable (ad blocked)"
 *    line plus the caller's alternative (Cache Key / normal bench work),
 *    which stays fully available;
 *  - generic "unavailable" reasons keep their wording and gain the same
 *    alternative;
 *  - any other adapter reason passes through untouched;
 *  - a missing reason falls back to a plain not-completed line (never the
 *    vague "skipped" copy).
 */
export function rewardedAdFailureToast(result: RewardedAdResult, alternative: string): string {
  const reason = result.reason?.trim() ?? '';
  if (reason && /ad\s*-?\s*block/i.test(reason)) {
    return `Rewarded video ads are unavailable (ad blocked). ${alternative}`;
  }
  if (reason && /unavailable/i.test(reason)) {
    return `${/[.!?]$/.test(reason) ? reason : `${reason}.`} ${alternative}`;
  }
  if (reason) return reason;
  return `Rewarded video ad not completed. ${alternative}`;
}

/** Portal identity as the client may see it (CrazyGames slice 6). Display only — the server verifies the token. */
export interface PortalUserInfo {
  username: string | null;
  avatarUrl: string | null;
}

export interface PlatformAdapter {
  readonly name: string;
  getPlatform(): PlatformKind;
  /**
   * Optional lifecycle hooks (PLAN.md section 4.3). Adapters that do not
   * implement them (web, native) are unaffected. Implementations fire SDK
   * events only on transitions, so per-frame sync calls are harmless.
   */
  onLoadingStart?(): void;
  syncPlayableState?(playing: boolean): void;
  /**
   * Optional portal-identity hooks (CrazyGames slice 6, PLAN section 4.7).
   * Only the CrazyGames adapter implements them; callers feature-test.
   * getPortalUser resolves null for a portal guest. getPortalUserToken
   * returns the IN_GAME_AUTH token for the Chef exchange, or null.
   */
  getPortalUser?(): Promise<PortalUserInfo | null>;
  getPortalUserToken?(): Promise<string | null>;
  promptPortalLogin?(): Promise<PortalUserInfo | null>;
  addPortalAuthListener?(listener: (user: PortalUserInfo | null) => void): () => void;
  showRewardedAd(placement: string): Promise<RewardedAdResult>;
  cloudSave<T>(key: string, data: T): Promise<boolean>;
  cloudLoad<T>(key: string): Promise<T | null>;
}

const memoryStore = new Map<string, string>();
export const SAVE_KEY = 'cybercache_save_v1';
const SHARD_PROG_KEY = 'cybercache_prog_v1';
const SHARD_INV_KEY = 'cybercache_inv_v1';
const SHARD_MKT_KEY = 'cybercache_mkt_v1';
const SHARD_SOC_KEY = 'cybercache_soc_v1';
const MAX_KEY_BYTES = 58_000;

interface ProgressShard {
  milestones?: unknown;
  onboarding?: unknown;
  collections?: unknown;
  claimables?: unknown;
  bossFirstClearedIds?: unknown;
}

function buildSaveShards(data: unknown): Record<string, unknown> {
  if (!data || typeof data !== 'object') {
    return { [SAVE_KEY]: data };
  }
  const src = data as Record<string, unknown>;
  // Only shard full GameState-shaped objects
  if (!('milestones' in src) || !('inventory' in src)) {
    return { [SAVE_KEY]: data };
  }

  const progShard: ProgressShard = {
    milestones: src.milestones,
    onboarding: src.onboarding,
    collections: src.collections,
    claimables: src.claimables,
    bossFirstClearedIds: (src.run as Record<string, unknown> | undefined)?.bossFirstClearedIds,
  };

  // Cap ephemeral/bulky lists so every shard stays well below Pillowfort's 64KB per-key limit
  const invArr = Array.isArray(src.inventory) ? src.inventory : [];
  let invShard: unknown[] = invArr;
  if (JSON.stringify(invShard).length > MAX_KEY_BYTES) {
    // Keep equipped/locked/highest-rarity items first within the 58KB budget
    const capped: unknown[] = [];
    let approxBytes = 2;
    for (let i = 0; i < invArr.length; i++) {
      const s = JSON.stringify(invArr[i]);
      if (approxBytes + s.length + 1 > MAX_KEY_BYTES) break;
      capped.push(invArr[i]);
      approxBytes += s.length + 1;
    }
    invShard = capped;
  }

  const mktObj = src.market && typeof src.market === 'object' ? { ...(src.market as Record<string, unknown>) } : undefined;
  if (mktObj && Array.isArray(mktObj.history) && mktObj.history.length > 30) {
    mktObj.history = mktObj.history.slice(0, 30);
  }

  const socObj = src.social && typeof src.social === 'object' ? { ...(src.social as Record<string, unknown>) } : undefined;
  if (socObj && Array.isArray(socObj.notifications) && socObj.notifications.length > 25) {
    socObj.notifications = socObj.notifications.slice(0, 25);
  }

  const core: Record<string, unknown> = { ...src, __sharded: 1 };
  delete core.inventory;
  delete core.market;
  delete core.social;
  delete core.milestones;
  delete core.onboarding;
  delete core.collections;
  delete core.claimables;
  if (Array.isArray(core.activityLog) && core.activityLog.length > 40) {
    core.activityLog = core.activityLog.slice(0, 40);
  }
  if (Array.isArray(core.recentDrops) && core.recentDrops.length > 20) {
    core.recentDrops = core.recentDrops.slice(0, 20);
  }

  return {
    [SHARD_PROG_KEY]: progShard,
    [SAVE_KEY]: core,
    [SHARD_INV_KEY]: invShard,
    [SHARD_MKT_KEY]: mktObj ?? null,
    [SHARD_SOC_KEY]: socObj ?? null,
  };
}

export class WebLocalPlatformAdapter implements PlatformAdapter {
  public readonly name: string = 'WebLocalPlatformAdapter';

  public getPlatform(): PlatformKind {
    if (typeof window !== 'undefined') {
      if (window.pillowfort?.storage) return 'pillowfort';
      const wk = (window as unknown as { webkit?: { messageHandlers?: Record<string, unknown> } }).webkit;
      if (wk?.messageHandlers && Object.keys(wk.messageHandlers).length > 0) return 'ios';
    }
    return 'web';
  }

  public async showRewardedAd(placement: string): Promise<RewardedAdResult> {
    // Default local/web adapter grants the optional reward immediately without
    // coupling to any third-party ad network. Swap in CrazyGames or iOS AdMob
    // by calling setPlatformAdapter(...) at boot.
    return {
      rewarded: true,
      provider: `local-${this.getPlatform()}`,
      reason: `placement:${placement}`,
    };
  }

  public async cloudSave<T>(key: string, data: T): Promise<boolean> {
    const pf = typeof window !== 'undefined' ? window.pillowfort?.storage : undefined;
    if (pf) {
      const shards = key === SAVE_KEY ? buildSaveShards(data) : { [key]: data };
      for (const [k, v] of Object.entries(shards)) {
        if (v === null || v === undefined) continue;
        try {
          await pf.set(k, v);
        } catch {
          // ignore individual shard quota/bridge errors so progress shard still persists
        }
      }
    }
    try {
      window.localStorage.setItem(key, JSON.stringify(data));
      return true;
    } catch {
      memoryStore.set(key, JSON.stringify(data));
      return true;
    }
  }

  public async cloudLoad<T>(key: string): Promise<T | null> {
    const pf = typeof window !== 'undefined' ? window.pillowfort?.storage : undefined;
    if (pf) {
      try {
        const readKey = <V>(k: string) =>
          Promise.race([
            pf.get<V>(k, undefined),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 900)),
          ]);
        const core = await readKey<Record<string, unknown>>(key);
        if (core && typeof core === 'object') {
          if (key === SAVE_KEY) {
            const [prog, inv, mkt, soc] = await Promise.all([
              readKey<ProgressShard>(SHARD_PROG_KEY),
              readKey<unknown[]>(SHARD_INV_KEY),
              readKey<Record<string, unknown>>(SHARD_MKT_KEY),
              readKey<Record<string, unknown>>(SHARD_SOC_KEY),
            ]);
            const merged: Record<string, unknown> = { ...core };
            if (prog && typeof prog === 'object') {
              if (prog.milestones) merged.milestones = prog.milestones;
              if (prog.onboarding) merged.onboarding = prog.onboarding;
              if (prog.collections) merged.collections = prog.collections;
              if (prog.claimables) merged.claimables = prog.claimables;
              if (Array.isArray(prog.bossFirstClearedIds) && merged.run && typeof merged.run === 'object') {
                (merged.run as Record<string, unknown>).bossFirstClearedIds = prog.bossFirstClearedIds;
              }
            }
            if (Array.isArray(inv)) merged.inventory = inv;
            if (mkt && typeof mkt === 'object') merged.market = mkt;
            if (soc && typeof soc === 'object') merged.social = soc;
            delete merged.__sharded;
            return merged as T;
          }
          return core as T;
        }
      } catch {
        // fall through
      }
    }
    try {
      const raw = window.localStorage.getItem(key);
      if (raw) return JSON.parse(raw) as T;
    } catch {
      // sandboxed iframe
    }
    const mem = memoryStore.get(key);
    return mem ? (JSON.parse(mem) as T) : null;
  }
}

let activeAdapter: PlatformAdapter = new WebLocalPlatformAdapter();

export function getPlatformAdapter(): PlatformAdapter {
  return activeAdapter;
}

export function setPlatformAdapter(adapter: PlatformAdapter): void {
  activeAdapter = adapter;
}

export async function loadSavedJson<T>(): Promise<T | null> {
  return activeAdapter.cloudLoad<T>(SAVE_KEY);
}

export async function saveJson<T>(value: T): Promise<void> {
  await activeAdapter.cloudSave(SAVE_KEY, value);
}

export function registerAutoSave<T>(getter: () => T): () => void {
  const pf = window.pillowfort?.storage;
  if (pf?.onAutoSave) {
    return pf.onAutoSave(() => buildSaveShards(getter()), { intervalMs: 12000 });
  }
  const id = window.setInterval(() => {
    void saveJson(getter());
  }, 12000);
  const onHide = () => {
    void saveJson(getter());
  };
  window.addEventListener('pagehide', onHide);
  return () => {
    window.clearInterval(id);
    window.removeEventListener('pagehide', onHide);
  };
}
