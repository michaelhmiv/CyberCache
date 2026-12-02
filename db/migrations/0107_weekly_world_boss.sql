-- 0107 — Weekly World Boss: server engine, schema & adaptive scaling (#223).
--
-- The communal weekly boss (owner model Hybrid D/C, ratified
-- 2026-12-01; content owner src/content/worldBoss.ts):
--   * 3–4 dedicated chassis rotating monthly + 2 weekly combat
--     modifiers seeded deterministically per ISO week (FNV-1a of
--     the week key) — both snapshotted onto the cycle row at
--     creation, so a week never changes its facts mid-flight.
--   * Adaptive Tier 1 HP = max(priorWeekParticipants, 8)
--     × max(priorWeekMedianAttemptDamage, coldStartFloor) × 4.5,
--     computed from the PRIOR week's contributions at cycle
--     creation; the floors keep a cold week sized for the minimum
--     viable crowd.
--   * Infinite Overkill Escalation Tiers: Tier N+1 opens at
--     round(Tier N HP × worldBossTierScalingFactor) inside the
--     same atomic attempt application — no late-week lockout.
--   * Payouts land once, at weekly settlement
--     (cc_settle_world_boss_week, exactly-once via the cycle's
--     settled_at stamp + per-user payout nonces): personal damage
--     milestones (the 60% leg) + communal tier-clear payments to
--     every contributor (the 40% leg). NEVER Legendary Cores —
--     cc_recycle_item stays the sole core mint.
--
-- Identity is JWT-only at the route; these functions are Chef-only
-- (execute revoked from public, the 0106 applier pattern): the
-- caller is the Chef, which derives the player from the verified
-- JWT and the attempt's damage from server records + the shared
-- boss simulator (the #207 pattern). No client-supplied damage,
-- loadout, or reward figure is ever read.

-- ---------------------------------------------------------------------
-- 1. State tables
-- ---------------------------------------------------------------------

create table if not exists public.world_boss_cycles (
  iso_week text primary key,
  chassis_id text not null,
  modifiers jsonb not null default '[]'::jsonb,
  current_tier integer not null default 1,
  tier_hp_max bigint not null,
  tier_hp_remaining bigint not null,
  tier1_hp bigint not null,
  tiers_cleared integer not null default 0,
  settled_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.world_boss_contributions (
  iso_week text not null,
  user_id uuid not null,
  total_damage bigint not null default 0,
  attempts_count integer not null default 0,
  highest_attempt bigint not null default 0,
  personal_tier_claimed integer not null default 0,
  primary key (iso_week, user_id)
);

create table if not exists public.world_boss_payouts (
  id bigint generated always as identity primary key,
  iso_week text not null,
  user_id uuid not null,
  kind text not null,
  milestone integer,
  credits bigint not null default 0,
  xp bigint not null default 0,
  cache_keys integer not null default 0,
  nonce text not null unique,
  paid_at timestamptz not null default now()
);

create index if not exists world_boss_contributions_user_idx
  on public.world_boss_contributions (user_id, iso_week desc);
create index if not exists world_boss_payouts_user_idx
  on public.world_boss_payouts (user_id, iso_week desc);

-- ---------------------------------------------------------------------
-- 2. Seeded definition tables — SQL twins of src/content/worldBoss.ts
--    (parity-pinned by src/test/worldBoss.test.ts; sort = TS order).
-- ---------------------------------------------------------------------

create table if not exists public.world_boss_chassis_definitions (
  id text primary key,
  sort integer not null,
  name text not null,
  element text not null,
  dps_base integer not null,
  shield_fraction numeric not null,
  armor_fraction numeric not null,
  resistances jsonb not null default '[]'::jsonb,
  weaknesses jsonb not null default '[]'::jsonb,
  art_key text not null
);

insert into public.world_boss_chassis_definitions
  (id, sort, name, element, dps_base, shield_fraction, armor_fraction, resistances, weaknesses, art_key)
values
  ('wb_foundry_leviathan', 0, 'Foundry Leviathan', 'Kinetic', 1150, 0.15, 0.65, '["Fire"]'::jsonb, '["Shock"]'::jsonb, 'world-boss-foundry-leviathan'),
  ('wb_void_choir', 1, 'The Void Choir', 'Void', 950, 0.70, 0.15, '["Void"]'::jsonb, '["Kinetic"]'::jsonb, 'world-boss-void-choir'),
  ('wb_thornmother', 2, 'Thornmother', 'Corrosive', 1050, 0.35, 0.35, '["Corrosive"]'::jsonb, '["Fire"]'::jsonb, 'world-boss-thornmother'),
  ('wb_storm_regent', 3, 'Storm Regent', 'Shock', 1250, 0.55, 0.25, '["Shock"]'::jsonb, '["Corrosive"]'::jsonb, 'world-boss-storm-regent')
on conflict (id) do update set
  sort = excluded.sort, name = excluded.name, element = excluded.element,
  dps_base = excluded.dps_base, shield_fraction = excluded.shield_fraction,
  armor_fraction = excluded.armor_fraction, resistances = excluded.resistances,
  weaknesses = excluded.weaknesses, art_key = excluded.art_key;

create table if not exists public.world_boss_modifier_definitions (
  id text primary key,
  sort integer not null,
  name text not null,
  boss_dps_mult numeric not null,
  attempt_damage_mult numeric not null,
  add_resistances jsonb not null default '[]'::jsonb,
  shield_fraction_delta numeric not null default 0,
  armor_fraction_delta numeric not null default 0
);

insert into public.world_boss_modifier_definitions
  (id, sort, name, boss_dps_mult, attempt_damage_mult, add_resistances, shield_fraction_delta, armor_fraction_delta)
values
  ('wb_mod_thermal_hardening', 0, 'Thermal Hardening', 1, 1, '["Fire"]'::jsonb, 0, 0),
  ('wb_mod_shield_overcharge', 1, 'Shield Overcharge', 1, 1, '[]'::jsonb, 0.15, 0),
  ('wb_mod_kinetic_swarm', 2, 'Kinetic Swarm', 1.15, 1, '[]'::jsonb, 0, 0),
  ('wb_mod_bleed_attrition', 3, 'Bleed Attrition', 1, 0.9, '[]'::jsonb, 0, 0),
  ('wb_mod_plated_hide', 4, 'Plated Hide', 1, 1, '[]'::jsonb, 0, 0.15),
  ('wb_mod_void_surge', 5, 'Void Surge', 1, 1, '["Void"]'::jsonb, 0, 0),
  ('wb_mod_glass_cannon', 6, 'Glass Cannon', 1.25, 1.1, '[]'::jsonb, 0, 0),
  ('wb_mod_corrosive_rain', 7, 'Corrosive Rain', 1, 1, '["Corrosive"]'::jsonb, 0, 0),
  ('wb_mod_cryo_core', 8, 'Cryo Core', 1, 1, '["Cryo"]'::jsonb, 0, 0),
  ('wb_mod_overclocked_servos', 9, 'Overclocked Servos', 1.1, 1.05, '[]'::jsonb, 0, 0)
on conflict (id) do update set
  sort = excluded.sort, name = excluded.name,
  boss_dps_mult = excluded.boss_dps_mult,
  attempt_damage_mult = excluded.attempt_damage_mult,
  add_resistances = excluded.add_resistances,
  shield_fraction_delta = excluded.shield_fraction_delta,
  armor_fraction_delta = excluded.armor_fraction_delta;

create table if not exists public.world_boss_milestone_definitions (
  milestone integer primary key,
  damage_fraction numeric not null,
  credits bigint not null,
  xp bigint not null,
  cache_keys integer not null
);

insert into public.world_boss_milestone_definitions
  (milestone, damage_fraction, credits, xp, cache_keys)
values
  (1, 0.01, 200, 100, 0),
  (2, 0.03, 400, 200, 0),
  (3, 0.06, 800, 400, 0),
  (4, 0.12, 1600, 800, 0),
  (5, 0.25, 3200, 1600, 1)
on conflict (milestone) do update set
  damage_fraction = excluded.damage_fraction, credits = excluded.credits,
  xp = excluded.xp, cache_keys = excluded.cache_keys;

-- ---------------------------------------------------------------------
-- 3. Deterministic rotation + adaptive HP helpers (TS twins in
--    src/content/worldBoss.ts — fnv1a / modifiersForWeek /
--    chassisForWeek / tier1HpFor).
-- ---------------------------------------------------------------------

create or replace function public.cc_world_boss_week_key(_ts timestamptz)
returns text
language sql
immutable
as $$
  select to_char(date_trunc('week', _ts at time zone 'UTC'), 'YYYY-MM-DD');
$$;

create or replace function public.cc_world_boss_fnv1a(_input text)
returns bigint
language plpgsql
immutable
as $$
declare
  v_hash bigint := 2166136261;
  v_byte integer;
begin
  for v_byte in select get_byte(_input::bytea, i)
                  from generate_series(0, octet_length(_input::bytea) - 1) as i
  loop
    v_hash := ((v_hash # v_byte::bigint) * 16777619) & 4294967295;
  end loop;
  return v_hash;
end;
$$;

create or replace function public.cc_world_boss_chassis_for(_week text)
returns text
language plpgsql
stable
as $$
declare
  v_monday date := _week::date;
  v_count integer;
  v_index integer;
  v_id text;
begin
  select count(*) into v_count from public.world_boss_chassis_definitions;
  if v_count = 0 then return null; end if;
  v_index := ((extract(year from v_monday)::integer * 12
    + extract(month from v_monday)::integer - 1) % v_count);
  select id into v_id from public.world_boss_chassis_definitions
   order by sort limit 1 offset v_index;
  return v_id;
end;
$$;

create or replace function public.cc_world_boss_modifiers_for(_week text)
returns jsonb
language plpgsql
stable
as $$
declare
  v_count integer;
  v_pick1 integer;
  v_pick2 integer;
  v_id1 text;
  v_id2 text;
begin
  select count(*) into v_count from public.world_boss_modifier_definitions;
  if v_count = 0 then return '[]'::jsonb; end if;
  v_pick1 := (public.cc_world_boss_fnv1a('world-boss-modifiers:' || _week) % v_count)::integer;
  v_pick2 := (public.cc_world_boss_fnv1a('world-boss-modifiers:' || _week || ':2') % v_count)::integer;
  if v_pick2 = v_pick1 then v_pick2 := (v_pick2 + 1) % v_count; end if;
  select id into v_id1 from public.world_boss_modifier_definitions
   order by sort limit 1 offset v_pick1;
  select id into v_id2 from public.world_boss_modifier_definitions
   order by sort limit 1 offset v_pick2;
  return jsonb_build_array(v_id1, v_id2);
end;
$$;

-- Adaptive Tier 1 HP from the PRIOR week's contributions:
--   max(participants, minParticipants lever)
--     × max(median per-player average attempt damage, coldStart lever)
--     × tier1HpFactor lever
create or replace function public.cc_world_boss_tier1_hp(_week text)
returns bigint
language plpgsql
stable
as $$
declare
  v_prior_week text := to_char(_week::date - 7, 'YYYY-MM-DD');
  v_participants integer;
  v_median numeric;
  v_min_participants integer := greatest(1, least(100,
    round(public.cc_economy_config_number('worldBossMinParticipants', 8))::integer));
  v_cold_median bigint := greatest(1000, least(1000000,
    round(public.cc_economy_config_number('worldBossColdStartMedianDamage', 40000))::bigint));
  v_factor numeric := greatest(1, least(10,
    public.cc_economy_config_number('worldBossTier1HpFactor', 4.5)));
begin
  select count(*),
         percentile_cont(0.5) within group (
           order by total_damage::numeric / nullif(attempts_count, 0))
    into v_participants, v_median
    from public.world_boss_contributions
   where iso_week = v_prior_week and attempts_count > 0;
  return greatest(1, round(
    greatest(coalesce(v_participants, 0), v_min_participants)
    * greatest(coalesce(v_median, 0), v_cold_median)
    * v_factor
  ))::bigint;
end;
$$;

-- Materialize the cycle row for a week (idempotent): chassis,
-- modifiers, and Tier 1 HP snapshot at creation and never move.
create or replace function public.cc_world_boss_ensure_cycle(_week text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.world_boss_cycles%rowtype;
  v_tier1 bigint;
begin
  select * into v_row from public.world_boss_cycles where iso_week = _week;
  if found then return to_jsonb(v_row); end if;
  v_tier1 := public.cc_world_boss_tier1_hp(_week);
  insert into public.world_boss_cycles
    (iso_week, chassis_id, modifiers, current_tier, tier_hp_max, tier_hp_remaining, tier1_hp)
  values
    (_week, public.cc_world_boss_chassis_for(_week),
     public.cc_world_boss_modifiers_for(_week), 1, v_tier1, v_tier1, v_tier1)
  on conflict (iso_week) do nothing
  returning * into v_row;
  if not found then
    select * into v_row from public.world_boss_cycles where iso_week = _week;
  end if;
  return to_jsonb(v_row);
end;
$$;

revoke execute on function public.cc_world_boss_ensure_cycle(text) from public;

-- ---------------------------------------------------------------------
-- 4. cc_apply_world_boss_attempt — the atomic attempt application.
--    The Chef route derives the player (JWT) and the damage (server
--    records + the shared boss simulator); this applier owns the
--    pool: daily-cap enforcement, the shared HP burn, Overkill tier
--    escalation, and the contribution record — all under the cycle
--    row lock, so concurrent attempts serialize and a tier can
--    never be double-cleared or skipped. Nonce-idempotent through
--    the verified-action ledger: a replay returns the stored
--    result and applies nothing.
-- ---------------------------------------------------------------------

create or replace function public.cc_apply_world_boss_attempt(
  _player_id uuid,
  _nonce text,
  _damage bigint,
  _facts jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.profiles%rowtype;
  prior jsonb;
  v_week text := public.cc_world_boss_week_key(now());
  v_cap integer := greatest(1, least(100,
    round(public.cc_economy_config_number('worldBossDailyAttemptCap', 10))::integer));
  v_scaling numeric := greatest(1.1, least(3,
    public.cc_economy_config_number('worldBossTierScalingFactor', 1.6)));
  v_today_attempts integer;
  v_cycle public.world_boss_cycles%rowtype;
  v_contrib public.world_boss_contributions%rowtype;
  v_damage bigint := least(greatest(coalesce(_damage, 0), 0), 1000000000000);
  v_left bigint;
  v_cleared integer := 0;
  result jsonb;
begin
  if v_damage <= 0 then
    raise exception 'world_boss_invalid_damage: Attempt damage must be positive';
  end if;

  select * into p from public.profiles where id = _player_id for update;
  if not found then raise exception 'Profile not found'; end if;

  select vl.result_payload into prior
    from public.verified_action_ledger vl
   where vl.user_id = _player_id
     and vl.action_type = 'cc_apply_world_boss_attempt'
     and vl.idempotency_key = _nonce;
  if prior is not null then
    return prior || jsonb_build_object('idempotent_replay', true);
  end if;

  select count(*) into v_today_attempts
    from public.verified_action_ledger vl
   where vl.user_id = _player_id
     and vl.action_type = 'cc_apply_world_boss_attempt'
     and vl.created_at >= date_trunc('day', now() at time zone 'UTC')
     and vl.created_at < date_trunc('day', now() at time zone 'UTC') + interval '1 day';
  if v_today_attempts >= v_cap then
    raise exception 'world_boss_daily_cap: Daily world boss attempt cap reached (% attempts)', v_cap
      using errcode = 'P0001';
  end if;

  perform public.cc_world_boss_ensure_cycle(v_week);
  select * into v_cycle from public.world_boss_cycles
   where iso_week = v_week for update;
  if v_cycle.settled_at is not null then
    raise exception 'world_boss_week_settled: The current week is already settled'
      using errcode = 'P0001';
  end if;

  insert into public.world_boss_contributions (iso_week, user_id)
  values (v_week, _player_id)
  on conflict (iso_week, user_id) do nothing;
  select * into v_contrib from public.world_boss_contributions
   where iso_week = v_week and user_id = _player_id for update;

  -- Burn the shared pool, escalating Overkill tiers in-line: an
  -- attempt that clears a tier keeps burning into the next, so a
  -- strong hit is never truncated at a tier boundary.
  v_left := v_damage;
  while v_left > 0 loop
    if v_left < v_cycle.tier_hp_remaining then
      v_cycle.tier_hp_remaining := v_cycle.tier_hp_remaining - v_left;
      v_left := 0;
    else
      v_left := v_left - v_cycle.tier_hp_remaining;
      v_cleared := v_cleared + 1;
      v_cycle.current_tier := v_cycle.current_tier + 1;
      v_cycle.tier_hp_max := greatest(v_cycle.tier_hp_max + 1,
        round(v_cycle.tier_hp_max * v_scaling)::bigint);
      v_cycle.tier_hp_remaining := v_cycle.tier_hp_max;
      if v_cleared > 1000 then
        raise exception 'world_boss_escalation_overflow: Attempt cleared too many tiers';
      end if;
    end if;
  end loop;
  v_cycle.tiers_cleared := v_cycle.tiers_cleared + v_cleared;

  update public.world_boss_cycles
     set current_tier = v_cycle.current_tier,
         tier_hp_max = v_cycle.tier_hp_max,
         tier_hp_remaining = v_cycle.tier_hp_remaining,
         tiers_cleared = v_cycle.tiers_cleared
   where iso_week = v_week;

  update public.world_boss_contributions
     set total_damage = total_damage + v_damage,
         attempts_count = attempts_count + 1,
         highest_attempt = greatest(highest_attempt, v_damage)
   where iso_week = v_week and user_id = _player_id
   returning * into v_contrib;

  result := jsonb_build_object(
    'iso_week', v_week,
    'chassis_id', v_cycle.chassis_id,
    'damage', v_damage,
    'tiers_cleared', v_cleared,
    'current_tier', v_cycle.current_tier,
    'tier_hp_max', v_cycle.tier_hp_max,
    'tier_hp_remaining', v_cycle.tier_hp_remaining,
    'tiers_cleared_total', v_cycle.tiers_cleared,
    'contribution', jsonb_build_object(
      'total_damage', v_contrib.total_damage,
      'attempts_count', v_contrib.attempts_count,
      'highest_attempt', v_contrib.highest_attempt
    ),
    'idempotent_replay', false
  );

  insert into public.verified_action_ledger
    (user_id, action_type, idempotency_key, request_payload, result_payload)
  values (_player_id, 'cc_apply_world_boss_attempt', _nonce,
          coalesce(_facts, '{}'::jsonb), result);

  return result;
end;
$$;

revoke execute on function public.cc_apply_world_boss_attempt(uuid, text, bigint, jsonb) from public;

-- ---------------------------------------------------------------------
-- 5. cc_settle_world_boss_week — the exactly-once weekly payout.
--    Exactly-once is a property of the schema, not of careful
--    coding (the 0035 leaderboard rule): the cycle's settled_at
--    stamp is written in the same transaction that pays, every
--    payment carries a unique nonce in world_boss_payouts, and
--    every payment writes a cc_settle_world_boss_week ledger row —
--    the economy meter's attribution source
--    (credits_minted_world_boss). A replay returns the stored
--    summary and pays nothing. The payout math is the SQL twin of
--    planWorldBossPayouts in src/content/worldBoss.ts over the
--    seeded milestone table; tests pin both to the same fixtures.
-- ---------------------------------------------------------------------

create or replace function public.cc_settle_world_boss_week(
  _week text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cycle public.world_boss_cycles%rowtype;
  v_scalar numeric := greatest(0, least(3,
    public.cc_economy_config_number('worldBossRewardScalar', 1)));
  v_key_cap integer := greatest(0, least(10,
    round(public.cc_economy_config_number('worldBossWeeklyKeyCap', 3))::integer));
  v_communal_keys integer;
  v_communal_credits bigint;
  v_communal_xp bigint;
  c record;
  m record;
  v_milestone integer;
  v_personal_credits bigint;
  v_personal_xp bigint;
  v_personal_keys integer;
  v_total_credits bigint;
  v_total_xp bigint;
  v_total_keys integer;
  xp_state jsonb;
  v_paid_users integer := 0;
  v_credits_paid bigint := 0;
  v_xp_paid bigint := 0;
  v_keys_paid integer := 0;
begin
  select * into v_cycle from public.world_boss_cycles
   where iso_week = _week for update;
  if not found then
    return jsonb_build_object('settled', false, 'reason', 'no_cycle', 'iso_week', _week);
  end if;
  if v_cycle.settled_at is not null then
    select count(distinct user_id), coalesce(sum(credits), 0),
           coalesce(sum(xp), 0), coalesce(sum(cache_keys), 0)
      into v_paid_users, v_credits_paid, v_xp_paid, v_keys_paid
      from public.world_boss_payouts where iso_week = _week;
    return jsonb_build_object(
      'settled', true, 'already_settled', true, 'iso_week', _week,
      'tiers_cleared', v_cycle.tiers_cleared,
      'participants_paid', v_paid_users,
      'credits_paid', v_credits_paid, 'xp_paid', v_xp_paid,
      'cache_keys_paid', v_keys_paid);
  end if;

  v_communal_keys := least(v_key_cap, floor(v_cycle.tiers_cleared / 3)::integer);
  v_communal_credits := round(300 * v_cycle.tiers_cleared * v_scalar)::bigint;
  v_communal_xp := round(150 * v_cycle.tiers_cleared * v_scalar)::bigint;

  for c in
    select * from public.world_boss_contributions
     where iso_week = _week and attempts_count > 0 and total_damage > 0
     order by user_id
  loop
    select coalesce(max(milestone), 0) into v_milestone
      from public.world_boss_milestone_definitions
     where c.total_damage >= floor(damage_fraction * greatest(1, v_cycle.tier1_hp));
    select coalesce(sum(credits), 0), coalesce(sum(xp), 0), coalesce(sum(cache_keys), 0)
      into v_personal_credits, v_personal_xp, v_personal_keys
      from public.world_boss_milestone_definitions
     where milestone <= v_milestone;
    v_personal_credits := round(v_personal_credits * v_scalar)::bigint;
    v_personal_xp := round(v_personal_xp * v_scalar)::bigint;

    v_total_credits := v_personal_credits + v_communal_credits;
    v_total_xp := v_personal_xp + v_communal_xp;
    v_total_keys := v_personal_keys + v_communal_keys;

    if v_milestone > 0 then
      insert into public.world_boss_payouts
        (iso_week, user_id, kind, milestone, credits, xp, cache_keys, nonce)
      values (_week, c.user_id, 'personal', v_milestone,
              v_personal_credits, v_personal_xp, v_personal_keys,
              'world-boss-payout:' || _week || ':' || c.user_id::text || ':personal')
      on conflict (nonce) do nothing;
    end if;
    if v_cycle.tiers_cleared > 0 or v_communal_keys > 0 then
      insert into public.world_boss_payouts
        (iso_week, user_id, kind, milestone, credits, xp, cache_keys, nonce)
      values (_week, c.user_id, 'communal', null,
              v_communal_credits, v_communal_xp, v_communal_keys,
              'world-boss-payout:' || _week || ':' || c.user_id::text || ':communal')
      on conflict (nonce) do nothing;
    end if;

    if v_total_credits > 0 or v_total_xp > 0 or v_total_keys > 0 then
      select * into m from public.profiles where id = c.user_id for update;
      if found then
        xp_state := public.cc_apply_xp(m.player_level, m.player_xp, v_total_xp);
        update public.profiles
           set credits = credits + v_total_credits,
               cache_tokens = cache_tokens + v_total_keys,
               player_level = (xp_state ->> 'player_level')::integer,
               player_xp = (xp_state ->> 'player_xp')::bigint
         where id = c.user_id;
      end if;
    end if;

    update public.world_boss_contributions
       set personal_tier_claimed = v_milestone
     where iso_week = _week and user_id = c.user_id;

    insert into public.verified_action_ledger
      (user_id, action_type, idempotency_key, request_payload, result_payload)
    values (c.user_id, 'cc_settle_world_boss_week',
            'world-boss-settle:' || _week || ':' || c.user_id::text,
            '{}'::jsonb,
            jsonb_build_object(
              'iso_week', _week,
              'credits_awarded', v_total_credits,
              'xp_awarded', v_total_xp,
              'cache_keys_awarded', v_total_keys,
              'personal_milestone', v_milestone,
              'tiers_cleared', v_cycle.tiers_cleared))
    on conflict do nothing;

    v_paid_users := v_paid_users + 1;
    v_credits_paid := v_credits_paid + v_total_credits;
    v_xp_paid := v_xp_paid + v_total_xp;
    v_keys_paid := v_keys_paid + v_total_keys;
  end loop;

  update public.world_boss_cycles
     set settled_at = now()
   where iso_week = _week;

  return jsonb_build_object(
    'settled', true, 'already_settled', false, 'iso_week', _week,
    'tiers_cleared', v_cycle.tiers_cleared,
    'participants_paid', v_paid_users,
    'credits_paid', v_credits_paid, 'xp_paid', v_xp_paid,
    'cache_keys_paid', v_keys_paid);
end;
$$;

revoke execute on function public.cc_settle_world_boss_week(text) from public;

-- ---------------------------------------------------------------------
-- 6. Economy meters (docs/ECONOMY.md): three new economy_metrics
--    columns + cc_compute_economy_metrics restated from
--    0104_audit_hardening.sql with the world boss folds —
--    credits_minted_world_boss (folds into credits_minted_total),
--    world_boss_attempts, world_boss_tiers_cleared.
-- ---------------------------------------------------------------------

alter table public.economy_metrics
  add column if not exists credits_minted_world_boss bigint not null default 0,
  add column if not exists world_boss_attempts bigint not null default 0,
  add column if not exists world_boss_tiers_cleared bigint not null default 0;

create or replace function public.cc_compute_economy_metrics(_day date)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_start timestamptz := (_day::timestamp) at time zone 'UTC';
  v_end timestamptz := ((_day + 1)::timestamp) at time zone 'UTC';
  m record;
  v_minted_total bigint;
  v_destroyed_total bigint;
  v_scrap_minted_total bigint;
  v_scrap_destroyed_total bigint;
  v_scrap_destroyed_crafting bigint;
  cj record;
  rj record;
  sj record;
  er record;
  sd record;
begin
  select
    -- Mints -----------------------------------------------------------------
    coalesce(sum((result_payload -> 'rewards' ->> 'credits_awarded')::bigint)
      filter (where action_type = 'cc_apply_chef_rewards'), 0) as minted_roaming,
    coalesce(sum(
      case when coalesce((result_payload -> 'attempt' ->> 'victory')::boolean, false)
        then coalesce((result_payload -> 'attempt' ->> 'creditsGained')::bigint, 0)
           + coalesce((result_payload ->> 'entry_fee')::bigint, 0)
        else 0 end)
      filter (where action_type = 'cc_apply_boss_attempt'), 0) as minted_boss,
    coalesce(sum((result_payload -> 'rewards' ->> 'credits_awarded')::bigint)
      filter (where action_type = 'cc_settle_offline_roaming'), 0) as minted_offline,
    (coalesce(sum((result_payload -> 'rewards' ->> 'credits')::bigint)
        filter (where action_type = 'cc_idle_claim'), 0)
     + coalesce(sum((result_payload -> 'rewards' ->> 'credits_awarded')::bigint)
        filter (where action_type = 'cc_claim_roaming_rewards'), 0)
     + 5000 * count(*) filter (where action_type = 'cc_initial_bundle')
     + coalesce(sum((result_payload -> 'market_fee' ->> 'cache_rank_proceeds_bonus')::bigint)
        filter (where action_type = 'cc_accept_listing'), 0)
    ) as minted_other,
    -- Sinks -----------------------------------------------------------------
    coalesce(sum((result_payload -> 'market_fee' ->> 'fee_credits')::bigint)
      filter (where action_type = 'cc_accept_listing'), 0) as destroyed_market_fees,
    coalesce(sum((result_payload ->> 'total_price')::bigint)
      filter (where action_type = 'cc_vendor_buy'), 0) as destroyed_vendor,
    coalesce(sum((result_payload ->> 'creditsCharged')::bigint)
      filter (where action_type = 'cc_resurrect'), 0) as destroyed_resurrection,
    coalesce(sum((result_payload ->> 'total_price')::bigint)
      filter (where action_type = 'cc_retrain'), 0) as destroyed_respec,
    coalesce(sum((result_payload ->> 'entry_fee')::bigint)
      filter (where action_type = 'cc_apply_boss_attempt'), 0) as destroyed_boss_entry_fees,
    coalesce(sum(greatest(0,
        coalesce((result_payload -> 'attempt' ->> 'creditsLost')::bigint, 0)
        - coalesce((result_payload ->> 'entry_fee')::bigint, 0)))
      filter (where action_type = 'cc_apply_boss_attempt'
        and not coalesce((result_payload -> 'attempt' ->> 'victory')::boolean, false)),
      0) as destroyed_boss_death_fees,
    -- Market ----------------------------------------------------------------
    count(*) filter (where action_type = 'cc_market_create') as market_listings_created,
    count(*) filter (where action_type = 'cc_accept_listing') as market_sales,
    coalesce(sum((result_payload -> 'listing' ->> 'price_credits')::bigint)
      filter (where action_type = 'cc_accept_listing'), 0) as market_volume,
    -- Crafted market sales (0024) -------------------------------------------
    count(*) filter (where action_type = 'cc_accept_listing'
      and (result_payload -> 'listing' ->> 'batch_origin' = 'crafted'
        or result_payload -> 'item' -> 'payload' ->> 'origin' = 'crafted')) as crafted_sales,
    coalesce(sum((result_payload -> 'listing' ->> 'price_credits')::bigint)
      filter (where action_type = 'cc_accept_listing'
        and (result_payload -> 'listing' ->> 'batch_origin' = 'crafted'
          or result_payload -> 'item' -> 'payload' ->> 'origin' = 'crafted')), 0) as crafted_volume,
    -- Cache -----------------------------------------------------------------
    count(*) filter (where action_type = 'cc_claim_rewarded_cache_key') as cache_keys_from_ads,
    count(*) filter (where action_type = 'cc_make_item' and coalesce(result_payload ->> 'payment', 'key') = 'free') as cache_boxes_opened_free,
    count(*) filter (where action_type = 'cc_make_item' and coalesce(result_payload ->> 'payment', 'key') = 'ad') as cache_boxes_opened_ad,
    count(*) filter (where action_type = 'cc_make_item' and coalesce(result_payload ->> 'payment', 'key') = 'key') as cache_boxes_opened_key,
    coalesce(sum((result_payload ->> 'cache_keys_awarded')::bigint)
      filter (where action_type = 'cc_leaderboard_settlement'), 0) as cache_keys_from_leaderboards,
    count(*) filter (where action_type = 'cc_make_item') as cache_opens,
    coalesce(sum((result_payload -> 'rewards' ->> 'cache_fragments_awarded')::bigint)
      filter (where action_type in ('cc_apply_chef_rewards', 'cc_settle_offline_roaming', 'cc_claim_roaming_rewards')), 0) as cache_fragments_awarded,
    -- 0082: whole cache keys paid by roaming/offline claims (the
    -- fragment fold above freezes as history — new claim payloads
    -- carry cache_keys_awarded, never cache_fragments_awarded).
    coalesce(sum((result_payload -> 'rewards' ->> 'cache_keys_awarded')::bigint)
      filter (where action_type in ('cc_apply_chef_rewards', 'cc_settle_offline_roaming', 'cc_claim_roaming_rewards')), 0) as cache_keys_from_roaming,
    -- Legendary salvage + cores (0026): destroyed legendaries are a
    -- LEDGER fact (the recycle result carries the consumed item) —
    -- distinct from legendaries_minted_by_source above, which counts
    -- item_instances at creation. No double counting: creation and
    -- destruction are separate meters by design.
    count(*) filter (where action_type = 'cc_recycle_item'
      and result_payload -> 'item' ->> 'rarity' = 'Legendary') as legendaries_salvaged,
    coalesce(sum((result_payload ->> 'cores_award')::bigint)
      filter (where action_type = 'cc_recycle_item'), 0) as legendary_cores_minted,
    -- Cache Rank (0031): token meters — counted from the grant /
    -- spend ledger payloads (tokens are not credits; these never
    -- enter the minted/destroyed credit totals).
    coalesce(sum((result_payload ->> 'tokens_granted')::bigint)
      filter (where action_type = 'cc_cache_rank_grant'), 0) as cache_rank_tokens_granted,
    coalesce(sum((result_payload ->> 'cost')::bigint)
      filter (where action_type = 'cc_cache_rank_spend'), 0) as cache_rank_tokens_spent,
    (coalesce(sum((result_payload -> 'job' ->> 'escrow_cores')::bigint)
        filter (where action_type = 'cc_enqueue_craft_job'), 0)
     - coalesce(sum((result_payload ->> 'cores_refunded')::bigint)
        filter (where action_type = 'cc_cancel_craft_job'), 0)
     -- Reforge (0027): cores destroyed outright extend the spent
     -- meter — each destroyed core is counted exactly once, here;
     -- the dedicated column below breaks the reforge share out.
     + coalesce(sum((result_payload ->> 'cores_charged')::bigint)
        filter (where action_type = 'cc_reforge_item'), 0)) as legendary_cores_spent,
    -- Reforge meters (0027): completions, scrap destroyed, cores
    -- destroyed — all ledger facts from cc_reforge_item results.
    count(*) filter (where action_type = 'cc_reforge_item') as reforges_completed,
    coalesce(sum((result_payload ->> 'scrap_charged')::bigint)
      filter (where action_type = 'cc_reforge_item'), 0) as scrap_destroyed_reforge,
    coalesce(sum((result_payload ->> 'cores_charged')::bigint)
      filter (where action_type = 'cc_reforge_item'), 0) as legendary_cores_destroyed_reforge,
    -- Endless meters (0028): runs, encounters, fees, payouts — all
    -- ledger facts from the three endless appliers' result payloads.
    -- Run-end payouts appear on cc_end_endless_run (bank), on
    -- cc_apply_endless_encounter (death / depth-cap bank), and as
    -- abandoned_settlement inside cc_start_endless_run.
    count(*) filter (where action_type = 'cc_start_endless_run') as endless_runs_started,
    (count(*) filter (where action_type = 'cc_end_endless_run'
        and coalesce((result_payload ->> 'ended')::boolean, false))
     + count(*) filter (where action_type = 'cc_apply_endless_encounter'
        and result_payload ->> 'run_status' in ('died', 'banked'))
     + count(*) filter (where action_type = 'cc_start_endless_run'
        and result_payload -> 'abandoned_settlement' is not null
        and result_payload -> 'abandoned_settlement' <> 'null'::jsonb)) as endless_runs_ended,
    count(*) filter (where action_type = 'cc_apply_endless_encounter'
      and coalesce((result_payload ->> 'victory')::boolean, false)) as endless_encounters_cleared,
    coalesce(sum((result_payload ->> 'entry_fee')::bigint)
      filter (where action_type = 'cc_start_endless_run'), 0) as endless_fees_destroyed,
    (coalesce(sum((result_payload -> 'payout' ->> 'credits')::bigint)
        filter (where action_type in ('cc_end_endless_run', 'cc_apply_endless_encounter')), 0)
     + coalesce(sum((result_payload -> 'abandoned_settlement' -> 'payout' ->> 'credits')::bigint)
        filter (where action_type = 'cc_start_endless_run'), 0)) as endless_credits_paid,
    (coalesce(sum((result_payload -> 'payout' ->> 'xp')::bigint)
        filter (where action_type in ('cc_end_endless_run', 'cc_apply_endless_encounter')), 0)
     + coalesce(sum((result_payload -> 'abandoned_settlement' -> 'payout' ->> 'xp')::bigint)
        filter (where action_type = 'cc_start_endless_run'), 0)) as endless_xp_paid,
    -- Action skill fires (0030): counted from the appliers' recorded
    -- action_skill blocks; the workshop fire's own ledger rows are
    -- Fixer fires. Firing moves no currency — these are pure counts.
    count(*) filter (where action_type in ('cc_apply_boss_attempt', 'cc_apply_endless_encounter')
      and coalesce((result_payload -> 'action_skill' ->> 'fired')::boolean, false)
      and result_payload -> 'action_skill' ->> 'tree' = 'Gunslinger') as action_skill_fires_gunslinger,
    count(*) filter (where action_type in ('cc_apply_boss_attempt', 'cc_apply_endless_encounter')
      and coalesce((result_payload -> 'action_skill' ->> 'fired')::boolean, false)
      and result_payload -> 'action_skill' ->> 'tree' = 'Demolition') as action_skill_fires_demolition,
    count(*) filter (where action_type in ('cc_apply_boss_attempt', 'cc_apply_endless_encounter')
      and coalesce((result_payload -> 'action_skill' ->> 'fired')::boolean, false)
      and result_payload -> 'action_skill' ->> 'tree' = 'Scavenger') as action_skill_fires_scavenger,
    (count(*) filter (where action_type in ('cc_apply_boss_attempt', 'cc_apply_endless_encounter')
        and coalesce((result_payload -> 'action_skill' ->> 'fired')::boolean, false)
        and result_payload -> 'action_skill' ->> 'tree' = 'Fixer')
     + count(*) filter (where action_type = 'cc_fire_overclock_workshop')) as action_skill_fires_fixer,
    -- Dispatch meters (0032): foot + courier settle payouts — real
    -- mints from the cc_dispatch_settle ledger payloads (recalls
    -- included: a pro-rata payout is still a payout). The courier
    -- column is the premium family's breakout of the same fold.
    coalesce(sum((result_payload -> 'payout' ->> 'credits')::bigint)
      filter (where action_type = 'cc_dispatch_settle'
        and result_payload ->> 'family' = 'foot'), 0) as minted_dispatch,
    coalesce(sum((result_payload -> 'payout' ->> 'credits')::bigint)
      filter (where action_type = 'cc_dispatch_settle'
        and result_payload ->> 'family' = 'courier'), 0) as minted_courier,
    -- Dispatch reroll sink (0068): credits burned re-dealing the
    -- board — its own breakout, folded into the destroyed total
    -- below (contracts/dispatch family).
    coalesce(sum((result_payload ->> 'credits_charged')::bigint)
      filter (where action_type = 'cc_reroll_dispatch_board'), 0) as destroyed_dispatch_rerolls,
    -- Scrap meters (0071, brief S4.4 + S6): the engine material's
    -- faucets, folded from the same ledger payloads as the credit
    -- meters. Salvage counts every application of the salvage rate
    -- to an item: manual recycles (single + batch scrap_award) and
    -- the boss Second Opinion auto-scrap (the attempt's top-level
    -- scrap_awarded, credited through the attempt's scrap delta).
    (coalesce(sum((result_payload ->> 'scrap_award')::bigint)
        filter (where action_type = 'cc_recycle_item'), 0)
     + coalesce(sum((result_payload ->> 'scrap_awarded')::bigint)
        filter (where action_type = 'cc_apply_boss_attempt'), 0)) as scrap_minted_salvage,
    -- Roaming folds the trickle wherever it is paid: live claims,
    -- offline settlement (the same trickle paid in arrears), and
    -- the retired legacy claim rows the credit fold still reads.
    coalesce(sum((result_payload -> 'rewards' ->> 'scrap_awarded')::bigint)
      filter (where action_type in ('cc_apply_chef_rewards', 'cc_settle_offline_roaming', 'cc_claim_roaming_rewards')), 0) as scrap_minted_roaming,
    coalesce(sum((result_payload -> 'payout' ->> 'scrap')::bigint)
      filter (where action_type = 'cc_dispatch_settle'), 0) as scrap_minted_dispatch,
    (coalesce(sum((result_payload -> 'payout' ->> 'scrap')::bigint)
        filter (where action_type in ('cc_end_endless_run', 'cc_apply_endless_encounter')), 0)
     + coalesce(sum((result_payload -> 'abandoned_settlement' -> 'payout' ->> 'scrap')::bigint)
        filter (where action_type = 'cc_start_endless_run'), 0)) as scrap_minted_endless,
    -- The starter bundle's +500 Scrap (0069): the bundle result
    -- carries no scrap field, so the fold counts grants x the
    -- shipped grant, exactly as minted_other counts 5000 x grants
    -- for the bundle's credits.
    500 * count(*) filter (where action_type = 'cc_initial_bundle') as scrap_minted_bundle,
    coalesce(sum((result_payload ->> 'passes_completed')::bigint)
      filter (where action_type = 'cc_apply_extraction'), 0) as extraction_passes,
    coalesce(sum((result_payload ->> 'xp_awarded')::bigint)
      filter (where action_type = 'cc_apply_extraction'), 0) as extraction_xp,
    -- Login streak (0036): the day's cc_login_streak_claim grants.
    -- Credits are a real faucet and fold into the minted total
    -- below; fragments and keys are metered as their own sources,
    -- distinct from roaming fragments, leaderboard keys, and
    -- ad-lane key issuance.
    coalesce(sum((result_payload ->> 'credits_awarded')::bigint)
      filter (where action_type = 'cc_login_streak_claim'), 0) as minted_login_streak,
    coalesce(sum((result_payload ->> 'fragments_awarded')::bigint)
      filter (where action_type = 'cc_login_streak_claim'), 0) as fragments_login_streak,
    coalesce(sum((result_payload ->> 'cache_keys_awarded')::bigint)
      filter (where action_type = 'cc_login_streak_claim'), 0) as keys_login_streak,
    -- Research (0038): enrollments, completions, and the enrollment
    -- fees destroyed at enroll (ledger facts; the destroyed fold
    -- joins credits_destroyed_total below — Research is the sink).
    count(*) filter (where action_type = 'cc_enroll_research') as research_started,
    count(*) filter (where action_type = 'cc_research_complete') as research_completed,
    coalesce(sum((result_payload ->> 'cost_credits')::bigint)
      filter (where action_type = 'cc_enroll_research'), 0) as research_destroyed,
    -- Contracts board (0042): claim/set-bonus mints, reroll
    -- scrap destroyed, keys awarded, expired-unclaimed count
    -- (ledger + instance facts; minted joins minted_total).
      coalesce(sum((result_payload ->> 'credits_awarded')::bigint)
        filter (where action_type in ('cc_claim_contract_reward', 'cc_claim_contract_set_bonus')), 0) as minted_contracts,
    coalesce(sum((result_payload ->> 'credits_awarded')::bigint)
      filter (where action_type = 'cc_settle_world_boss_week'), 0) as minted_world_boss,
    count(*) filter (where action_type = 'cc_apply_world_boss_attempt') as world_boss_attempts,
    coalesce(sum((result_payload ->> 'tiers_cleared')::bigint)
      filter (where action_type = 'cc_apply_world_boss_attempt'), 0) as world_boss_tiers_cleared,
      coalesce(count(*)
        filter (where action_type = 'cc_claim_contract_reward'), 0) as contracts_claimed,
      coalesce(count(*)
        filter (where action_type = 'cc_reroll_contract'), 0) as contract_rerolls,
      coalesce(sum((result_payload ->> 'scrap_charged')::bigint)
        filter (where action_type = 'cc_reroll_contract'), 0) as scrap_destroyed_contract_rerolls,
      coalesce(sum((result_payload ->> 'cache_keys_awarded')::bigint)
        filter (where action_type = 'cc_claim_contract_set_bonus'), 0) as contract_keys_awarded,
      (select count(*) from public.contract_instances ci
        where ci.status = 'active'
          and ((ci.period_kind = 'daily' and ci.period_key = (_day - 1)::text)
            or (ci.period_kind = 'weekly' and ci.period_key = (_day - 7)::text))) as contracts_expired_unclaimed,
    -- Manufacturer Standing (0043): turn-in points by manufacturer,
    -- rank-ups by manufacturer, tribute + desk purchases destroyed,
    -- orders fulfilled — all from the day's standing ledger rows.
    -- Turned-in legendaries deliberately do NOT join
    -- legendaries_salvaged (that meter is cc_recycle_item only): a
    -- turn-in mints no cores and pays no scrap.
    (select coalesce(jsonb_object_agg(manufacturer, points), '{}'::jsonb)
       from (select l2.result_payload ->> 'manufacturer' as manufacturer,
                    sum((l2.result_payload ->> 'standing_awarded')::bigint) as points
               from public.verified_action_ledger l2
              where l2.action_type = 'cc_turn_in_item'
                and l2.created_at >= v_start and l2.created_at < v_end
                and l2.result_payload ->> 'manufacturer' is not null
              group by 1) t) as standing_turn_in_points,
    count(*) filter (where action_type = 'cc_turn_in_item') as standing_turn_ins,
    count(*) filter (where action_type = 'cc_rank_up_manufacturer'
      and result_payload ->> 'tribute_item_id' is not null) as standing_tribute_items,
    coalesce(sum((result_payload ->> 'tribute_credits')::bigint)
      filter (where action_type = 'cc_rank_up_manufacturer'), 0) as standing_tribute_destroyed,
    coalesce(sum((result_payload ->> 'total_price')::bigint)
      filter (where action_type in ('cc_standing_buy', 'cc_standing_order_weapon')), 0) as standing_purchases_destroyed,
    (select coalesce(jsonb_object_agg(manufacturer, rank_ups), '{}'::jsonb)
       from (select l3.result_payload ->> 'manufacturer' as manufacturer,
                    count(*)::bigint as rank_ups
               from public.verified_action_ledger l3
              where l3.action_type = 'cc_rank_up_manufacturer'
                and l3.created_at >= v_start and l3.created_at < v_end
                and l3.result_payload ->> 'manufacturer' is not null
              group by 1) t) as standing_rank_ups,
    count(*) filter (where action_type = 'cc_standing_order_weapon') as standing_orders
  into m
  from public.verified_action_ledger
  where created_at >= v_start and created_at < v_end;

  -- Craft job meters (0024): jobs_completed is a job-level fact
  -- (status + completed_at); units / XP / refined output are counted
  -- per OUTPUT at the unit's settle-day stamp, across jobs of ANY
  -- status — units produced inside a job that is later cancelled (or
  -- still running at day's end) are real production and real XP.
  select
    (select count(*) from public.craft_jobs j
      where j.status = 'complete'
        and j.completed_at >= v_start and j.completed_at < v_end) as jobs_completed,
    count(*)::integer as units_completed,
    coalesce(sum((o ->> 'xp')::bigint), 0)::bigint as xp_awarded,
    coalesce(sum((o ->> 'outputQuantity')::integer)
      filter (where o ->> 'kind' = 'refine'), 0)::integer as refined_units
  into cj
  from public.craft_jobs j,
       lateral jsonb_array_elements(j.outputs) o
  where (o ->> 'completedAtMs')::bigint >= (extract(epoch from v_start) * 1000)::bigint
    and (o ->> 'completedAtMs')::bigint < (extract(epoch from v_end) * 1000)::bigint;

  -- Repair meters (0025): job-level facts from service_jobs at
  -- their terminal day (posted counted at posting day); self-repair
  -- kit consumption counted per completed repair UNIT output, the
  -- same settle-day stamp the craft meters use.
  select
    (select count(*) from public.service_jobs j
      where j.profession_id = 'repair'
        and j.created_at >= v_start and j.created_at < v_end) as jobs_posted,
    (select count(*) from public.service_jobs j
      where j.profession_id = 'repair' and j.status = 'completed'
        and j.completed_at >= v_start and j.completed_at < v_end)::integer as jobs_completed,
    (select coalesce(sum(j.points_restored), 0) from public.service_jobs j
      where j.profession_id = 'repair'
        and j.completed_at >= v_start and j.completed_at < v_end
        and j.status in ('completed', 'cancelled')) as points_restored,
    (select coalesce(sum(j.paid_credits), 0) from public.service_jobs j
      where j.profession_id = 'repair'
        and j.completed_at >= v_start and j.completed_at < v_end
        and j.status in ('completed', 'cancelled'))::bigint as credits_volume,
    (select coalesce(sum(j.fee_credits), 0) from public.service_jobs j
      where j.profession_id = 'repair'
        and j.completed_at >= v_start and j.completed_at < v_end
        and j.status in ('completed', 'cancelled'))::bigint as fees_destroyed,
    (select coalesce(sum(j.xp_awarded), 0) from public.service_jobs j
      where j.profession_id = 'repair'
        and j.completed_at >= v_start and j.completed_at < v_end
        and j.status in ('completed', 'cancelled'))::bigint as xp_awarded,
    ((select coalesce(sum(jsonb_array_length(j.kits_consumed)), 0)
        from public.service_jobs j
       where j.profession_id = 'repair'
         and j.completed_at >= v_start and j.completed_at < v_end
         and j.status in ('completed', 'cancelled'))
     + (select count(*) from public.craft_jobs j,
              lateral jsonb_array_elements(j.outputs) o
         where o ->> 'kind' = 'repair'
           and (o ->> 'completedAtMs')::bigint >= (extract(epoch from v_start) * 1000)::bigint
           and (o ->> 'completedAtMs')::bigint < (extract(epoch from v_end) * 1000)::bigint))::integer as kits_consumed
  into rj;

  -- Shield-tech meters (0044): the repair panel's shape for the
  -- shield_tech profession — job-level facts from service_jobs at
  -- their terminal day (posted at posting day); Calibration Core
  -- consumption counted per board job plus per completed self-lane
  -- unit output, the same settle-day stamp the craft meters use.
  select
    (select count(*) from public.service_jobs j
      where j.profession_id = 'shield_tech'
        and j.created_at >= v_start and j.created_at < v_end) as jobs_posted,
    (select count(*) from public.service_jobs j
      where j.profession_id = 'shield_tech' and j.status = 'completed'
        and j.completed_at >= v_start and j.completed_at < v_end)::integer as jobs_completed,
    (select coalesce(sum(j.points_restored), 0) from public.service_jobs j
      where j.profession_id = 'shield_tech'
        and j.completed_at >= v_start and j.completed_at < v_end
        and j.status in ('completed', 'cancelled')) as points_calibrated,
    (select coalesce(sum(j.paid_credits), 0) from public.service_jobs j
      where j.profession_id = 'shield_tech'
        and j.completed_at >= v_start and j.completed_at < v_end
        and j.status in ('completed', 'cancelled'))::bigint as credits_volume,
    (select coalesce(sum(j.fee_credits), 0) from public.service_jobs j
      where j.profession_id = 'shield_tech'
        and j.completed_at >= v_start and j.completed_at < v_end
        and j.status in ('completed', 'cancelled'))::bigint as fees_destroyed,
    (select coalesce(sum(j.xp_awarded), 0) from public.service_jobs j
      where j.profession_id = 'shield_tech'
        and j.completed_at >= v_start and j.completed_at < v_end
        and j.status in ('completed', 'cancelled'))::bigint as xp_awarded,
    ((select coalesce(sum(jsonb_array_length(j.kits_consumed)), 0)
        from public.service_jobs j
       where j.profession_id = 'shield_tech'
         and j.completed_at >= v_start and j.completed_at < v_end
         and j.status in ('completed', 'cancelled'))
     + (select count(*) from public.craft_jobs j,
              lateral jsonb_array_elements(j.outputs) o
         where o ->> 'kind' = 'shieldtech'
           and (o ->> 'completedAtMs')::bigint >= (extract(epoch from v_start) * 1000)::bigint
           and (o ->> 'completedAtMs')::bigint < (extract(epoch from v_end) * 1000)::bigint
           and not coalesce((o ->> 'shieldUnavailable')::boolean, false)))::integer as cores_consumed
  into sj;

  -- Endless depth + milestone facts (0028): deepest run ENDED today
  -- (bank, death, cap, or carried-out abandonment — each ending is a
  -- ledger fact on its own row), and milestone drops by rarity from
  -- the encounter payloads that recorded them.
  select
    (select coalesce(max(d), 0)::integer from (
       select (result_payload ->> 'depth_reached')::integer as d
         from public.verified_action_ledger
        where action_type = 'cc_end_endless_run'
          and coalesce((result_payload ->> 'ended')::boolean, false)
          and created_at >= v_start and created_at < v_end
       union all
       select (result_payload ->> 'depth')::integer
         from public.verified_action_ledger
        where action_type = 'cc_apply_endless_encounter'
          and result_payload ->> 'run_status' in ('died', 'banked')
          and created_at >= v_start and created_at < v_end
       union all
       select (result_payload -> 'abandoned_settlement' ->> 'depth_reached')::integer
         from public.verified_action_ledger
        where action_type = 'cc_start_endless_run'
          and result_payload -> 'abandoned_settlement' is not null
          and result_payload -> 'abandoned_settlement' <> 'null'::jsonb
          and created_at >= v_start and created_at < v_end
     ) depths) as deepest_depth,
    (select count(*)::integer
       from public.verified_action_ledger
      where action_type = 'cc_apply_endless_encounter'
        and created_at >= v_start and created_at < v_end
        and result_payload -> 'milestone_drop' ->> 'rarity' is not null) as milestone_drops,
    (select coalesce(jsonb_object_agg(g.rarity, g.cnt), '{}'::jsonb)
       from (
         select result_payload -> 'milestone_drop' ->> 'rarity' as rarity,
                count(*)::integer as cnt
           from public.verified_action_ledger
          where action_type = 'cc_apply_endless_encounter'
            and created_at >= v_start and created_at < v_end
            and result_payload -> 'milestone_drop' ->> 'rarity' is not null
          group by 1
       ) g) as milestone_by_rarity
  into er;


  -- Manufacturer Standing (0043): the day's use-drip points by
  -- manufacturer, from the daily counter table (the accrual writes
  -- no per-claim ledger rows by design).
  select coalesce(jsonb_object_agg(manufacturer, points), '{}'::jsonb) as drip_points
    into sd
    from (select d.manufacturer, sum(d.drip_points) as points
            from public.manufacturer_standing_daily d
           where d.utc_day = _day
           group by 1) t;

  v_minted_total := m.minted_roaming + m.minted_boss + m.minted_offline + m.minted_other
    + m.endless_credits_paid + m.minted_dispatch + m.minted_courier
    + m.minted_login_streak
    + m.minted_contracts
    + m.minted_world_boss;
  v_destroyed_total := m.destroyed_market_fees + m.destroyed_vendor
    + m.destroyed_resurrection + m.destroyed_respec
    + m.destroyed_boss_entry_fees + m.destroyed_boss_death_fees
    + rj.fees_destroyed + sj.fees_destroyed + m.endless_fees_destroyed + m.research_destroyed
    + m.standing_tribute_destroyed + m.standing_purchases_destroyed
    + m.destroyed_dispatch_rerolls;

  -- Scrap destroyed by crafting (0071): the 'Scrap' leg of the
  -- materials fold below (enqueue escrows + catalysts, net of
  -- cancel refunds), PLUS tint escrows — tint jobs enqueue under
  -- their own action type, and the tint's flat Scrap leg is a
  -- crafting burn the brief names (S4.4). The materials jsonb fold
  -- keeps its shipped enqueue-only scope; this scalar is the
  -- scrap-complete view. Floored at 0 like the jsonb fold's
  -- per-key having clause (a cancel can outrun its enqueue day).
  select greatest(0, coalesce(sum(delta), 0))::bigint
    into v_scrap_destroyed_crafting
    from (
      select (e.value)::bigint as delta
        from public.verified_action_ledger l,
             jsonb_each_text(coalesce(l.result_payload -> 'job' -> 'escrow_inputs', '{}'::jsonb)) as e
       where l.action_type = 'cc_enqueue_craft_job' and e.key = 'Scrap'
         and l.created_at >= v_start and l.created_at < v_end
      union all
      select (e.value)::bigint
        from public.verified_action_ledger l,
             jsonb_each_text(coalesce(l.result_payload -> 'job' -> 'escrow_catalyst', '{}'::jsonb)) as e
       where l.action_type = 'cc_enqueue_craft_job' and e.key = 'Scrap'
         and l.created_at >= v_start and l.created_at < v_end
      union all
      select (e.value)::bigint
        from public.verified_action_ledger l,
             jsonb_each_text(coalesce(l.result_payload -> 'job' -> 'escrow_inputs', '{}'::jsonb)) as e
       where l.action_type = 'cc_enqueue_tint_job' and e.key = 'Scrap'
         and l.created_at >= v_start and l.created_at < v_end
      union all
      select -(e.value)::bigint
        from public.verified_action_ledger l,
             jsonb_each_text(coalesce(l.result_payload -> 'refunded_inputs', '{}'::jsonb)) as e
       where l.action_type = 'cc_cancel_craft_job' and e.key = 'Scrap'
         and l.created_at >= v_start and l.created_at < v_end
    ) d;

  v_scrap_minted_total := m.scrap_minted_salvage + m.scrap_minted_roaming
    + m.scrap_minted_dispatch + m.scrap_minted_endless + m.scrap_minted_bundle;
  v_scrap_destroyed_total := v_scrap_destroyed_crafting
    + m.scrap_destroyed_reforge + m.scrap_destroyed_contract_rerolls;

  insert into public.economy_metrics (
    day,
    credits_minted_roaming, credits_minted_boss, credits_minted_offline,
    credits_minted_other, credits_minted_total,
    credits_destroyed_market_fees, credits_destroyed_vendor,
    credits_destroyed_resurrection, credits_destroyed_respec,
    credits_destroyed_boss_entry_fees, credits_destroyed_boss_death_fees,
    credits_destroyed_total, net_credit_change,
    legendaries_roaming, legendaries_boss, legendaries_cache, legendaries_total,
    market_listings_created, market_sales, market_volume,
    market_median_price, market_median_by_rarity,
    cache_keys_from_ads, cache_keys_from_leaderboards, cache_opens, cache_fragments_awarded, cache_keys_from_roaming,
    cache_boxes_opened_free, cache_boxes_opened_ad, cache_boxes_opened_key,
    craft_jobs_completed, craft_units_completed, craft_xp_awarded,
    materials_destroyed_crafting, refined_units_produced,
    gear_items_crafted, crafted_market_sales, crafted_market_volume,
    repair_jobs_posted, repair_jobs_completed, repair_points_restored,
    repair_credits_volume, repair_fees_destroyed, repair_kits_consumed,
    repair_xp_awarded,
    shieldtech_jobs_posted, shieldtech_jobs_completed,
    shieldtech_points_calibrated, shieldtech_credits_volume,
    shieldtech_fees_destroyed, shieldtech_cores_consumed,
    shieldtech_xp_awarded,
    legendaries_salvaged, legendary_cores_minted, legendary_cores_spent,
    reforges_completed, scrap_destroyed_reforge, legendary_cores_destroyed_reforge,
    endless_runs_started, endless_runs_ended, endless_encounters_cleared,
    endless_deepest_depth, endless_credits_paid, endless_xp_paid,
    endless_fees_destroyed, endless_milestone_drops,
    endless_milestone_drops_by_rarity,
    action_skill_fires_gunslinger, action_skill_fires_demolition,
    action_skill_fires_scavenger, action_skill_fires_fixer,
    cache_rank_tokens_granted, cache_rank_tokens_spent,
    credits_minted_dispatch, credits_minted_courier,
    credits_destroyed_dispatch_rerolls,
    scrap_minted_salvage, scrap_minted_roaming, scrap_minted_dispatch,
    scrap_minted_endless, scrap_minted_bundle, scrap_minted_total,
    scrap_destroyed_crafting, scrap_destroyed_total, net_scrap_change,
    extraction_passes, extraction_xp_awarded, materials_minted_extraction,
    credits_minted_login_streak, cache_fragments_from_login_streak,
    cache_keys_from_login_streak,
    research_enrollments_started, research_courses_completed,
    research_credits_destroyed,
    credits_minted_contracts, contracts_claimed, contracts_expired_unclaimed,
    contract_rerolls, contract_keys_awarded, scrap_destroyed_contract_rerolls,
    standing_points_awarded, standing_items_destroyed,
    standing_tribute_credits_destroyed, standing_credits_destroyed,
    standing_orders_fulfilled, standing_rank_ups,
    credits_minted_world_boss, world_boss_attempts, world_boss_tiers_cleared,
    computed_at
  )
  select
    _day,
    m.minted_roaming, m.minted_boss, m.minted_offline, m.minted_other,
    v_minted_total,
    m.destroyed_market_fees, m.destroyed_vendor, m.destroyed_resurrection,
    m.destroyed_respec, m.destroyed_boss_entry_fees, m.destroyed_boss_death_fees,
    v_destroyed_total, v_minted_total - v_destroyed_total,
    leg.roaming, leg.boss, leg.cache, leg.roaming + leg.boss + leg.cache,
    m.market_listings_created, m.market_sales, m.market_volume,
    (select percentile_cont(0.5) within group (
        order by (l.result_payload -> 'listing' ->> 'price_credits')::numeric)
       from public.verified_action_ledger l
      where l.action_type = 'cc_accept_listing'
        and l.created_at >= v_start and l.created_at < v_end),
    (select coalesce(jsonb_object_agg(g.rarity, g.median), '{}'::jsonb)
       from (
         select l.result_payload -> 'item' ->> 'rarity' as rarity,
                percentile_cont(0.5) within group (
                  order by (l.result_payload -> 'listing' ->> 'price_credits')::numeric) as median
           from public.verified_action_ledger l
          where l.action_type = 'cc_accept_listing'
            and l.created_at >= v_start and l.created_at < v_end
            and l.result_payload -> 'item' ->> 'rarity' is not null
          group by 1
       ) g),
    m.cache_keys_from_ads, m.cache_keys_from_leaderboards, m.cache_opens, m.cache_fragments_awarded, m.cache_keys_from_roaming,
    m.cache_boxes_opened_free, m.cache_boxes_opened_ad, m.cache_boxes_opened_key,
    cj.jobs_completed, cj.units_completed, cj.xp_awarded,
    (select coalesce(jsonb_object_agg(key, net), '{}'::jsonb)
       from (
         select d.key, sum(d.delta) as net
           from (
             select e.key as key, (e.value)::bigint as delta
               from public.verified_action_ledger l,
                    jsonb_each_text(coalesce(l.result_payload -> 'job' -> 'escrow_inputs', '{}'::jsonb)) as e
              where l.action_type = 'cc_enqueue_craft_job'
                and l.created_at >= v_start and l.created_at < v_end
             union all
             select e.key, (e.value)::bigint
               from public.verified_action_ledger l,
                    jsonb_each_text(coalesce(l.result_payload -> 'job' -> 'escrow_catalyst', '{}'::jsonb)) as e
              where l.action_type = 'cc_enqueue_craft_job'
                and l.created_at >= v_start and l.created_at < v_end
             union all
             select e.key, -(e.value)::bigint
               from public.verified_action_ledger l,
                    jsonb_each_text(coalesce(l.result_payload -> 'refunded_inputs', '{}'::jsonb)) as e
              where l.action_type = 'cc_cancel_craft_job'
                and l.created_at >= v_start and l.created_at < v_end
           ) d
          group by d.key
         having sum(d.delta) > 0
       ) nets),
    cj.refined_units,
    (select count(*)::integer from public.item_instances
      where payload ->> 'origin' = 'crafted'
        and created_at >= v_start and created_at < v_end),
    m.crafted_sales, m.crafted_volume,
    rj.jobs_posted, rj.jobs_completed, rj.points_restored,
    rj.credits_volume, rj.fees_destroyed, rj.kits_consumed,
    rj.xp_awarded,
    sj.jobs_posted, sj.jobs_completed, sj.points_calibrated,
    sj.credits_volume, sj.fees_destroyed, sj.cores_consumed,
    sj.xp_awarded,
    m.legendaries_salvaged, m.legendary_cores_minted, m.legendary_cores_spent,
    m.reforges_completed, m.scrap_destroyed_reforge, m.legendary_cores_destroyed_reforge,
    m.endless_runs_started, m.endless_runs_ended, m.endless_encounters_cleared,
    er.deepest_depth, m.endless_credits_paid, m.endless_xp_paid,
    m.endless_fees_destroyed, er.milestone_drops,
    er.milestone_by_rarity,
    m.action_skill_fires_gunslinger, m.action_skill_fires_demolition,
    m.action_skill_fires_scavenger, m.action_skill_fires_fixer,
    m.cache_rank_tokens_granted, m.cache_rank_tokens_spent,
    m.minted_dispatch, m.minted_courier,
    m.destroyed_dispatch_rerolls,
    m.scrap_minted_salvage, m.scrap_minted_roaming, m.scrap_minted_dispatch,
    m.scrap_minted_endless, m.scrap_minted_bundle, v_scrap_minted_total,
    v_scrap_destroyed_crafting, v_scrap_destroyed_total,
    v_scrap_minted_total - v_scrap_destroyed_total,
    m.extraction_passes::integer, m.extraction_xp,
    (select coalesce(jsonb_object_agg(key, total), '{}'::jsonb)
       from (
         select f.key, sum((f.value)::bigint) as total
           from public.verified_action_ledger l,
                jsonb_each_text(
                  coalesce(l.result_payload -> 'finds_materials', '{}'::jsonb)
                  || coalesce(l.result_payload -> 'finds_essences', '{}'::jsonb)) as f
          where l.action_type = 'cc_apply_extraction'
            and l.created_at >= v_start and l.created_at < v_end
          group by f.key
         having sum((f.value)::bigint) > 0
       ) minted),
    m.minted_login_streak, m.fragments_login_streak, m.keys_login_streak::integer,
    m.research_started, m.research_completed, m.research_destroyed,
    m.minted_contracts, m.contracts_claimed::integer, m.contracts_expired_unclaimed::integer,
    m.contract_rerolls::integer, m.contract_keys_awarded::integer, m.scrap_destroyed_contract_rerolls,
    jsonb_build_object('turn_in', m.standing_turn_in_points, 'drip', coalesce(sd.drip_points, '{}'::jsonb)),
    (m.standing_turn_ins + m.standing_tribute_items)::integer,
    m.standing_tribute_destroyed,
    (m.standing_tribute_destroyed + m.standing_purchases_destroyed),
    m.standing_orders::integer, m.standing_rank_ups,
    m.minted_world_boss, m.world_boss_attempts, m.world_boss_tiers_cleared,
    now()
  from (
    select
      count(*) filter (where payload ->> 'sourceTag' = 'World Drop') as roaming,
      count(*) filter (where payload ->> 'sourceTag' = 'Boss Drop') as boss,
      count(*) filter (where payload ->> 'sourceTag' = 'Cache-Forged') as cache
    from public.item_instances
    where rarity = 'Legendary' and created_at >= v_start and created_at < v_end
  ) leg
  on conflict (day) do update set
    credits_minted_roaming = excluded.credits_minted_roaming,
    credits_minted_boss = excluded.credits_minted_boss,
    credits_minted_offline = excluded.credits_minted_offline,
    credits_minted_other = excluded.credits_minted_other,
    credits_minted_total = excluded.credits_minted_total,
    credits_destroyed_market_fees = excluded.credits_destroyed_market_fees,
    credits_destroyed_vendor = excluded.credits_destroyed_vendor,
    credits_destroyed_resurrection = excluded.credits_destroyed_resurrection,
    credits_destroyed_respec = excluded.credits_destroyed_respec,
    credits_destroyed_boss_entry_fees = excluded.credits_destroyed_boss_entry_fees,
    credits_destroyed_boss_death_fees = excluded.credits_destroyed_boss_death_fees,
    credits_destroyed_total = excluded.credits_destroyed_total,
    net_credit_change = excluded.net_credit_change,
    legendaries_roaming = excluded.legendaries_roaming,
    legendaries_boss = excluded.legendaries_boss,
    legendaries_cache = excluded.legendaries_cache,
    legendaries_total = excluded.legendaries_total,
    market_listings_created = excluded.market_listings_created,
    market_sales = excluded.market_sales,
    market_volume = excluded.market_volume,
    market_median_price = excluded.market_median_price,
    market_median_by_rarity = excluded.market_median_by_rarity,
    cache_keys_from_ads = excluded.cache_keys_from_ads,
    cache_keys_from_leaderboards = excluded.cache_keys_from_leaderboards,
    cache_opens = excluded.cache_opens,
    cache_fragments_awarded = excluded.cache_fragments_awarded,
    cache_keys_from_roaming = excluded.cache_keys_from_roaming,
    cache_boxes_opened_free = excluded.cache_boxes_opened_free,
    cache_boxes_opened_ad = excluded.cache_boxes_opened_ad,
    cache_boxes_opened_key = excluded.cache_boxes_opened_key,
    craft_jobs_completed = excluded.craft_jobs_completed,
    craft_units_completed = excluded.craft_units_completed,
    craft_xp_awarded = excluded.craft_xp_awarded,
    materials_destroyed_crafting = excluded.materials_destroyed_crafting,
    refined_units_produced = excluded.refined_units_produced,
    gear_items_crafted = excluded.gear_items_crafted,
    crafted_market_sales = excluded.crafted_market_sales,
    crafted_market_volume = excluded.crafted_market_volume,
    repair_jobs_posted = excluded.repair_jobs_posted,
    repair_jobs_completed = excluded.repair_jobs_completed,
    repair_points_restored = excluded.repair_points_restored,
    repair_credits_volume = excluded.repair_credits_volume,
    repair_fees_destroyed = excluded.repair_fees_destroyed,
    repair_kits_consumed = excluded.repair_kits_consumed,
    repair_xp_awarded = excluded.repair_xp_awarded,
    shieldtech_jobs_posted = excluded.shieldtech_jobs_posted,
    shieldtech_jobs_completed = excluded.shieldtech_jobs_completed,
    shieldtech_points_calibrated = excluded.shieldtech_points_calibrated,
    shieldtech_credits_volume = excluded.shieldtech_credits_volume,
    shieldtech_fees_destroyed = excluded.shieldtech_fees_destroyed,
    shieldtech_cores_consumed = excluded.shieldtech_cores_consumed,
    shieldtech_xp_awarded = excluded.shieldtech_xp_awarded,
    legendaries_salvaged = excluded.legendaries_salvaged,
    legendary_cores_minted = excluded.legendary_cores_minted,
    legendary_cores_spent = excluded.legendary_cores_spent,
    reforges_completed = excluded.reforges_completed,
    scrap_destroyed_reforge = excluded.scrap_destroyed_reforge,
    legendary_cores_destroyed_reforge = excluded.legendary_cores_destroyed_reforge,
    endless_runs_started = excluded.endless_runs_started,
    endless_runs_ended = excluded.endless_runs_ended,
    endless_encounters_cleared = excluded.endless_encounters_cleared,
    endless_deepest_depth = excluded.endless_deepest_depth,
    endless_credits_paid = excluded.endless_credits_paid,
    endless_xp_paid = excluded.endless_xp_paid,
    endless_fees_destroyed = excluded.endless_fees_destroyed,
    endless_milestone_drops = excluded.endless_milestone_drops,
    endless_milestone_drops_by_rarity = excluded.endless_milestone_drops_by_rarity,
    action_skill_fires_gunslinger = excluded.action_skill_fires_gunslinger,
    action_skill_fires_demolition = excluded.action_skill_fires_demolition,
    action_skill_fires_scavenger = excluded.action_skill_fires_scavenger,
    action_skill_fires_fixer = excluded.action_skill_fires_fixer,
    cache_rank_tokens_granted = excluded.cache_rank_tokens_granted,
    cache_rank_tokens_spent = excluded.cache_rank_tokens_spent,
    credits_minted_dispatch = excluded.credits_minted_dispatch,
    credits_minted_courier = excluded.credits_minted_courier,
    credits_destroyed_dispatch_rerolls = excluded.credits_destroyed_dispatch_rerolls,
    scrap_minted_salvage = excluded.scrap_minted_salvage,
    scrap_minted_roaming = excluded.scrap_minted_roaming,
    scrap_minted_dispatch = excluded.scrap_minted_dispatch,
    scrap_minted_endless = excluded.scrap_minted_endless,
    scrap_minted_bundle = excluded.scrap_minted_bundle,
    scrap_minted_total = excluded.scrap_minted_total,
    scrap_destroyed_crafting = excluded.scrap_destroyed_crafting,
    scrap_destroyed_total = excluded.scrap_destroyed_total,
    net_scrap_change = excluded.net_scrap_change,
    extraction_passes = excluded.extraction_passes,
    extraction_xp_awarded = excluded.extraction_xp_awarded,
    materials_minted_extraction = excluded.materials_minted_extraction,
    credits_minted_login_streak = excluded.credits_minted_login_streak,
    cache_fragments_from_login_streak = excluded.cache_fragments_from_login_streak,
    cache_keys_from_login_streak = excluded.cache_keys_from_login_streak,
    research_enrollments_started = excluded.research_enrollments_started,
    research_courses_completed = excluded.research_courses_completed,
    research_credits_destroyed = excluded.research_credits_destroyed,
    credits_minted_contracts = excluded.credits_minted_contracts,
    contracts_claimed = excluded.contracts_claimed,
    contracts_expired_unclaimed = excluded.contracts_expired_unclaimed,
    contract_rerolls = excluded.contract_rerolls,
    contract_keys_awarded = excluded.contract_keys_awarded,
    scrap_destroyed_contract_rerolls = excluded.scrap_destroyed_contract_rerolls,
    standing_points_awarded = excluded.standing_points_awarded,
    standing_items_destroyed = excluded.standing_items_destroyed,
    standing_tribute_credits_destroyed = excluded.standing_tribute_credits_destroyed,
    standing_credits_destroyed = excluded.standing_credits_destroyed,
    standing_orders_fulfilled = excluded.standing_orders_fulfilled,
    standing_rank_ups = excluded.standing_rank_ups,
    credits_minted_world_boss = excluded.credits_minted_world_boss,
    world_boss_attempts = excluded.world_boss_attempts,
    world_boss_tiers_cleared = excluded.world_boss_tiers_cleared,
    computed_at = excluded.computed_at;

  return (select to_jsonb(e) from public.economy_metrics e where e.day = _day);
end;$$;
