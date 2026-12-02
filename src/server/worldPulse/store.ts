/**
 * WorldPulseStore — the server-backed World Pulse seam (migration
 * 0109; content owner src/content/worldPulse.ts).
 *
 * The feed is a PROJECTION, not a table: both stores fold verified
 * facts (world boss attempt ledger rows, ended Endless runs,
 * Legendary item instances) through the shared
 * projectWorldPulseMilestones fold, then join the salute facts on
 * top. The Pg store fetches raw rows; the in-memory store folds its
 * seed — identical inputs produce identical feeds.
 *
 * Salutes mint through cc_salute_world_pulse (Pg) / the mirrored
 * rules below (in-memory): nonce-idempotent, one salute per hunter
 * per milestone, daily-capped by lever, self-salutes refused, and
 * the tip is credits only — never cores, keys, or XP. The recipient
 * is resolved from the projection inside the store; a salute request
 * never names a recipient.
 */
import type { Pool } from 'pg';
import {
  projectWorldPulseMilestones,
  resolveWorldPulseLevers,
  type WorldPulseFacts,
  type WorldPulseLeverValues,
  type WorldPulseMilestoneKind,
} from '../../content/worldPulse';
import { NPC_MARKET_USER_ID } from '../lib/npcMarket';

export interface WorldPulseMilestoneView {
  id: string;
  kind: WorldPulseMilestoneKind;
  hunter_name: string;
  fact: string;
  detail: string | null;
  occurred_at: string;
  salute_count: number;
  saluted_by_me: boolean;
  is_mine: boolean;
}

export interface WorldPulseFeedView {
  milestones: WorldPulseMilestoneView[];
  /** Salutes the caller has given in the current UTC day. */
  salutes_today: number;
  salutes_remaining: number;
  daily_cap: number;
  tip_credits: number;
}

export type WorldPulseSaluteOutcome =
  | {
      ok: true;
      credits_awarded: number;
      salutes_today: number;
      daily_cap: number;
      idempotent_replay: boolean;
    }
  | {
      ok: false;
      code: 'self_salute' | 'daily_cap' | 'already_saluted' | 'unknown_milestone' | 'recipient_missing';
      salutes_today: number;
      daily_cap: number;
    };

export interface WorldPulseStore {
  getFeed(callerId: string, levers: WorldPulseLeverValues, now: Date): Promise<WorldPulseFeedView>;
  salute(
    callerId: string,
    milestoneId: string,
    nonce: string,
    levers: WorldPulseLeverValues,
    now: Date,
  ): Promise<WorldPulseSaluteOutcome>;
}

interface SaluteFact {
  saluter_id: string;
  recipient_id: string;
  milestone_key: string;
  credits_awarded: number;
  nonce: string;
  created_at: string;
}

const EXCLUDED_PLAYERS: ReadonlySet<string> = new Set([NPC_MARKET_USER_ID]);

function utcDayOf(iso: string): string {
  return iso.slice(0, 10);
}

function feedView(
  facts: WorldPulseFacts,
  salutes: readonly SaluteFact[],
  callerId: string,
  levers: WorldPulseLeverValues,
  now: Date,
): WorldPulseFeedView {
  const milestones = projectWorldPulseMilestones(facts, EXCLUDED_PLAYERS);
  const today = now.toISOString().slice(0, 10);
  const salutesToday = salutes.filter(
    (s) => s.saluter_id === callerId && utcDayOf(s.created_at) === today,
  ).length;
  const views = milestones.map((m) => ({
    id: m.id,
    kind: m.kind,
    hunter_name: m.hunter_name,
    fact: m.fact,
    detail: m.detail,
    occurred_at: m.occurred_at,
    salute_count: salutes.filter((s) => s.milestone_key === m.id).length,
    saluted_by_me: salutes.some((s) => s.milestone_key === m.id && s.saluter_id === callerId),
    is_mine: m.player_id === callerId,
  }));
  return {
    milestones: views,
    salutes_today: salutesToday,
    salutes_remaining: Math.max(0, levers.worldPulseSaluteDailyCap - salutesToday),
    daily_cap: levers.worldPulseSaluteDailyCap,
    tip_credits: levers.worldPulseSaluteTipCredits,
  };
}

function resolveMilestone(facts: WorldPulseFacts, milestoneId: string) {
  return projectWorldPulseMilestones(facts, EXCLUDED_PLAYERS).find((m) => m.id === milestoneId) ?? null;
}

// ---------------------------------------------------------------------------
// Postgres implementation — raw fact reads + the 0109 applier.
// ---------------------------------------------------------------------------

export class PgWorldPulseStore implements WorldPulseStore {
  constructor(private readonly pool: Pool) {}

  private async loadFacts(): Promise<WorldPulseFacts> {
    const [profiles, attempts, runs, items] = await Promise.all([
      this.pool.query(
        'select id, username, display_name from public.profiles',
      ),
      this.pool.query(
        `select user_id, result_payload, created_at::text as created_at
           from public.verified_action_ledger
          where action_type = 'cc_apply_world_boss_attempt'
            and coalesce((result_payload ->> 'tiers_cleared')::int, 0) > 0
          order by created_at desc
          limit 40`,
      ),
      this.pool.query(
        `select id, user_id, status, depth_reached, ended_at::text as ended_at
           from public.endless_runs
          where status <> 'active' and ended_at is not null
          order by depth_reached desc, ended_at desc
          limit 25`,
      ),
      this.pool.query(
        `select id, owner_user_id, payload, created_at::text as created_at
           from public.item_instances
          where rarity = 'Legendary'
          order by created_at desc
          limit 20`,
      ),
    ]);
    return {
      profiles: profiles.rows as WorldPulseFacts['profiles'],
      worldBossAttempts: attempts.rows as WorldPulseFacts['worldBossAttempts'],
      endlessRuns: runs.rows as WorldPulseFacts['endlessRuns'],
      legendaryItems: items.rows as WorldPulseFacts['legendaryItems'],
    };
  }

  private async loadSalutes(): Promise<SaluteFact[]> {
    const { rows } = await this.pool.query(
      `select saluter_id, recipient_id, milestone_key, credits_awarded, nonce, created_at::text as created_at
         from public.world_pulse_salutes`,
    );
    return rows as SaluteFact[];
  }

  async getFeed(callerId: string, leversInput: WorldPulseLeverValues, now: Date): Promise<WorldPulseFeedView> {
    const levers = resolveWorldPulseLevers(leversInput);
    const [facts, salutes] = await Promise.all([this.loadFacts(), this.loadSalutes()]);
    return feedView(facts, salutes, callerId, levers, now);
  }

  async salute(
    callerId: string,
    milestoneId: string,
    nonce: string,
    leversInput: WorldPulseLeverValues,
    now: Date,
  ): Promise<WorldPulseSaluteOutcome> {
    const levers = resolveWorldPulseLevers(leversInput);
    const facts = await this.loadFacts();
    const milestone = resolveMilestone(facts, milestoneId);
    const today = now.toISOString().slice(0, 10);
    const fail = async (code: 'unknown_milestone'): Promise<WorldPulseSaluteOutcome> => {
      const salutes = await this.loadSalutes();
      return {
        ok: false,
        code,
        salutes_today: salutes.filter((s) => s.saluter_id === callerId && utcDayOf(s.created_at) === today).length,
        daily_cap: levers.worldPulseSaluteDailyCap,
      };
    };
    if (!milestone) return fail('unknown_milestone');
    try {
      const { rows } = await this.pool.query<{ result: Record<string, unknown> }>(
        'select public.cc_salute_world_pulse($1, $2, $3, $4, $5, $6) as result',
        [
          callerId,
          milestone.player_id,
          milestone.id,
          milestone.kind,
          JSON.stringify({ fact: milestone.fact, detail: milestone.detail }),
          nonce,
        ],
      );
      const result = rows[0]?.result ?? {};
      return {
        ok: true,
        credits_awarded: Number(result.credits_awarded ?? 0),
        salutes_today: Number(result.salutes_today ?? 0),
        daily_cap: Number(result.daily_cap ?? levers.worldPulseSaluteDailyCap),
        idempotent_replay: result.idempotent_replay === true,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const code = message.includes('world_pulse_self_salute')
        ? 'self_salute'
        : message.includes('world_pulse_daily_cap')
          ? 'daily_cap'
          : message.includes('world_pulse_already_saluted')
            ? 'already_saluted'
            : message.includes('world_pulse_recipient_missing')
              ? 'recipient_missing'
              : null;
      if (!code) throw err;
      const salutes = await this.loadSalutes();
      return {
        ok: false,
        code,
        salutes_today: salutes.filter((s) => s.saluter_id === callerId && utcDayOf(s.created_at) === today).length,
        daily_cap: levers.worldPulseSaluteDailyCap,
      };
    }
  }
}

// ---------------------------------------------------------------------------
// In-memory implementation — mirrors cc_salute_world_pulse rule for
// rule over the seed (tests + the economy meter fold reads its
// ledger rows through `saluteLedgerRows`).
// ---------------------------------------------------------------------------

export interface WorldPulseSeed {
  facts: WorldPulseFacts;
  /** Profile credit balances the salute tip mints into. */
  credits?: Record<string, number>;
  salutes?: SaluteFact[];
}

export class InMemoryWorldPulseStore implements WorldPulseStore {
  private readonly facts: WorldPulseFacts;
  private readonly credits = new Map<string, number>();
  private readonly salutes: SaluteFact[] = [];

  constructor(seed: WorldPulseSeed) {
    this.facts = seed.facts;
    for (const [id, balance] of Object.entries(seed.credits ?? {})) this.credits.set(id, balance);
    for (const salute of seed.salutes ?? []) this.salutes.push({ ...salute });
  }

  creditsOf(playerId: string): number {
    return this.credits.get(playerId) ?? 0;
  }

  /** Ledger-shaped rows for the economy meter parity tests: the
   *  in-memory twin of the cc_salute_world_pulse ledger writes. */
  saluteLedgerRows(): Array<{ action_type: 'cc_salute_world_pulse'; user_id: string; result_payload: Record<string, unknown>; created_at: string }> {
    return this.salutes.map((s) => ({
      action_type: 'cc_salute_world_pulse',
      user_id: s.saluter_id,
      result_payload: {
        credits_awarded: s.credits_awarded,
        recipient_id: s.recipient_id,
        milestone_key: s.milestone_key,
      },
      created_at: s.created_at,
    }));
  }

  async getFeed(callerId: string, leversInput: WorldPulseLeverValues, now: Date): Promise<WorldPulseFeedView> {
    return feedView(this.facts, this.salutes, callerId, resolveWorldPulseLevers(leversInput), now);
  }

  async salute(
    callerId: string,
    milestoneId: string,
    nonce: string,
    leversInput: WorldPulseLeverValues,
    now: Date,
  ): Promise<WorldPulseSaluteOutcome> {
    const levers = resolveWorldPulseLevers(leversInput);
    const today = now.toISOString().slice(0, 10);
    const salutesToday = () =>
      this.salutes.filter((s) => s.saluter_id === callerId && utcDayOf(s.created_at) === today).length;
    // Nonce replay first (the SQL applier's ledger check): a retried
    // request returns its original outcome, never a second mint.
    const replay = this.salutes.find((s) => s.saluter_id === callerId && s.nonce === nonce);
    if (replay) {
      return {
        ok: true,
        credits_awarded: replay.credits_awarded,
        salutes_today: salutesToday(),
        daily_cap: levers.worldPulseSaluteDailyCap,
        idempotent_replay: true,
      };
    }
    const milestone = resolveMilestone(this.facts, milestoneId);
    if (!milestone) {
      return { ok: false, code: 'unknown_milestone', salutes_today: salutesToday(), daily_cap: levers.worldPulseSaluteDailyCap };
    }
    if (milestone.player_id === callerId) {
      return { ok: false, code: 'self_salute', salutes_today: salutesToday(), daily_cap: levers.worldPulseSaluteDailyCap };
    }
    if (this.salutes.some((s) => s.saluter_id === callerId && s.milestone_key === milestoneId)) {
      return { ok: false, code: 'already_saluted', salutes_today: salutesToday(), daily_cap: levers.worldPulseSaluteDailyCap };
    }
    if (salutesToday() >= levers.worldPulseSaluteDailyCap) {
      return { ok: false, code: 'daily_cap', salutes_today: salutesToday(), daily_cap: levers.worldPulseSaluteDailyCap };
    }
    if (!this.facts.profiles.some((p) => p.id === milestone.player_id)) {
      return { ok: false, code: 'recipient_missing', salutes_today: salutesToday(), daily_cap: levers.worldPulseSaluteDailyCap };
    }
    const tip = levers.worldPulseSaluteTipCredits;
    this.salutes.push({
      saluter_id: callerId,
      recipient_id: milestone.player_id,
      milestone_key: milestoneId,
      credits_awarded: tip,
      nonce,
      created_at: now.toISOString(),
    });
    this.credits.set(milestone.player_id, this.creditsOf(milestone.player_id) + tip);
    return {
      ok: true,
      credits_awarded: tip,
      salutes_today: salutesToday(),
      daily_cap: levers.worldPulseSaluteDailyCap,
      idempotent_replay: false,
    };
  }
}
