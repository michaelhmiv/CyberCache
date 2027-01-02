/**
 * POST /api/claim — foreground roaming claim (legacy Chef route).
 *
 * June flow, Route B plumbing (slice B6): the handler verifies the
 * Chef JWT (was: Supabase token), reads the profile through the
 * gameplay store (was: PostgREST), runs the shared engine
 * (processRoamingClaim — unchanged), and persists through the ported
 * cc_apply_chef_rewards / cc_store_chef_items /
 * cc_consume_roaming_consumables functions
 * (db/migrations/0007_chef_gameplay_appliers.sql). Request and
 * response contracts are the June ones.
 */
import type { Request, Response } from 'express';
import { processRoamingClaim, type ClaimRequest } from '../chef';
import type { AuthConfig } from '../auth/routes';
import type { EconomyConfig } from '../economy/config';
import type { ChefGameplayStore, DeathRecord, Json } from '../gameplay/store';
import { equippedWeaponManufacturer, skillBonusesFromRecords } from '../gameplay/serverLoadout';
import { buildConsumableQualityProfile } from '../../lib/consumables/batchProfile';
import { withArticle } from '../../lib/utils/articles';
import { isHotArea } from '../../content/hotArea';
import { cacheRankBonuses } from '../../content/cacheRank';
import { mergeResearchBonuses } from '../../content/research';
import { RESURRECTION_FREE_TIMER_MS } from '../../lib/combat/resurrectionCost';
import { computeCanonicalMaxHp } from '../../lib/combat/damageContract';
import { getAuthenticatedChefPlayer, sendRouteError } from './chefRouteAuth';
import { resolveRoamingConsumableState } from './roamingConsumableState';
import { resolveRoamingSurvivalState } from './roamingSurvivalState';
import {
  discoveryEntriesForItem,
  eliteDiscovery,
  type DiscoveryItemLike,
  type DiscoveryRecord,
} from '../../content/collections';

/**
 * Collection discovery (0026): the items are stored and the claim is
 * paid — record what the settled drop proves, derived from the Chef's
 * own output. Log-and-continue (the 0023 telemetry precedent): a
 * recording failure must never fail a paid claim.
 */
export async function recordItemDiscoveries(
  store: ChefGameplayStore,
  playerId: string,
  items: readonly unknown[],
  source: string,
): Promise<void> {
  try {
    const entries: DiscoveryRecord[] = [];
    for (const item of items) {
      entries.push(...discoveryEntriesForItem(item as DiscoveryItemLike, source));
    }
    if (entries.length > 0) await store.recordDiscoveries(playerId, entries);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[chef] Failed to record collection discoveries:', message);
  }
}

function sanitizeKillCycle(raw: unknown): ClaimRequest['killCycle'] | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.currentTargetHp !== 'number' || !Number.isFinite(obj.currentTargetHp) ||
    typeof obj.currentTargetHpMax !== 'number' || !Number.isFinite(obj.currentTargetHpMax) ||
    typeof obj.monstersKilledCount !== 'number' || !Number.isFinite(obj.monstersKilledCount) ||
    typeof obj.totalKills !== 'number' || !Number.isFinite(obj.totalKills)
  ) {
    return undefined;
  }
  return {
    currentTargetId: typeof obj.currentTargetId === 'string' ? obj.currentTargetId : null,
    currentTargetHp: obj.currentTargetHp,
    currentTargetHpMax: obj.currentTargetHpMax,
    monstersKilledCount: obj.monstersKilledCount,
    totalKills: obj.totalKills,
    lastKilledMonsterId: typeof obj.lastKilledMonsterId === 'string' ? obj.lastKilledMonsterId : null,
  };
}

export function createClaimHandler(
  store: ChefGameplayStore,
  config: AuthConfig & { economyConfig?: EconomyConfig; now?: () => Date; enforceWallClockPacing?: boolean },
) {
  return async function handleClaim(req: Request, res: Response): Promise<void> {
    try {
      const body = req.body as Partial<ClaimRequest> & {
        jwt?: string;
        roamingConsumableState?: unknown;
      };
      if (!body.areaId || !body.ticks || body.tickCount == null) {
        res.status(400).json({ error: 'Missing required fields: areaId, ticks, tickCount' });
        return;
      }
      if (!Number.isSafeInteger(body.ticks) || body.ticks < 1 || !Number.isSafeInteger(body.tickCount) || body.tickCount < 1) {
        res.status(400).json({ error: 'ticks and tickCount must be positive safe integers' });
        return;
      }

      const playerId = getAuthenticatedChefPlayer(config, req, body.jwt, body.playerId);

      let profile: Awaited<ReturnType<ChefGameplayStore['getRoamingProfile']>>;
      try {
        profile = await store.getRoamingProfile(playerId);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        res.status(500).json({ error: 'Failed to read profile', detail: message });
        return;
      }
      if (!profile) {
        res.status(500).json({ error: 'Failed to read profile', detail: 'Profile not found' });
        return;
      }

      // No area level gate (owner ruling 2026-11-02): any hunter may
      // roam any area. The client's danger warning (areaDanger) is the
      // advisory replacement, and the death-loop trickle guard in the
      // engine + the settlement duel gate are what keep a hopeless
      // area from paying — difficulty and death are the walls now,
      // not a level check.

      if (body.tickCount <= profile.last_claimed_tick) {
        res.status(409).json({ error: 'tick_count already claimed', lastClaimedTick: profile.last_claimed_tick });
        return;
      }

      // Fast active-action pre-check (migration 0106): reject non-roaming
      // or wrong-area claims before loading gear or running the sim. The
      // authoritative check runs again atomically under row lock inside
      // cc_apply_chef_rewards.
      let activeAction: Awaited<ReturnType<ChefGameplayStore['getActiveAction']>>;
      try {
        activeAction = await store.getActiveAction(playerId);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        res.status(500).json({ error: 'Failed to read active action', detail: message });
        return;
      }
      if (!activeAction || activeAction.active_action !== 'roaming_loot') {
        res.status(409).json({ error: 'not_roaming', message: 'No active roaming activity' });
        return;
      }
      if ((activeAction.target_id ?? '') !== body.areaId) {
        res.status(409).json({ error: 'area_mismatch', message: 'Active roaming area does not match requested area' });
        return;
      }

      // Read server-authoritative consumable inventory from profiles.consumables
      const consumableInventory = (profile.consumables ?? {}) as Record<string, number>;

      // Quality wiring (crafting §2.4): price this claim's consumable
      // effects from the player's own batch rows, derived against the
      // authoritative owned counts above — never from the body. A
      // batch read failure is a 500 like the loadout read: pricing
      // effects at flat 100% silently would underpay crafted quality
      // with no signal.
      let consumableBatches: Awaited<ReturnType<ChefGameplayStore['getConsumableBatches']>>;
      try {
        consumableBatches = await store.getConsumableBatches(playerId);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        res.status(500).json({ error: 'Failed to read consumable batches', detail: message });
        return;
      }
      const consumableQualityProfile = buildConsumableQualityProfile(
        consumableBatches,
        consumableInventory,
      );

      // Trust hardening (Phase 0 Slice 6): the claim's gear and skill
      // inputs are derived from the server's OWN records — the
      // equipped item_instances rows and profiles.skill_spends — via
      // the same derivation offline settlement uses. The body's
      // equippedGear / skillBonuses copies (spread in via `claim`
      // above) are overridden here and never reach the engine: the
      // engine's re-derivation from handed gear was only internal
      // consistency, and a forged body with god-tier gear fabricated
      // payouts. A loadout read failure is a 500, not a silent
      // baseline claim — paying without the player's real gear would
      // underpay honest play with no signal.
      let equippedGear: Awaited<ReturnType<ChefGameplayStore['getEquippedGear']>>;
      try {
        equippedGear = await store.getEquippedGear(playerId);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        res.status(500).json({ error: 'Failed to read loadout', detail: message });
        return;
      }
      const skillBonuses = mergeResearchBonuses(
        skillBonusesFromRecords(
          equippedGear,
          (profile.skill_spends ?? {}) as Record<string, number>,
          profile,
        ),
        // Research (0038): Xenotech weapon damage / shield capacity
        // + Powertrain's decay term merge onto the one bonus record
        // (settle-first, from research_completions rows).
        await store.getResearchBonuses(playerId),
      );

      // Vehicle (Phase 2b): the equipped vehicle instance + tank
      // fuel, from the server's own records — the body never carries
      // them. A read failure is a 500 like the loadout read: paying
      // a claim without the player's real vehicle state would
      // silently drop (or fabricate) the yield bonus.
      let equippedVehicle: Awaited<ReturnType<ChefGameplayStore['getEquippedVehicle']>>;
      try {
        equippedVehicle = await store.getEquippedVehicle(playerId);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        res.status(500).json({ error: 'Failed to read vehicle', detail: message });
        return;
      }

      // Live economy levers (0018): resolved server-side from the
      // EconomyConfig accessor and stamped over anything the body
      // claimed — the body can never set them (same trust rule as
      // the loadout above).
      const economyValues = config.economyConfig
        ? await config.economyConfig.snapshot()
        : undefined;

      // Drop luck (0035): the player's active weekly-leaderboard
      // buff, read from the server's own buff rows — never the body.
      // A read failure is a 500 like the loadout/vehicle reads above:
      // paying a claim without the player's real buff state would
      // silently drop a bonus they earned.
      let dropLuckBonus = 0;
      try {
        dropLuckBonus = await store.getActiveDropBonus(playerId, config.now?.() ?? new Date());
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        res.status(500).json({ error: 'Failed to read drop buff', detail: message });
        return;
      }

      // Server-derived survival bounds (trust hardening):
      // - Never trust client maxHp/shieldHp above equipped-gear ceilings:
      //   maxHp clamps to the canonical pool (HTR-03) for the profile's
      //   level, shield capacity, and Cache Rank Thick Skin bonus.
      // - If the profile has a standing death record, force dead state so a
      //   client cannot spoof alive/omitted survival to farm while dead.
      const resolvedCacheRankBonuses = cacheRankBonuses(profile.cache_rank_spends, economyValues);
      const equippedShield = equippedGear.find((g) => 'mitigation' in g) as { hp?: number } | undefined;
      const serverShieldCap = Math.max(0, Math.floor(equippedShield?.hp ?? 0));
      const serverMaxHp = computeCanonicalMaxHp(
        profile.player_level,
        serverShieldCap,
        resolvedCacheRankBonuses.maxHp,
      );
      let standingDeathPreCheck: DeathRecord | null = null;
      try {
        standingDeathPreCheck = await store.getDeathRecord(playerId);
      } catch { /* best-effort; post-claim death sync handles storage errors */ }

      // Server-persisted survival state (migration 0106): derived solely
      // from profiles.roaming_survival_state and canonical gear/level
      // ceilings — client body.survival is never read or trusted.
      const sanitizedSurvival = resolveRoamingSurvivalState(profile.roaming_survival_state, {
        serverMaxHp,
        serverShieldCap,
        lastClaimedTick: profile.last_claimed_tick,
        isDead: standingDeathPreCheck !== null,
      });

      const sanitizedKillCycle = sanitizeKillCycle(body.killCycle);

      // Strict allowlist construction: never spread req.body into
      // ClaimRequest. maxTicks is an internal offline-settlement option;
      // foreground callers always use the engine's normal 20-tick ceiling.
      const claimWithConsumables: ClaimRequest = {
        playerId,
        areaId: body.areaId,
        ticks: body.ticks,
        tickCount: body.tickCount,
        maxTicks: undefined,
        ...(sanitizedKillCycle ? { killCycle: sanitizedKillCycle } : {}),
        survival: sanitizedSurvival,
        // The DB level is authoritative (same precedent as the
        // verify-boss route): it drives item generation levels,
        // never the client body's playerLevel.
        playerLevel: profile.player_level,
        // Server-derived loadout + skills (trust hardening, above).
        equippedGear,
        skillBonuses,
        // Cache Rank bonuses (0031): resolved from the profile's own
        // cache_rank_spends + the live levers — the body's copy
        // (spread in via `claim`) is overridden here and never
        // reaches the engine.
        cacheRankBonuses: resolvedCacheRankBonuses,
        // Server-authoritative scrap bank (migration 0009): read from the
        // profile, never from the client body spread above.
        scrapRemainder: profile.scrap_remainder,
        creditsRemainder: profile.credits_remainder,
        xpRemainder: profile.xp_remainder,
        keysRemainder: profile.cache_key_remainder,
        // Claim-overlap guard (2026-11-06): the settled-tick
        // watermark from the same profile read that fed the 409
        // guard above — the engine clamps the simulated window to
        // the unsettled suffix, so a claim window reaching back
        // over settled ticks cannot re-pay them.
        lastClaimedTick: profile.last_claimed_tick,
        consumableInventory,
        consumableQualityProfile,
        // Roaming consumable state (0096): the profile's stored
        // copy owns the coverage windows — the body's blob is
        // overridden here and adopted only when no stored state
        // exists yet (the first claim after 0096 ships); a stored
        // state the watermark has passed is discarded, never
        // re-charged. See routes/roamingConsumableState.ts.
        roamingConsumableState: resolveRoamingConsumableState(
          profile.roaming_consumable_state,
          body.roamingConsumableState,
          profile.last_claimed_tick,
        ),
        // Client-supplied masteryLevels are never trusted; extraction
        // mastery is server-owned state.
        masteryLevels: {},
        vehicle: equippedVehicle
          ? {
              vehicle: equippedVehicle.vehicle,
              conditionCurrent: equippedVehicle.conditionCurrent,
              conditionMax: equippedVehicle.conditionMax,
              fuelUnits: profile.vehicle_fuel,
            }
          : null,
        economy: economyValues
          ? {
              cacheKeyChance: economyValues.cacheKeyChance,
              roamingLegendaryScalar: economyValues.roamingLegendaryScalar,
              vehicleYieldScalar: economyValues.vehicleYieldScalar,
              eventChanceBase: economyValues.eventChanceBase,
              eliteEscalationChance: economyValues.eliteEscalationChance,
              hotAreaMaterialBonus: economyValues.hotAreaMaterialBonus,
              hotAreaYieldBonus: economyValues.hotAreaYieldBonus,
              ...(dropLuckBonus > 0 ? { dropLuckBonus } : {}),
            }
          : dropLuckBonus > 0
            ? { dropLuckBonus }
            : undefined,
        // Daily hot area (overhaul): derived from the SERVER's UTC
        // date at claim time — never cron, never the body. The
        // engine applies the yield/material bonuses and the danger
        // multiplier when this is set.
        hotArea: isHotArea(body.areaId, config.now?.() ?? new Date()),
        // AL-1 (0070): this is the foreground claim surface — drop
        // receipts stamp 'roam'. Route-pinned after the body spread,
        // like every other server-derived field above.
        source: 'roam' as const,
      };

      const result = processRoamingClaim(claimWithConsumables);

      let rpcResult: Json;
      try {
        rpcResult = await store.applyChefRewards(
          playerId,
          {
            credits: result.rewards.creditsAwarded,
            scrap: result.rewards.scrapAwarded,
            scrapRemainder: result.rewards.scrapRemainder,
            creditsRemainder: result.rewards.creditsRemainder,
            xpRemainder: result.rewards.xpRemainder,
            xp: result.rewards.xpAwarded,
            keys: result.rewards.cacheKeysAwarded,
            keysRemainder: result.rewards.cacheKeyRemainder,
            materials: result.rewards.materials as Json,
            essences: result.rewards.essences as Json,
            kills: result.rewards.killsRecorded,
          },
          body.tickCount,
          body.areaId,
          {
            ticks: Math.max(1, Math.min(20, body.ticks)),
            enforceWallClockPacing: Boolean(config.enforceWallClockPacing),
          },
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (message.includes('roaming_not_active')) {
          res.status(409).json({ error: 'not_roaming', message: 'No active roaming activity' });
          return;
        }
        if (message.includes('roaming_area_mismatch')) {
          res.status(409).json({ error: 'area_mismatch', message: 'Active roaming area does not match requested area' });
          return;
        }
        if (message.includes('claim_rate_limited')) {
          res.status(429).json({ error: 'claim_rate_limited', message: 'Claim arrived faster than tick cadence allows' });
          return;
        }
        if (message.includes('not after last claimed tick')) {
          res.status(409).json({ error: 'tick_count already claimed', lastClaimedTick: profile.last_claimed_tick });
          return;
        }
        res.status(500).json({ error: 'Failed to apply rewards', detail: message });
        return;
      }

      // Persist the vehicle outcome (Phase 2b): tank fuel + the
      // equipped instance's condition after this claim. Like the
      // consumable consumption below, a failure here must surface —
      // silently succeeding would make fuel/condition free — and the
      // tick guard makes a client retry safe (409, no double-apply).
      if (
        equippedVehicle &&
        (result.vehicle.fuelConsumed > 0 || result.vehicle.conditionCurrent !== result.vehicle.conditionStart)
      ) {
        try {
          await store.applyVehicleUsage(playerId, {
            instanceId: equippedVehicle.instanceId,
            fuelUnits: result.vehicle.fuelUnitsRemaining,
            conditionCurrent: result.vehicle.conditionCurrent,
          });
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          console.error('[chef] Failed to persist vehicle usage:', message);
          res.status(500).json({
            error: 'Failed to persist vehicle usage',
            detail: message,
            profile: (rpcResult as Record<string, unknown>)?.profile ?? rpcResult,
            rewards: result.rewards,
          });
          return;
        }
      }

      if (result.items.length > 0) {
        try {
          await store.storeChefItems(playerId, result.items);
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          console.error('[chef] Failed to store items:', message);
          res.status(500).json({
            error: 'Failed to store generated items',
            detail: message,
            profile: (rpcResult as Record<string, unknown>)?.profile ?? rpcResult,
            rewards: result.rewards,
          });
          return;
        }
        await recordItemDiscoveries(store, playerId, result.items, 'roaming_drop');
      }

      // Auto-salvage (migration 0080): the profile's Auto-Salvage
      // Rule applies to the drops THIS claim just stored — each
      // matching item is recycled through cc_recycle_item before
      // the response is built, so salvaged drops never present as
      // inventory. The claim itself is fully paid at this point; a
      // salvage failure is logged and the items simply stay in the
      // bag (the safe direction), never failing the claim — the
      // telemetry precedent below. The response then carries the
      // summary block, the post-salvage profile, the kept items
      // only, and one auto_salvage feed event per salvaged drop, so
      // the conversion is never invisible (eye-leading law).
      let autoSalvageBlock: Record<string, unknown> | null = null;
      let responseItems = result.items;
      let responseProfile = (rpcResult as Record<string, unknown>)?.profile ?? rpcResult;
      if (result.items.length > 0) {
        try {
          const salvage = (await store.applyAutoSalvage(
            playerId,
            // cc_auto_salvage_claim_items requires at least eight characters, even on tick 1.
            `claim:${String(body.tickCount).padStart(2, '0')}`,
            'roam',
            result.items.map((item) => String((item as { id?: unknown }).id ?? '')),
          )) as Record<string, unknown>;
          const salvaged = Array.isArray(salvage.items) ? (salvage.items as Array<Record<string, unknown>>) : [];
          if (Number(salvage.salvaged_count ?? 0) > 0) {
            const { profile: salvageProfile, ...summary } = salvage;
            autoSalvageBlock = summary;
            if (salvageProfile) responseProfile = salvageProfile;
            const salvagedIds = new Set(salvaged.map((entry) => String(entry.id ?? '')));
            responseItems = result.items.filter(
              (item) => !salvagedIds.has(String((item as { id?: unknown }).id ?? '')),
            );
            // Pushed into the engine's own array: the standing drip
            // below appends to the same list, and the response reads
            // it whole.
            for (const entry of salvaged) {
              result.feedEvents.push({
                at: Date.now(),
                tone: 'auto_salvage',
                label: `Auto-salvaged ${String(entry.name || 'item')}`,
                detail:
                  typeof entry.converted_material === 'string'
                    ? `Broken down into ${entry.converted_material} — your Auto-Salvage Rules.`
                    : `+${Number(entry.scrap_award ?? 0)} scrap — your Auto-Salvage Rules.`,
                value: Number(entry.scrap_award ?? 0),
                areaId: body.areaId,
              });
            }
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          console.error('[chef] Failed to apply auto-salvage:', message);
        }
      }

      // Persist consumable consumption atomically (server-authoritative).
      // A persistence failure here must NOT be swallowed: the claim has
      // already paid rewards computed with those consumables active, so
      // silently succeeding would make the claim's consumables free.
      // Surface it exactly like the store-items failure above (500 with
      // the applied profile + rewards attached); the tick guard makes a
      // client retry safe (409, no double-apply).
      const consumedConsumables = result.consumedConsumables;
      if (consumedConsumables && Object.keys(consumedConsumables).length > 0) {
        try {
          const consumed = await store.consumeRoamingConsumables(playerId, consumedConsumables as Json, body.areaId, body.tickCount);
          // The reward snapshot predates the inventory debit. Return the
          // applier's settled quantities so the belt and bag agree immediately.
          if (consumed.consumables && typeof responseProfile === 'object' && responseProfile) {
            responseProfile = { ...responseProfile, consumables: consumed.consumables };
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          console.error('[chef] Failed to consume roaming consumables:', message);
          res.status(500).json({
            error: 'Failed to persist consumable consumption',
            detail: message,
            profile: (rpcResult as Record<string, unknown>)?.profile ?? rpcResult,
            rewards: result.rewards,
          });
          return;
        }
      }

      // Persist the roaming consumable state (0096): the engine
      // ran from the profile's stored state; write back the state
      // it returned so the next claim — in this session or after an
      // app restart — resumes the same coverage windows instead of
      // resetting them for free. A persistence failure surfaces
      // exactly like the consumption failure above: the state is
      // the billing basis for the next window charge, so silently
      // succeeding would hand out uncharged coverage.
      if (result.roamingConsumableState) {
        try {
          await store.saveRoamingConsumableState(playerId, result.roamingConsumableState as unknown as Json);
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          console.error('[chef] Failed to persist roaming consumable state:', message);
          res.status(500).json({
            error: 'Failed to persist roaming consumable state',
            detail: message,
            profile: (rpcResult as Record<string, unknown>)?.profile ?? rpcResult,
            rewards: result.rewards,
          });
          return;
        }
      }

      // Persist the foreground roaming survival state (migration 0106):
      // the next claim resumes from this server-owned HP/shield/nova/trickle
      // snapshot rather than trusting client body.survival.
      try {
        await store.saveRoamingSurvivalState(playerId, {
          currentHp: result.survival.currentHp,
          shieldHp: result.survival.shieldHp,
          shieldNovaArmed: result.survival.shieldNovaArmed,
          trickleArmed: result.survival.trickleArmed,
          tickCount: body.tickCount,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error('[chef] Failed to persist roaming survival state:', message);
        res.status(500).json({
          error: 'Failed to persist roaming survival state',
          detail: message,
          profile: (rpcResult as Record<string, unknown>)?.profile ?? rpcResult,
          rewards: result.rewards,
        });
        return;
      }

      // Death recording (migration 0013): when the sim killed the
      // hunter during this claim, persist the server death record —
      // the authority POST /api/resurrect validates against — and
      // return it so the client feeds the real killer/area/time to
      // the death log. First death wins inside cc_record_death, so a
      // hunter who was already dead keeps the original record. A
      // persistence failure surfaces like the consume failure above:
      // silently succeeding would leave a death the server never
      // recorded, and the resurrection op would then refuse the
      // player the overlay is showing.
      let deathPayload: Record<string, unknown> | null = null;
      if (result.survival.isDead) {
        try {
          let record: DeathRecord | null = null;
          if (result.survival.killedBy && result.survival.diedAt != null) {
            const recorded = await store.recordDeath(playerId, {
              diedAtMs: result.survival.diedAt,
              areaId: result.survival.killedBy.areaId,
              monsterId: result.survival.killedBy.monsterId,
              monsterName: result.survival.killedBy.monsterName,
            });
            record = recorded.death;
          } else {
            record = await store.getDeathRecord(playerId);
          }
          if (record) {
            deathPayload = {
              monsterId: record.monsterId,
              monsterName: record.monsterName,
              areaId: record.areaId,
              at: record.diedAtMs,
              diedAtMs: record.diedAtMs,
              freeReadyAtMs: record.diedAtMs + RESURRECTION_FREE_TIMER_MS,
            };
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          console.error('[chef] Failed to record death:', message);
          res.status(500).json({
            error: 'Failed to record death',
            detail: message,
            profile: (rpcResult as Record<string, unknown>)?.profile ?? rpcResult,
            rewards: result.rewards,
          });
          return;
        }
      }

      // Roaming-event telemetry (0023): the claim is fully paid at
      // this point; the ledger rows feed economy observability
      // (realized event EV) and elite-kill mastery. Log-and-continue —
      // telemetry must never fail a paid claim.
      if (result.eventsFired.length > 0 || result.eliteKills > 0) {
        try {
          await store.recordRoamingEvents(playerId, {
            events: result.eventsFired.map((e) => ({ eventId: e.eventId, family: e.family })),
            eliteKills: result.eliteKills,
            areaId: body.areaId,
            tickCount: body.tickCount,
          });
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          console.error('[chef] Failed to record roaming events:', message);
        }
        // The area's named elite fell in this claim (0026): the
        // escalated elite kill IS the collection fact.
        if (result.eliteKills > 0) {
          const elite = eliteDiscovery(body.areaId);
          if (elite) {
            try {
              await store.recordDiscoveries(playerId, [elite]);
            } catch (err) {
              const message = err instanceof Error ? err.message : String(err);
              console.error('[chef] Failed to record elite discovery:', message);
            }
          }
        }
      }

      // Manufacturer Standing (0043): the use drip. Kills recorded
      // by this claim accrue standing for the SERVER-DERIVED primary
      // weapon's manufacturer (never a body field — the loadout above
      // is the server's own), capped per manufacturer per UTC day.
      // Log-and-continue like the telemetry above: the claim is fully
      // paid at this point, and the daily counter table is the meter
      // of record either way.
      let standingBlock: Record<string, unknown> | null = null;
      const dripManufacturer = equippedWeaponManufacturer(equippedGear);
      if (dripManufacturer && result.rewards.killsRecorded > 0) {
        try {
          const fact = (await store.accrueManufacturerStanding(
            playerId,
            dripManufacturer,
            result.rewards.killsRecorded,
          )) as Record<string, unknown>;
          standingBlock = {
            manufacturer: String(fact.manufacturer ?? dripManufacturer),
            points: Number(fact.points ?? 0),
            capRemaining: Number(fact.cap_remaining ?? 0),
            balance: Number(fact.balance ?? 0),
            rank: Number(fact.rank ?? 0),
          };
          if (Number(standingBlock.points) > 0) {
            result.feedEvents.push({
              at: Date.now(),
              tone: 'standing',
              label: `+${standingBlock.points} ${dripManufacturer} standing`,
              detail: `Kills with ${withArticle(dripManufacturer)} weapon earn its maker's regard. ${standingBlock.capRemaining} drip points left today.`,
              manufacturer: dripManufacturer,
              value: standingBlock.points,
              areaId: body.areaId,
            });
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          console.error('[chef] Failed to accrue manufacturer standing:', message);
        }
      }

      // Omit unchanged consumable_batches on roaming ticks when no consumables
      // were consumed — avoids echoing ~100 KB of batch metadata every 3s and
      // prevents clients from re-saving runtime snapshots on every tick.
      const hasConsumedConsumables = Boolean(consumedConsumables && Object.keys(consumedConsumables).length > 0);
      let claimProfile = responseProfile;
      if (!hasConsumedConsumables && claimProfile && typeof claimProfile === 'object' && !Array.isArray(claimProfile)) {
        const trimmed: Record<string, unknown> = { ...(claimProfile as Record<string, unknown>) };
        delete trimmed.consumable_batches;
        claimProfile = trimmed;
      }

      res.json({
        ...result,
        items: responseItems,
        profile: claimProfile,
        consumedConsumables,
        ...(autoSalvageBlock ? { autoSalvage: autoSalvageBlock } : {}),
        ...(deathPayload ? { death: deathPayload } : {}),
        ...(standingBlock ? { standing: standingBlock } : {}),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('[chef] claim error:', message);
      sendRouteError(res, 'Chef processing failed', err);
    }
  };
}
