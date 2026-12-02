/**
 * Chef API Client
 *
 * Calls the Chef worker (src/server/chef.ts) running on the Railway
 * server. The Chef is the authoritative gameplay engine — it owns
 * probabilities, item generation, resource awards, and boss verification.
 *
 * The client sends claims; the Chef processes them and returns
 * canonical results. The client NEVER generates items or awards
 * resources independently.
 */

import { Capacitor } from '@capacitor/core';
import { trackBossAttempt, trackEndlessRunEnd } from '../analytics/analytics';
import type { GearItem } from '@/types/items';
import type { BossAttemptResult } from '@/types/boss';
import type { RiskSetting } from '@/types/game';

export const CYBERCACHE_PRODUCTION_API_BASE = 'https://chef-production.up.railway.app';

interface ChefBaseResolutionInput {
  viteChefUrl?: string;
  isNativePlatform?: boolean;
  windowOrigin?: string;
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '');
}

export function resolveChefBase({
  viteChefUrl = import.meta.env.VITE_CHEF_URL,
  isNativePlatform = Capacitor.isNativePlatform(),
  windowOrigin = typeof window !== 'undefined' ? window.location.origin : '',
}: ChefBaseResolutionInput = {}): string {
  // Explicit env var takes priority (should be full base URL, e.g. 'https://app.up.railway.app').
  if (viteChefUrl) return normalizeBaseUrl(viteChefUrl);

  // Capacitor serves the native WebView from a local app origin. That origin is
  // correct for static assets but cannot serve Chef routes like /api/settle-offline.
  // Keep all economy-changing calls server-authoritative by sending native builds
  // to the Railway Chef service instead of inventing any client-side fallback.
  if (isNativePlatform) return CYBERCACHE_PRODUCTION_API_BASE;

  // Localhost previews resolve SAME-ORIGIN on every port (audit H-01).
  // The old rule sent any localhost port ≠3000 to the PRODUCTION Chef, so a
  // local preview silently transacted on the live economy. A developer who
  // wants a real Chef behind a local UI sets VITE_CHEF_URL explicitly
  // (staging) — the override above is the only way off the served origin.
  // In hosted web production this is also the same origin — the Express
  // server handles /api/*.
  if (windowOrigin) return normalizeBaseUrl(windowOrigin);

  // Fallback for SSR / test environments.
  return '';
}

const CHEF_BASE = resolveChefBase();

/** Full API path builder. Express mounts Chef at /api/*, not root. */
export const chefUrl = (path: string) => `${CHEF_BASE}/api${path}`;

export interface ChefClaimRequest {
  playerId: string;
  areaId: string;
  ticks: number;
  tickCount: number;
  playerLevel: number;
  /** Max ticks to process. Omit for default (20); use Infinity for offline settlement. */
  maxTicks?: number;
  /**
   * NOTE (trust hardening, Phase 0 Slice 6): this request deliberately
   * carries NO equippedGear / skillBonuses / idle or activity mods.
   * The Chef derives the loadout and skill bonuses from its own
   * records (equipped item_instances + profiles.skill_spends) and
   * ignores body copies — sending them only invited a forged body to
   * fabricate payouts. What remains is intent + the client-carried
   * simulation state (kill cycle, survival, consumable state) the
   * engine simulates forward from.
   */
  /** Current kill cycle state from the client. */
  killCycle?: {
    currentTargetId: string | null;
    currentTargetHp: number;
    currentTargetHpMax: number;
    monstersKilledCount: number;
    totalKills: number;
    lastKilledMonsterId: string | null;
  };
  /** Current survival HP and shield from the client. */
  survival?: {
    currentHp: number;
    shieldHp: number;
    maxHp: number;
    /** Nova arm state round-trip (Phase 2c). */
    shieldNovaArmed?: boolean;
    /** Death-loop trickle arm state round-trip (owner ruling 2026-11-02). */
    trickleArmed?: boolean;
  };
  /** Prior roaming consumable state (carried from previous claim). */
  roamingConsumableState?: unknown;
  /** Mastery levels for interval reductions. */
  masteryLevels?: Record<string, number>;
  jwt?: string;
}

/**
 * Vehicle outcome of a claim/settlement (0021) — mirrors the Chef's
 * ClaimResult.vehicle. The roaming surface renders status from it:
 * active bonus ticks, fuel, condition, and why the bonus was off.
 */
export interface ChefVehicleStatus {
  equipped: boolean;
  vehicleClassId: string | null;
  activeTicks: number;
  ticks: number;
  fuelUnitsStart: number;
  fuelUnitsRemaining: number;
  fuelConsumed: number;
  conditionStart: number;
  conditionCurrent: number;
  conditionMax: number;
  inactiveReason: 'no_vehicle' | 'out_of_fuel' | null;
}

/**
 * Auto-salvage settlement summary (migration 0080): present on a
 * claim/settlement response when the profile's Auto-Salvage Rule
 * recycled at least one of the drops that settlement just stored.
 * The amounts are what actually landed (scrap net of any yield
 * conversion; converted_scrap is the scrap value traded away when
 * the rule's yield is materials).
 */
export interface AutoSalvageSummary {
  action_type: 'cc_auto_salvage';
  source: 'roam' | 'offline';
  enabled: boolean;
  rule: { max_rarity: string; max_quality: number; to_materials: boolean };
  salvaged_count: number;
  counts_by_rarity: Record<string, number>;
  scrap_award: number;
  converted_scrap: number;
  cores_award: number;
  materials: Record<string, number>;
  items: Array<{
    id: string;
    name: string;
    kind: string;
    rarity: string;
    level: number;
    scrap_award: number;
    bonus_material: string | null;
    converted_material: string | null;
  }>;
}

export interface ChefClaimResult {
  actionType: string;
  profile: Record<string, unknown>;
  /** Auto-salvage summary (0080) when this claim's drops were partly recycled by the rule. */
  autoSalvage?: AutoSalvageSummary;
  rewards: {
    ticks: number;
    creditsAwarded: number;
    scrapAwarded: number;
    xpAwarded: number;
    cacheKeysAwarded: number;
    materials: Record<string, number>;
    essences: Record<string, number>;
    killsRecorded: number;
  };
  items: GearItem[];
  feedEvents: Array<{
    at: number;
    tone: string;
    label: string;
    detail: string;
    areaId: string;
    value?: number;
    gear?: GearItem;
    /** Roaming-event fields (overhaul): present on event/event_major beats. */
    eventId?: string;
    family?: string;
    propId?: string;
    hint?: boolean;
    /** Manufacturer id on standing beats (0043) — rendered in its color. */
    manufacturer?: string;
  }>;
  /**
   * Manufacturer Standing drip paid by this claim (0043): the
   * equipped weapon's manufacturer accrued for the claim's recorded
   * kills. Present when a weapon was equipped; points may be 0 at
   * the daily cap.
   */
  standing?: {
    manufacturer: string;
    points: number;
    capRemaining: number;
    balance: number;
    rank: number;
  };
  /** Roaming events fired during the claim (overhaul), for telemetry/debug surfaces. */
  eventsFired?: Array<{ eventId: string; name: string; family: string; tick: number }>;
  /** Escalated named-elite kills during the claim (overhaul). */
  eliteKills?: number;
  /** Server-authoritative kill cycle state for client synchronization. */
  killCycle?: {
    currentTargetId: string | null;
    currentTargetHp: number;
    currentTargetHpMax: number;
    monstersKilledCount: number;
    totalKills: number;
    lastKilledMonsterId: string | null;
  };
  /** Server-authoritative survival HP for client synchronization. */
  survival?: {
    currentHp: number;
    shieldHp: number;
    isDead?: boolean;
    /** Killer attribution when THIS claim killed the hunter (else null). */
    killedBy?: { monsterId: string; monsterName: string; areaId: string } | null;
    /** Epoch ms of the killing tick when killedBy is set (else null). */
    diedAt?: number | null;
    medKitBuffer?: number;
    nanoSwarmTicksRemaining?: number;
    adrenalineActive?: boolean;
    shieldCellResistance?: number;
    /** Nova arm state at claim end (Phase 2c). */
    shieldNovaArmed?: boolean;
    /** Trickle arm state at claim end (death-loop guard). */
    trickleArmed?: boolean;
  };
  /**
   * The standing server death record (migration 0013), present when
   * the claim left the hunter dead. Client DeathLogEntry shape plus
   * the server-anchored free-recovery timestamp.
   */
  death?: {
    monsterId: string;
    monsterName: string;
    areaId: string;
    at: number;
    diedAtMs: number;
    freeReadyAtMs: number;
  };
  /** Vehicle outcome for this claim (0021). */
  vehicle?: ChefVehicleStatus;
  /** Consumables consumed during this claim batch. */
  consumedConsumables?: Record<string, number>;
  /** Updated roaming consumable state for next claim's input. */
  roamingConsumableState?: unknown;
  /** Active buff display data for client UI. */
  activeBuffs?: Array<{
    consumableId: string;
    slot: string;
    remainingMs: number;
    remainingBuffer?: number;
    remainingTicks?: number;
    armed?: boolean;
    remainingBurstSeconds?: number;
    ordnanceNextFireSeconds?: number;
  }>;
}

/**
 * Boss attempt INTENT (trust hardening, Phase 0 Slice 6). The client
 * sends only what it legitimately owns: which boss, the idempotency
 * nonce, the prepared consumable counts it chose (the Chef validates
 * them against owned inventory), and its risk setting. Gear slots,
 * skill bonuses, level, credits, and pity are NOT sent — the Chef
 * derives all of them from its own records, because the old
 * pass-through let a forged body fabricate victories.
 */
export interface ChefVerifyBossRequest {
  playerId: string;
  bossId: string;
  attemptNonce: number;
  /** Prepared consumable counts chosen in boss prep (type -> count). */
  consumables: Record<string, number>;
  /** The player's chosen risk setting for this attempt. */
  risk: RiskSetting;
  /**
   * Action skill fire INTENT (0030): true arms the attempt to spend
   * the player's charged signature inside this resolution. The tree,
   * qualification, and charge all come from server records — the
   * client never names them.
   */
  fireActionSkill?: boolean;
  /**
   * Counter Stance INTENT (PR-10, Option A): the pre-fight counter
   * tactic picked on Boss Prep. The Chef prices it only when the
   * server-derived boss def carries a cadence — the stance's terms
   * never come from the client.
   */
  counterStance?: import('@/content/counterStance').CounterStanceId;
  jwt?: string;
}

export interface ChefVerifyBossResult {
  actionType: 'cc_apply_boss_attempt';
  verified: boolean;
  victory: boolean;
  result: BossAttemptResult;
  creditsDelta: number;
  xpAwarded: number;
  loot: GearItem[];
  items: GearItem[];
  consumedConsumables: Record<string, number>;
  extraLoot: boolean;
  bonusLootRolls: number;
  /** Entry fee charged for this attempt (def base fee × today's rematch escalation). */
  entryFee: number;
  /**
   * Gross victory reward before the entry fee (audit fix A, COPY-01):
   * creditsDelta + entryFee on a victory, 0 otherwise. The victory
   * panel itemizes reward / fee / net from these server fields.
   */
  creditsReward?: number;
  /**
   * Which fee the charge represents, classified server-side from the
   * pre-attempt records ('entry' | 'rematch'), or null when the boss's
   * base fee is 0. Never recompute this at render time.
   */
  feeKind?: 'entry' | 'rematch' | null;
  /** Player level before / after this attempt (COPY-01 level line). */
  levelBefore?: number;
  levelAfter?: number;
  /** Victories against this boss on the current UTC day, after this attempt. */
  bossVictoriesToday?: number;
  /** True when the guaranteed victory roll landed on a dedicated drop. */
  dedicatedDropAwarded: boolean;
  unlockedBossId?: string;
  /** True when the attempt nonce was a replay — nothing was applied twice. */
  idempotentReplay?: boolean;
  /** Action skill state echo (0030): the server's record after this attempt. */
  actionSkill?: ChefActionSkillEcho;
  profile?: Record<string, unknown>;
  pityIncremented: boolean;
  telemetry: {
    serverRolled: true;
    adjustedWinChance: number;
    effectiveDps: number;
    timeToKill: number;
  };
  reason?: string;
}

/**
 * Error thrown by submitClaim for a non-OK Chef response. Carries the
 * HTTP status and the server's `error` string as properties so callers
 * can distinguish specific rejections — above all the tick guard's
 * 409 'tick_count already claimed', which proves an earlier attempt
 * at the same batch actually landed — without parsing the message.
 * The guard's 409 body also carries the server's current tick
 * watermark (`lastClaimedTick`): equal to the sent tickCount it is
 * that proof; AHEAD of the sent tickCount it instead exposes a
 * settle desync (the watermark moved past the client's counter), so
 * it is attached verbatim for the caller to compare.
 */
export interface ChefClaimError extends Error {
  status?: number;
  chefError?: string;
  lastClaimedTick?: number;
}

/**
 * The raw-fetch family's one 401 recovery (audit A-06): run the attempt
 * with the session token; on a 401, rotate the session ONCE through the
 * shared refresh seam and retry ONCE with the fresh token — the same
 * contract apiRequest (lib/api/http) has always honored. Before this,
 * every function below threw the 401 as a permanent failure, so one
 * hour into a session (the access token's TTL) the ticker's claims
 * failed forever, roaming silently stopped paying, and the resume
 * settle was swallowed to null — until some unrelated apiRequest call
 * happened to refresh the shared session as a side effect.
 *
 * An explicit per-call jwt opts OUT of the refresh: that caller owns
 * its credential, and rotating the app session would not change it.
 * If the refresh itself is rejected, the seam has already cleared the
 * session (signed-out state) and the original 401 response returns to
 * the caller's normal error handling.
 */
async function fetchWithSessionRefresh(
  attempt: (jwt: string | undefined) => Promise<Response>,
  explicitJwt?: string,
): Promise<Response> {
  const jwt = explicitJwt || (await getSessionJwt());
  const response = await attempt(jwt);
  if (response.status !== 401 || explicitJwt) return response;
  try {
    const { refreshSession } = await import('@/lib/api/session');
    const refreshed = await refreshSession();
    if (refreshed) return attempt(refreshed.accessToken);
  } catch {
    // Refresh seam unreachable — surface the original 401 below.
  }
  return response;
}

/**
 * Submit a roaming tick claim to the Chef.
 */
export async function submitClaim(request: ChefClaimRequest): Promise<ChefClaimResult> {
  const response = await fetchWithSessionRefresh((jwt) => fetch(chefUrl('/claim'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}),
    },
    body: JSON.stringify({ ...request, jwt }),
  }), request.jwt);

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    const detail = (errorBody as { detail?: string }).detail || response.statusText;
    const error = new Error(`Chef claim failed (${response.status}): ${detail}`) as ChefClaimError;
    error.status = response.status;
    const chefError = (errorBody as { error?: string }).error;
    if (typeof chefError === 'string') error.chefError = chefError;
    const lastClaimedTick = (errorBody as { lastClaimedTick?: unknown }).lastClaimedTick;
    if (typeof lastClaimedTick === 'number' && Number.isFinite(lastClaimedTick)) {
      error.lastClaimedTick = lastClaimedTick;
    }
    throw error;
  }

  return response.json();
}

/**
 * Verify a boss fight result with the Chef.
 */
export async function verifyBossFight(request: ChefVerifyBossRequest): Promise<ChefVerifyBossResult> {
  const response = await fetchWithSessionRefresh((jwt) => fetch(chefUrl('/verify-boss'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}),
    },
    body: JSON.stringify({ ...request, jwt }),
  }), request.jwt);

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    const detail = (errorBody as { detail?: string }).detail || response.statusText;
    throw new Error(`Chef boss verification failed (${response.status}): ${detail}`);
  }

  const result = (await response.json()) as ChefVerifyBossResult;
  // A nonce replay settled nothing new — it is not another attempt.
  if (!result.idempotentReplay) {
    trackBossAttempt(request.bossId, result.victory ? 'victory' : 'defeat');
  }
  return result;
}

/** Idempotency nonce for one resurrection attempt (verifiedOps requestId pattern). */
export function newResurrectNonce(): string {
  const random = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `resurrect:${random}`;
}

export interface ChefResurrectRequest {
  playerId: string;
  /** 'free' = the 5-minute recovery (server-clock validated); 'paid' = skip it for the area-priced fee (server-charged). */
  method: 'free' | 'paid';
  /** Idempotency nonce (min 8 chars); a replay returns the stored result and never double-charges. */
  nonce: string;
  jwt?: string;
}

export interface ChefResurrectResult {
  resurrected: true;
  verified: true;
  method: 'free' | 'paid';
  /** Credits the server actually charged (0 on the free path). */
  creditsCharged: number;
  /** The death record this resurrection cleared (DeathLogEntry shape). */
  death: { monsterId: string; monsterName: string; areaId: string; at: number } | null;
  /** Canonical server death log (newest first) after the resurrection. */
  deathLog: Array<{ monsterId: string; monsterName: string; areaId: string; at: number }>;
  /** Canonical profile snapshot after the resurrection (paid charge applied). */
  profile: Record<string, unknown> | null;
  /** True when the nonce was a replay — nothing was applied twice. */
  idempotentReplay?: boolean;
}

/**
 * Resurrect via the Chef server — the ONLY resurrection path. The
 * server requires its own recorded death, validates the free timer
 * against its own clock, and charges the paid path itself; the
 * client sends intent (method + nonce) and syncs the returned
 * canonical state. Throws with the server's error message on
 * rejection (no death recorded, timer not ready, insufficient
 * credits).
 */
export async function resurrectViaChef(request: ChefResurrectRequest): Promise<ChefResurrectResult> {
  const response = await fetchWithSessionRefresh((jwt) => fetch(chefUrl('/resurrect'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}),
    },
    body: JSON.stringify({ ...request, jwt }),
  }), request.jwt);

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    const body = errorBody as { error?: string; detail?: string };
    const detail = body.detail || body.error || response.statusText;
    throw new Error(`Chef resurrection failed (${response.status}): ${detail}`);
  }

  return response.json();
}

/**
 * Salvage an item via the Chef server.
 * The client does optimistic removal; the Chef verifies and awards resources.
 */
export async function salvageItem(request: { playerId: string; itemId: string; jwt?: string }): Promise<{
  salvaged: boolean;
  scrapValue: number;
  materials: Record<string, number>;
  essences: Record<string, number>;
}> {
  const response = await fetchWithSessionRefresh((jwt) => fetch(chefUrl('/salvage'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}),
    },
    body: JSON.stringify({ ...request, jwt }),
  }), request.jwt);

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    const detail = (errorBody as { detail?: string }).detail || response.statusText;
    throw new Error(`Chef salvage failed (${response.status}): ${detail}`);
  }

  return response.json();
}

// --- Offline Settlement ---

export interface OfflineSettlementRequest {
  playerId: string;
  /** Client-generated idempotency nonce (UUID). */
  settlementNonce: string;
  jwt?: string;
}

export interface OfflineSettlementResult {
  settled: true;
  /**
   * Hold-and-claim (migration 0083): a roaming settlement is HELD,
   * not paid — `held` is true and the amounts across this result
   * (rewards / items / feedEvents) are the ACCUMULATED held totals
   * the claim will pay. The profile snapshot's `offline_hold` key
   * carries the same totals for the Home OFFLINE button.
   */
  held?: boolean;
  /** The accumulated hold block (0083), raw server shape. */
  hold?: Record<string, unknown> | null;
  areaId: string;
  areaName: string;
  /** Human-readable time away (e.g. "2h 34m"). */
  timeAway: string;
  /** Milliseconds of elapsed time used for settlement. */
  elapsedMs: number;
  /** Milliseconds of elapsed time before cap was applied. */
  cappedMs: number;
  /** Whether the offline cap was reached. */
  capReached: boolean;
  /** Offline cap in hours. */
  capHours: number;
  /** Number of ticks settled. */
  ticksSettled: number;
  /** Starting tick (last_claimed_tick before settlement). */
  startTick: number;
  /** Ending tick (last_claimed_tick after settlement). */
  endTick: number;
  /** Server-authoritative profile snapshot after settlement. */
  profile: Record<string, unknown>;
  /** Rewards earned. */
  rewards: {
    creditsAwarded: number;
    scrapAwarded: number;
    xpAwarded: number;
    cacheKeysAwarded: number;
    materials: Record<string, number>;
    essences: Record<string, number>;
    killsRecorded: number;
    ticks: number;
  };
  /** Items generated during settlement. */
  items: GearItem[];
  /** Vehicle outcome for this settlement (0021) — same math as live claims. */
  vehicle?: ChefVehicleStatus;
  /** Feed events for UI display. */
  feedEvents: ChefClaimResult['feedEvents'];
  /** Consumables the roaming engine burned across the settled
   *  window (id → count) — the settle and claim routes both
   *  return it (0012: offline ticks run the same consumable
   *  engine as foreground claims); the Return Sheet prints the
   *  total so the burn is never invisible. */
  consumedConsumables?: Record<string, number>;
  /** Whether this is a cached (idempotent) result. */
  idempotent: boolean;
  /** Manufacturer Standing drip paid by this settlement (0043), when any. */
  standing?: {
    manufacturer: string;
    points: number;
    capRemaining: number;
    balance: number;
    rank: number;
  };
  /** Auto-salvage summary (0080) when this settlement's drops were partly recycled by the rule. */
  autoSalvage?: AutoSalvageSummary;
}

export type OfflineSettlementNoOp = {
  settled: false;
  /** 'idempotent' is a real server answer (settleOffline route: a nonce
   *  the server already processed) — the union used to omit it, which
   *  made the client's idempotent branch look unreachable. */
  reason: 'not_roaming' | 'no_elapsed' | 'error' | 'idempotent';
  detail?: string;
};

/**
 * Offline CRAFT settlement (crafting-as-occupation, 0024): when the
 * recorded action was crafting, settle-offline advances the player's
 * craft jobs through the settler under the same effective offline cap
 * (flag F5) and returns the completions for the recap's crafting
 * section instead of a roaming result.
 */
export interface OfflineCraftSettlementResult {
  settled: true;
  crafting: {
    advancedMs: number;
    xpAwarded: number;
    jobsCompleted: number;
    completions: Array<Record<string, unknown>>;
    capHours: number;
  };
}

/**
 * Offline EXTRACTION settlement (0033): when the recorded action
 * was extraction, settle-offline advances the player's passes under
 * the same effective offline cap and returns the finalized batch
 * for the recap's extraction section.
 */
export interface OfflineExtractionSettlementResult {
  settled: true;
  extraction: {
    advancedMs: number;
    xpAwarded: number;
    passesCompleted: number;
    passes: ChefExtractionPass[];
    materials: Record<string, number>;
    essences: Record<string, number>;
    capHours: number;
  };
}

/**
 * Request server-authoritative offline settlement.
 *
 * The server computes elapsed time using DB timestamps (not client
 * Date.now()), processes all eligible ticks (capped by offline_cap_hours,
 * NOT by the 20-tick foreground limit), and returns a full settlement
 * summary. Idempotent — sending the same nonce twice returns the cached
 * result without double-awarding rewards.
 */
export async function settleOffline(
  request: OfflineSettlementRequest,
): Promise<OfflineSettlementResult | OfflineCraftSettlementResult | OfflineExtractionSettlementResult | OfflineSettlementNoOp> {
  const response = await fetchWithSessionRefresh((jwt) => fetch(chefUrl('/settle-offline'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}),
    },
    body: JSON.stringify({ ...request, jwt }),
  }), request.jwt);

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    const detail = (errorBody as { detail?: string }).detail || response.statusText;
    throw new Error(`Chef offline settlement failed (${response.status}): ${detail}`);
  }

  return response.json() as Promise<OfflineSettlementResult | OfflineCraftSettlementResult | OfflineExtractionSettlementResult | OfflineSettlementNoOp>;
}

/**
 * The offline claim's receipt (0083): settle-shaped, with the paid
 * totals, the KEPT items (post auto-salvage) and the post-claim
 * profile snapshot. `claimed: false` means nothing was held.
 */
export interface OfflineClaimResult {
  claimed: boolean;
  reason?: string;
  areaId?: string;
  areaName?: string;
  timeAway?: string;
  elapsedMs?: number;
  capReached?: boolean;
  capHours?: number;
  ticksSettled?: number;
  startTick?: number;
  endTick?: number;
  windows?: number;
  profile?: Record<string, unknown>;
  rewards?: OfflineSettlementResult['rewards'];
  items?: GearItem[];
  feedEvents?: ChefClaimResult['feedEvents'];
  consumedConsumables?: Record<string, number>;
  autoSalvage?: AutoSalvageSummary;
  standing?: OfflineSettlementResult['standing'];
}

/**
 * The offline claim (0083): POST /api/claim-offline, JWT identity
 * only, no body — the server pays the held settlement exactly once
 * (the hold row is the anchor; a replay returns claimed: false and
 * pays nothing). The Return Sheet's Claim button and the Home
 * OFFLINE button both land here.
 */
export async function claimOffline(): Promise<OfflineClaimResult> {
  return endlessFetch<OfflineClaimResult>(
    '/claim-offline',
    { method: 'POST' },
    'Chef offline claim failed',
  );
}

/**
 * Endless mode (0028) — the Chaos Chamber. The client sends INTENT
 * only: a nonce and, at entry, the prepared belt choice. Depth,
 * rewards, and payouts are server facts in every response; the run
 * object below is the server's own row snapshot.
 */
export interface ChefEndlessRun {
  id: string;
  status: 'active' | 'banked' | 'died' | 'abandoned';
  started_at: string;
  ended_at: string | null;
  start_level: number;
  risk: string;
  prepared_consumables: Record<string, number>;
  depth_reached: number;
  escrow_credits: number;
  escrow_xp: number;
  escrow_scrap: number;
  entry_fee: number;
  milestone_drops: Array<{ depth: number; rarity: string; kind: string; name: string }>;
  paid_credits: number;
  paid_xp: number;
  paid_scrap: number;
  payout_fraction: number | null;
  /** Mutator ids dealt at the last milestone, awaiting a pick (0108). */
  pending_mutator_offer: string[];
  /** Mutator ids signed for this run (0108); wiped at run end. */
  active_mutators: string[];
}

export interface ChefEndlessPayout {
  credits: number;
  xp: number;
  scrap: number;
  fraction: number;
}

export interface ChefStartEndlessResult {
  verified: true;
  run: ChefEndlessRun;
  entryFee: number;
  runsStartedToday: number;
  abandonedSettlement: {
    run_id: string;
    depth_reached: number;
    payout: ChefEndlessPayout;
  } | null;
  profile?: Record<string, unknown>;
  idempotentReplay?: boolean;
}

export interface ChefEndlessEncounterResult {
  verified: true;
  encounter?: {
    depth: number;
    kind: 'pack' | 'boss';
    id: string;
    name: string;
    areaId: string;
    level: number;
    health: number;
    shield: number;
    armor: number;
    dps: number;
    weaknesses: string[];
    resistances: string[];
    mechanicName: string;
  };
  result?: {
    id: string;
    depth: number;
    bossId: string;
    victory: boolean;
    winChance: number;
    phaseFailed?: string;
    bossHpRemaining?: number;
    reasons: string[];
    recommendations: string[];
    /** Action skill fire facts (0030), present when a signature fired. */
    actionSkill?: {
      tree: string;
      name: string;
      fired: boolean;
      surgeRolls?: number;
      surgeLoot?: string[];
      qualityMultiplier?: number;
    };
    /** Milestone mutators in force for this encounter (0108). */
    activeMutators?: { id: string; name: string }[];
  };
  victory: boolean;
  rewards: { xp: number; credits: number; scrap: number };
  milestone?: boolean;
  /** The 1-of-3 contract draft this encounter dealt (0108), when it dealt one. */
  mutatorOffer?: string[];
  capReached?: boolean;
  items: GearItem[];
  escrow: { credits: number; xp: number; scrap: number };
  runStatus: ChefEndlessRun['status'];
  payout: ChefEndlessPayout | null;
  profile?: Record<string, unknown>;
  run: ChefEndlessRun;
  /** Action skill state echo (0030): charge after this encounter. */
  actionSkill?: ChefActionSkillEcho;
  idempotentReplay?: boolean;
  telemetry?: { serverRolled: true; adjustedWinChance: number; effectiveDps: number; timeToKill: number };
}

export interface ChefBankEndlessResult {
  verified: true;
  ended: true;
  runId: string;
  depthReached: number;
  payout: ChefEndlessPayout;
  profile?: Record<string, unknown>;
  run: ChefEndlessRun;
  /** Action skill state echo (0030): banking resets the pool to 0. */
  actionSkill?: ChefActionSkillEcho;
  idempotentReplay?: boolean;
}

export interface ChefEndlessMeResult {
  verified: true;
  intel: import('@/content/endless').EndlessIntel;
  bestDepth: number;
  runsStartedToday: number;
  recentRuns: ChefEndlessRun[];
  activeRun: ChefEndlessRun | null;
  /** The player's action skill state view (0030). */
  actionSkill?: import('@/content/actionSkills').ActionSkillStateView;
}

export interface ChefPickEndlessMutatorResult {
  verified: true;
  runId: string;
  mutatorId: string;
  activeMutators: string[];
  profile?: Record<string, unknown>;
  run: ChefEndlessRun;
  idempotentReplay?: boolean;
}

/** Idempotency nonce for one endless call — unique per tap, stable per send. */
export function newEndlessNonce(kind: 'start' | 'encounter' | 'bank' | 'pick-mutator'): string {
  const random = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `endless-${kind}:${random}`;
}

async function endlessFetch<T>(path: string, init: RequestInit, failureLabel: string): Promise<T> {
  const response = await fetchWithSessionRefresh((jwt) => fetch(chefUrl(path), {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}),
      ...(init.headers ?? {}),
    },
  }));
  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    const detail =
      (errorBody as { detail?: string }).detail ||
      (errorBody as { error?: string }).error ||
      response.statusText;
    throw new Error(`${failureLabel} (${response.status}): ${detail}`);
  }
  return response.json() as Promise<T>;
}

export async function startEndlessRun(request: {
  nonce: string;
  consumables: Record<string, number>;
  risk: RiskSetting;
}): Promise<ChefStartEndlessResult> {
  const result = await endlessFetch<ChefStartEndlessResult>(
    '/endless/start',
    { method: 'POST', body: JSON.stringify(request) },
    'Chef endless start failed',
  );
  // Starting over an active run settles that run as abandoned — an
  // ending, reported with its depth like any other.
  if (result.abandonedSettlement) {
    trackEndlessRunEnd(result.abandonedSettlement.run_id, result.abandonedSettlement.depth_reached, 'abandoned');
  }
  return result;
}

export async function advanceEndlessEncounter(request: {
  nonce: string;
  /** Action skill fire INTENT (0030) — see ChefVerifyBossRequest. */
  fireActionSkill?: boolean;
}): Promise<ChefEndlessEncounterResult> {
  const result = await endlessFetch<ChefEndlessEncounterResult>(
    '/endless/encounter',
    { method: 'POST', body: JSON.stringify(request) },
    'Chef endless encounter failed',
  );
  // Death and the depth cap both end the run inside an encounter.
  if (result.runStatus !== 'active' && !result.idempotentReplay) {
    const outcome = result.capReached
      ? 'cap'
      : result.runStatus === 'died'
        ? 'death'
        : result.runStatus === 'abandoned'
          ? 'abandoned'
          : 'bank';
    trackEndlessRunEnd(result.run.id, result.run.depth_reached, outcome);
  }
  return result;
}

export async function bankEndlessRun(request: { nonce: string }): Promise<ChefBankEndlessResult> {
  const result = await endlessFetch<ChefBankEndlessResult>(
    '/endless/bank',
    { method: 'POST', body: JSON.stringify(request) },
    'Chef endless bank failed',
  );
  if (!result.idempotentReplay) {
    trackEndlessRunEnd(result.runId, result.depthReached, 'bank');
  }
  return result;
}

export async function getEndlessMe(): Promise<ChefEndlessMeResult> {
  return endlessFetch<ChefEndlessMeResult>('/endless/me', { method: 'GET' }, 'Chef endless facts failed');
}

export async function pickEndlessMutator(request: {
  nonce: string;
  /** The offered mutator id to sign — the server validates it against the run's stored offer. */
  mutatorId: string;
}): Promise<ChefPickEndlessMutatorResult> {
  return endlessFetch<ChefPickEndlessMutatorResult>(
    '/endless/pick-mutator',
    { method: 'POST', body: JSON.stringify(request) },
    'Chef endless mutator pick failed',
  );
}

/**
 * Action skills (0030). One signature charged ability per skill
 * tree. The client only ever sends intent (select a tree, arm a
 * fire, fire the workshop) — qualification, charge, and effects are
 * server facts in every response.
 */
export interface ChefActionSkillEcho {
  selection: string | null;
  charge: number;
}

export interface ChefActionSkillStateResult {
  verified: true;
  actionSkill: import('@/content/actionSkills').ActionSkillStateView;
}

export interface ChefSelectActionSkillResult {
  verified: true;
  selection: string | null;
  actionSkill: import('@/content/actionSkills').ActionSkillStateView;
  idempotentReplay?: boolean;
}

export interface ChefFireOverclockWorkshopResult {
  fired: true;
  completions: Array<Record<string, unknown>>;
  jobsCompleted: number;
  /** True when the nonce was a replay — nothing fired twice. */
  idempotentReplay?: boolean;
}

export interface ChefCacheRankStateResult {
  verified: true;
  cacheRank: import('@/content/cacheRank').CacheRankStateView;
}

export interface ChefSpendCacheRankResult {
  verified: true;
  spent: { bonusId: string; rankAfter: number | null; cost: number | null };
  cacheRank: import('@/content/cacheRank').CacheRankStateView | null;
}

/** Idempotency nonce for one Cache Rank spend — unique per tap, stable per send. */
export function newCacheRankNonce(): string {
  const random = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `cache-rank-spend:${random}`;
}

export async function getCacheRankState(): Promise<ChefCacheRankStateResult> {
  return endlessFetch<ChefCacheRankStateResult>(
    '/cache-rank/me',
    { method: 'GET' },
    'Chef cache rank facts failed',
  );
}

export async function spendCacheRankBonus(request: {
  nonce: string;
  bonusId: string;
}): Promise<ChefSpendCacheRankResult> {
  return endlessFetch<ChefSpendCacheRankResult>(
    '/cache-rank/spend',
    { method: 'POST', body: JSON.stringify(request) },
    'Chef cache rank spend failed',
  );
}

/**
 * Login streak (0036; true claim, 0079). The daily check-in is an
 * observe-and-record read: the first authenticated call of a UTC
 * day records the day server-side and stamps the ladder reward on
 * the claim row UNPAID (exactly-once per day); the response
 * carries the state view, the recorded reward with its claimable
 * flag, and the profile snapshot to sync. Payment happens only
 * through claimLoginStreakDay below.
 */
export interface ChefLoginStreakResult {
  verified: true;
  loginStreak: import('@/content/loginStreak').LoginStreakStateView;
  granted: {
    alreadyClaimed: boolean;
    /**
     * True while today's recorded reward is held UNPAID by the
     * server (0079) — the check-in recorded the day, the payout
     * waits for the player's claim. Absent on a pre-0079 server,
     * where every recorded day was already paid; clients treat
     * undefined as the legacy paid flow.
     */
    claimable?: boolean;
    streakLength: number | null;
    cycleDay: number | null;
    tier: number | null;
    creditsAwarded: number;
    /**
     * Stored fact only (0082): claims recorded before the
     * fragment currency was abolished carry their amount; every
     * claim since records 0. Nothing renders it — it rides the
     * wire so the claim-identity key can name the full reward.
     */
    fragmentsAwarded: number;
    cacheKeysAwarded: number;
  };
  profile: Record<string, unknown> | null;
}

export async function getLoginStreakState(): Promise<ChefLoginStreakResult> {
  return endlessFetch<ChefLoginStreakResult>(
    '/login-streak/me',
    { method: 'GET' },
    'Chef login streak failed',
  );
}

/**
 * The streak claim (0079): POST /api/login-streak/claim, JWT
 * identity only, no body — the server pays the held claim row
 * for its own UTC today, exactly once (the row's paid stamp is
 * the anchor; a replay returns alreadyClaimed and pays nothing).
 * The response mirrors the check-in read's shape, with the
 * post-payment profile snapshot to sync.
 */
export async function claimLoginStreakDay(): Promise<ChefLoginStreakResult> {
  return endlessFetch<ChefLoginStreakResult>(
    '/login-streak/claim',
    { method: 'POST' },
    'Chef login streak claim failed',
  );
}

/**
 * Contracts board (0042). The board read issues both sets
 * server-side on first read (seeded: daily global per band, weekly
 * per player) and returns the board view — progress is evaluated
 * from server records, never client claims. Claim/reroll send
 * intent only (a nonce + the instance id); rewards, targets, and
 * the replacement draw are all server truth.
 */
export interface ChefContractsResult {
  verified: true;
  contracts: import('@/content/contracts').ContractBoardView;
  profile: Record<string, unknown> | null;
}

export interface ChefClaimContractResult extends ChefContractsResult {
  claimed: {
    instanceId: string;
    templateId: string | null;
    creditsAwarded: number;
    setBonus: { credits: number; cache_keys: number } | null;
  };
}

export interface ChefRerollContractResult extends ChefContractsResult {
  rerolled: {
    instanceId: string | null;
    replacedInstanceId: string;
    templateId: string | null;
    scrapCharged: number;
    freeReroll: boolean;
  };
}

export function newContractNonce(kind: 'claim' | 'reroll'): string {
  const random = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `contracts-${kind}:${random}`;
}

export async function getContractsState(): Promise<ChefContractsResult> {
  return endlessFetch<ChefContractsResult>(
    '/contracts/me',
    { method: 'GET' },
    'Chef contracts board failed',
  );
}

export async function claimContract(request: {
  nonce: string;
  instanceId: string;
}): Promise<ChefClaimContractResult> {
  return endlessFetch<ChefClaimContractResult>(
    '/contracts/claim',
    { method: 'POST', body: JSON.stringify(request) },
    'Chef contract claim failed',
  );
}

export async function rerollContract(request: {
  nonce: string;
  instanceId: string;
}): Promise<ChefRerollContractResult> {
  return endlessFetch<ChefRerollContractResult>(
    '/contracts/reroll',
    { method: 'POST', body: JSON.stringify(request) },
    'Chef contract reroll failed',
  );
}

/**
 * Dispatch (0032). Timed contracts for spare loadouts (foot) and
 * spare vehicles (courier). The client sends intent only — an offer
 * id, item/vehicle ids, a nonce; every term (payouts, fuel, wear,
 * breakdown) is computed server-side from server records and comes
 * back in the responses below.
 */
export interface ChefDispatchOffer {
  id: string;
  family: 'foot' | 'courier';
  areaId: string;
  durationHours: number;
  areaName: string;
  dangerRating: string;
  // Face payout (first-screen pass, 2026-11-17): the board state's
  // baseline lines for this offer — foot at strength 1.0, courier
  // with the credit premium — computed server-side by
  // dispatchOfferFacePayout (the preview's own formula at its
  // baseline; the preview then scales foot by the staffed loadout
  // and adds the chosen vehicle's cargo bonus). Null only if the
  // server could not resolve the offer's area.
  payout: {
    credits: number;
    scrap: number;
    materialId: string | null;
    materialUnits: number;
  } | null;
  // No area level gate (owner ruling 2026-11-02): dispatch offers no
  // longer carry areaUnlockLevel / areaLocked — destinations are open.
}

export interface ChefDispatchMission {
  id: string;
  contract_family: string;
  offer_id: string;
  destination_area_id: string;
  duration_hours: number;
  status: string;
  loadout_item_ids: string[];
  payout_credits: number;
  payout_scrap: number;
  payout_material_id: string | null;
  payout_material_units: number;
  vehicle_item_id: string | null;
  vehicle_class_id: string | null;
  fuel_charged_units: number;
  fuel_refunded_units: number;
  wear_projected: number | null;
  wear_applied: number | null;
  breakdown_fraction: number | null;
  payout_fraction: number | null;
  departed_at: string;
  ends_at: string;
  settled_at: string | null;
}

export interface ChefDispatchCandidate {
  id: string;
  kind: string;
  name: string;
  itemLevel: number;
  rarity: string | null;
  runtimeState: string;
  equippedSlot: string | null;
  isLocked: boolean;
  vehicleClassId: string | null;
  conditionCurrent: number | null;
  conditionMax: number | null;
}

export interface ChefDispatchState {
  slots: number;
  slotsUsed: number;
  playerLevel: number;
  vehicleFuel: number;
  credits: number;
  /** Board reroll state (0068): the current board index for today,
   *  rerolls used/remaining, and the next reroll's price in credits
   *  (null at the daily cap). Departed offers are already filtered
   *  out of `offers`; their ids ride along for transparency. */
  boardIndex: number;
  boardDay: string;
  rerollsUsed: number;
  rerollsRemaining: number;
  rerollPrice: number | null;
  departedOfferIds: string[];
  offers: ChefDispatchOffer[];
  missions: ChefDispatchMission[];
  candidates: ChefDispatchCandidate[];
}

export interface ChefDispatchStateResult {
  verified: true;
  dispatch: ChefDispatchState;
}

export interface ChefDispatchPreviewResult {
  verified: true;
  eligible: boolean;
  reasons: string[];
  preview: Record<string, unknown>;
}

export interface ChefDispatchStartResult {
  verified: true;
  departed: Record<string, unknown>;
  dispatch: ChefDispatchState | null;
}

export interface ChefDispatchRecallResult {
  verified: true;
  settlement: Record<string, unknown>;
  dispatch: ChefDispatchState | null;
}

export interface ChefDispatchRerollResult {
  verified: true;
  rerolled: Record<string, unknown>;
  dispatch: ChefDispatchState | null;
}

/** Idempotency nonce for one dispatch call — unique per tap, stable per send. */
export function newDispatchNonce(kind: 'start' | 'recall' | 'reroll'): string {
  const random = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `dispatch-${kind}:${random}`;
}

export async function getDispatchState(): Promise<ChefDispatchStateResult> {
  return endlessFetch<ChefDispatchStateResult>(
    '/dispatch/me',
    { method: 'GET' },
    'Chef dispatch facts failed',
  );
}

export async function previewDispatch(request: {
  offerId: string;
  itemIds?: string[];
  vehicleItemId?: string | null;
}): Promise<ChefDispatchPreviewResult> {
  return endlessFetch<ChefDispatchPreviewResult>(
    '/dispatch/preview',
    { method: 'POST', body: JSON.stringify(request) },
    'Chef dispatch preview failed',
  );
}

export async function startDispatch(request: {
  nonce: string;
  offerId: string;
  itemIds?: string[];
  vehicleItemId?: string | null;
}): Promise<ChefDispatchStartResult> {
  return endlessFetch<ChefDispatchStartResult>(
    '/dispatch/start',
    { method: 'POST', body: JSON.stringify(request) },
    'Chef dispatch start failed',
  );
}

export async function recallDispatch(request: {
  nonce: string;
  missionId: string;
}): Promise<ChefDispatchRecallResult> {
  return endlessFetch<ChefDispatchRecallResult>(
    '/dispatch/recall',
    { method: 'POST', body: JSON.stringify(request) },
    'Chef dispatch recall failed',
  );
}

export async function rerollDispatch(request: {
  nonce: string;
}): Promise<ChefDispatchRerollResult> {
  return endlessFetch<ChefDispatchRerollResult>(
    '/dispatch/reroll',
    { method: 'POST', body: JSON.stringify(request) },
    'Chef dispatch reroll failed',
  );
}

/**
 * Extraction (0033). The gathering occupation's one read: it settles
 * first (accrual + finalization of completed passes), then returns
 * the state row, the mastery facts, a content-owner preview priced
 * from the current loadout, and the batch this read just settled.
 * Starting/switching rides the ordinary activity path
 * (activityService.startActiveActivity with kind 'extraction').
 */
export interface ChefExtractionPass {
  index: number;
  areaId: string;
  method: 'surface' | 'deep' | string;
  draws: number;
  gearFactor: number;
  deepDegraded: boolean;
  xpAwarded: number;
  materials: Record<string, number>;
  essences: Record<string, number>;
  signatureUnits: number;
}

export interface ChefExtractionPreview {
  areaId: string;
  areaName: string;
  method: 'surface' | 'deep' | string;
  gearFactor: number;
  survivalPool: number;
  expectedPassDamage: number;
  drawsPerPass: number;
  xpPerPass: number;
  deepDegraded: boolean;
  deepUnlocked: boolean;
  isHot: boolean;
}

export interface ChefExtractionState {
  active: boolean;
  hasState: boolean;
  areaId: string | null;
  method: 'surface' | 'deep' | string;
  passAreaId: string | null;
  passMethod: 'surface' | 'deep' | string;
  accruedMs: number;
  passMs: number;
  pendingPasses: number;
  finalizedPasses: number;
  totalXpAwarded: number;
  mastery: { level: number; xp: number };
  preview: ChefExtractionPreview | null;
  settled: {
    advancedMs: number;
    xpAwarded: number;
    materials: Record<string, number>;
    essences: Record<string, number>;
    passes: ChefExtractionPass[];
  };
}

export interface ChefExtractionStateResult {
  verified: true;
  extraction: ChefExtractionState;
}

export async function getExtractionState(): Promise<ChefExtractionStateResult> {
  return endlessFetch<ChefExtractionStateResult>(
    '/extraction/state',
    { method: 'GET' },
    'Chef extraction state failed',
  );
}

/** Idempotency nonce for one action-skill call — unique per tap, stable per send. */
export function newActionSkillNonce(kind: 'select' | 'workshop' | 'hunter'): string {
  const random = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `action-skill-${kind}:${random}`;
}

export async function getActionSkillState(): Promise<ChefActionSkillStateResult> {
  return endlessFetch<ChefActionSkillStateResult>(
    '/action-skill/me',
    { method: 'GET' },
    'Chef action skill facts failed',
  );
}

export async function selectActionSkill(request: {
  nonce: string;
  /** One of the four trees, or null to clear the selection. */
  tree: string | null;
}): Promise<ChefSelectActionSkillResult> {
  return endlessFetch<ChefSelectActionSkillResult>(
    '/action-skill/select',
    { method: 'POST', body: JSON.stringify(request) },
    'Chef action skill selection failed',
  );
}

export interface ChefSetActiveHunterResult {
  verified: true;
  activeHunterId: string;
  actionSkill: import('@/content/actionSkills').ActionSkillStateView;
  /** The canonical profile snapshot after the switch — feed it to
   *  syncVerifiedResult, then re-read items (the switch re-seats
   *  the loadout server-side from the incoming hunter's saved
   *  assignment). */
  profile: Record<string, unknown>;
  idempotentReplay?: boolean;
}

/**
 * Field a different Cache Hunter (reshape slice (a)'s
 * cc_set_active_hunter, slice (b)'s roster). The server saves the
 * outgoing hunter's equipped set as their loadout assignment,
 * equips the incoming hunter's, and collapses the action-skill
 * selection to the new hunter's tree. Not an economy action — no
 * guest gate server-side.
 */
export async function setActiveHunter(request: {
  nonce: string;
  hunterId: string;
}): Promise<ChefSetActiveHunterResult> {
  return endlessFetch<ChefSetActiveHunterResult>(
    '/action-skill/set-hunter',
    { method: 'POST', body: JSON.stringify(request) },
    'Chef hunter switch failed',
  );
}

export async function fireOverclockWorkshop(request: { nonce: string }): Promise<ChefFireOverclockWorkshopResult> {
  return endlessFetch<ChefFireOverclockWorkshopResult>(
    '/action-skill/fire-workshop',
    { method: 'POST', body: JSON.stringify(request) },
    'Chef Overclock workshop fire failed',
  );
}

/**
 * Check if the Chef is available. Returns false if the server is
 * unreachable, in which case the client falls back to the verified
 * ops API surface (src/lib/api/verifiedOps).
 */
let _chefAvailable: boolean | null = null;

export async function isChefAvailable(): Promise<boolean> {
  if (_chefAvailable !== null) return _chefAvailable;

  try {
    const response = await fetch(chefUrl('/health'), {
      method: 'GET',
      signal: AbortSignal.timeout(2000),
    });
    _chefAvailable = response.ok;
  } catch {
    _chefAvailable = false;
  }

  return _chefAvailable;
}

async function getSessionJwt(): Promise<string | undefined> {
  try {
    // Route B (B4): the session is the Chef's own token now, owned by
    // the api session store. Hydrate from durable storage if the
    // in-memory copy has not been loaded yet this run.
    const { getAccessTokenSync, loadStoredSession } = await import('@/lib/api/session');
    return getAccessTokenSync() ?? (await loadStoredSession())?.accessToken ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * Research (0038). The parallel education track: one enrollment at
 * a time, progress is pure wall-clock on the server, completions
 * are server records. The client sends intent only — a course id
 * and a nonce; terms (fee, duration) come from the catalog +
 * levers server-side and return inside the state view.
 */
export interface ChefResearchStateResult {
  verified: true;
  research: import('@/content/research').ResearchStateView;
}

export interface ChefResearchEnrollResult {
  verified: true;
  enrolled: Record<string, unknown>;
  research: import('@/content/research').ResearchStateView | null;
  profile: Record<string, unknown> | null;
}

export interface ChefResearchCancelResult {
  verified: true;
  cancelled: Record<string, unknown>;
  research: import('@/content/research').ResearchStateView | null;
}

/** Idempotency nonce for one Research enroll tap. */
export function newResearchEnrollNonce(): string {
  const random = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `research-enroll:${random}`;
}

/** Idempotency nonce for one Research cancel tap. */
export function newResearchCancelNonce(): string {
  const random = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `research-cancel:${random}`;
}

export async function getResearchState(): Promise<ChefResearchStateResult> {
  return endlessFetch<ChefResearchStateResult>(
    '/research/me',
    { method: 'GET' },
    'Chef research state failed',
  );
}

export async function enrollResearch(request: {
  nonce: string;
  courseId: string;
}): Promise<ChefResearchEnrollResult> {
  return endlessFetch<ChefResearchEnrollResult>(
    '/research/enroll',
    { method: 'POST', body: JSON.stringify(request) },
    'Chef research enrollment failed',
  );
}

export async function cancelResearch(request: {
  nonce: string;
}): Promise<ChefResearchCancelResult> {
  return endlessFetch<ChefResearchCancelResult>(
    '/research/cancel',
    { method: 'POST', body: JSON.stringify(request) },
    'Chef research cancellation failed',
  );
}

/**
 * Cosmetics (0053). Skin parts are ordinary inventory items (kind
 * 'cosmetic') and whole skins are server-owned items; this surface
 * is READ-ONLY since the 2026-11-17 retirements (device-pass
 * Batch 4) — the equip/unequip/head-variant write routes are gone
 * (no surface wears parts since the hunters became paintings; the
 * Wardrobe wears whole skins device-locally). What remains: the
 * caller's own cosmetics state view and the public hunter looks.
 */
export interface ChefCosmeticsStateResult {
  verified: true;
  cosmetics: import('@/content/skins').CosmeticsStateView;
}

export interface ChefHunterLooksResult {
  verified: true;
  looks: Record<string, import('@/content/skins').HunterLookView>;
}

export async function getCosmeticsState(): Promise<ChefCosmeticsStateResult> {
  return endlessFetch<ChefCosmeticsStateResult>(
    '/cosmetics/me',
    { method: 'GET' },
    'Chef cosmetics state failed',
  );
}

export async function getHunterLooks(ids: string[]): Promise<ChefHunterLooksResult> {
  return endlessFetch<ChefHunterLooksResult>(
    `/cosmetics/looks?ids=${ids.map(encodeURIComponent).join(',')}`,
    { method: 'GET' },
    'Chef hunter looks failed',
  );
}

/**
 * Manufacturer Standing (0043). The Rep Desk: six independent
 * ladders, read as one view; the four ops send intent only (a nonce
 * plus an item id / manufacturer / offer key) — awards, thresholds,
 * tributes, prices, and cadence are the server's records and return
 * inside the refreshed view. The kill drip is NOT here: it accrues
 * inside claim/settlement responses (a `standing` block) from the
 * server-derived weapon.
 */
export interface ChefStandingStateResult {
  verified: true;
  standing: import('@/content/manufacturerStanding').StandingStateView;
}

export interface ChefStandingTurnInResult {
  verified: true;
  turnedIn: {
    itemId: string;
    manufacturer: string | null;
    standingAwarded: number;
    scrapValue: number;
    newBalance: number;
    rank: number;
  };
  standing: import('@/content/manufacturerStanding').StandingStateView | null;
  profile: Record<string, unknown> | null;
  item: Record<string, unknown> | null;
  loadout: unknown;
}

export interface ChefStandingRankUpResult {
  verified: true;
  rankedUp: {
    manufacturer: string;
    newRank: number;
    tributeCredits: number;
    tributeItemId: string | null;
    standingBalance: number;
  };
  standing: import('@/content/manufacturerStanding').StandingStateView | null;
  profile: Record<string, unknown> | null;
  item: Record<string, unknown> | null;
  loadout: unknown;
}

export interface ChefStandingBuyResult {
  verified: true;
  bought: {
    offerKey: string;
    manufacturer: string | null;
    kind: string | null;
    quantity: number;
    consumableType: string | null;
    totalPrice: number;
  };
  standing: import('@/content/manufacturerStanding').StandingStateView | null;
  profile: Record<string, unknown> | null;
}

export interface ChefStandingOrderResult {
  verified: true;
  ordered: {
    manufacturer: string;
    item: Record<string, unknown> | null;
    totalPrice: number;
  };
  standing: import('@/content/manufacturerStanding').StandingStateView | null;
  profile: Record<string, unknown> | null;
  item: Record<string, unknown> | null;
}

function standingNonce(label: string): string {
  const random = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `standing-${label}:${random}`;
}

/** Idempotency nonce for one Rep Desk turn-in tap. */
export function newStandingTurnInNonce(): string {
  return standingNonce('turn-in');
}

/** Idempotency nonce for one rank-up tap. */
export function newStandingRankUpNonce(): string {
  return standingNonce('rank-up');
}

/** Idempotency nonce for one Rep Desk purchase tap. */
export function newStandingBuyNonce(): string {
  return standingNonce('buy');
}

/** Idempotency nonce for one Signature Order tap. */
export function newStandingOrderNonce(): string {
  return standingNonce('order');
}

export async function getStandingState(): Promise<ChefStandingStateResult> {
  return endlessFetch<ChefStandingStateResult>(
    '/standing/me',
    { method: 'GET' },
    'Chef standing state failed',
  );
}

export async function turnInItem(request: {
  nonce: string;
  itemId: string;
}): Promise<ChefStandingTurnInResult> {
  return endlessFetch<ChefStandingTurnInResult>(
    '/standing/turn-in',
    { method: 'POST', body: JSON.stringify(request) },
    'Chef turn-in failed',
  );
}

export async function rankUpManufacturer(request: {
  nonce: string;
  manufacturer: string;
  tributeItemId?: string | null;
}): Promise<ChefStandingRankUpResult> {
  return endlessFetch<ChefStandingRankUpResult>(
    '/standing/rank-up',
    { method: 'POST', body: JSON.stringify(request) },
    'Chef rank up failed',
  );
}

export async function standingBuy(request: {
  nonce: string;
  offerKey: string;
  quantity?: number;
}): Promise<ChefStandingBuyResult> {
  return endlessFetch<ChefStandingBuyResult>(
    '/standing/buy',
    { method: 'POST', body: JSON.stringify(request) },
    'Chef standing purchase failed',
  );
}

export async function standingOrder(request: {
  nonce: string;
  manufacturer: string;
}): Promise<ChefStandingOrderResult> {
  return endlessFetch<ChefStandingOrderResult>(
    '/standing/order',
    { method: 'POST', body: JSON.stringify(request) },
    'Chef signature order failed',
  );
}
