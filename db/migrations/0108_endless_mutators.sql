-- 0108_endless_mutators.sql
--
-- Engagement PR-10 (ratified 2026-12-01): Chaos Chamber milestone
-- mutator drafts — 1-of-3 temporary run contracts — plus the pick
-- applier. The TS halves land in the same PR (defs + offer mirror in
-- src/content/endless.ts, the fold in processEndlessEncounter, the
-- Pg/InMemory store parity, the EndlessPanel draft sheet).
--
-- What lands here:
--   1. endless_runs gains pending_mutator_offer + active_mutators
--      (jsonb id arrays, default empty).
--   2. endless_mutator_definitions: the seeded SQL twin of the
--      ENDLESS_MUTATORS roster in src/content/endless.ts (ids,
--      names, archetypes) — a parity test pins the two together.
--      The appliers validate against this table's ids only through
--      the stored offer; effect math never lives in SQL.
--   3. cc_endless_run_snapshot restated from 0028 (its only prior
--      definition) + the two new fields.
--   4. cc_apply_endless_encounter restated from its chain head
--      (0069) + two changes: a milestone victory that leaves the
--      run active deals the deterministic 1-of-3 draft into
--      pending_mutator_offer, and every run ending wipes both
--      mutator fields (run-temporary contracts).
--   5. cc_end_endless_run restated from 0069 + the same wipe on
--      bank; cc_start_endless_run restated from 0069 + the same
--      wipe on the abandon settle.
--   6. cc_pick_endless_mutator (new): validates the picked id
--      against the run's stored pending_mutator_offer — a mutator
--      that was never offered is rejected, so the client can never
--      forge a contract — then signs it into active_mutators and
--      clears the offer. Ledger nonce-idempotent, like every
--      applier.
--
-- The offer's determinism: the roster minus already-signed ids,
-- ordered by cc_hash_string('<run id>:mutators:<depth>:<id>') —
-- the SQL twin (0004) of the TS hashString src/content/endless.ts
-- orders by, so both stores deal the identical hand for the
-- identical run.

alter table public.endless_runs
  add column if not exists pending_mutator_offer jsonb not null default '[]'::jsonb,
  add column if not exists active_mutators jsonb not null default '[]'::jsonb;

create table if not exists public.endless_mutator_definitions (
  id text primary key,
  name text not null,
  archetype text not null check (archetype in ('power', 'greed', 'pivot')),
  sort_order integer not null
);

insert into public.endless_mutator_definitions (id, name, archetype, sort_order) values
  ('redline-overdrive', 'Redline Overdrive', 'power', 1),
  ('deadeye-protocol', 'Deadeye Protocol', 'power', 2),
  ('breach-charges', 'Breach Charges', 'power', 3),
  ('thick-plating', 'Thick Plating', 'power', 4),
  ('overcharged-cells', 'Overcharged Cells', 'power', 5),
  ('executioner-rounds', 'Executioner Rounds', 'power', 6),
  ('escrow-fever', 'Escrow Fever', 'greed', 7),
  ('glass-escrow', 'Glass Escrow', 'greed', 8),
  ('double-or-nothing', 'Double or Nothing', 'greed', 9),
  ('scrap-magnet', 'Scrap Magnet', 'greed', 10),
  ('high-roller-escrow', 'High-Roller Escrow', 'greed', 11),
  ('blood-escrow', 'Blood Escrow', 'greed', 12),
  ('breach-doctrine', 'Breach Doctrine', 'pivot', 13),
  ('bunker-doctrine', 'Bunker Doctrine', 'pivot', 14),
  ('skirmish-doctrine', 'Skirmish Doctrine', 'pivot', 15),
  ('siege-doctrine', 'Siege Doctrine', 'pivot', 16),
  ('crit-doctrine', 'Crit Doctrine', 'pivot', 17),
  ('salvage-doctrine', 'Salvage Doctrine', 'pivot', 18)
on conflict (id) do update
  set name = excluded.name,
      archetype = excluded.archetype,
      sort_order = excluded.sort_order;

create or replace function public.cc_endless_run_snapshot(run_row public.endless_runs)
returns jsonb
language sql
stable
set search_path = public
as $$
  select jsonb_build_object(
    'id', run_row.id,
    'status', run_row.status,
    'started_at', run_row.started_at,
    'ended_at', run_row.ended_at,
    'start_level', run_row.start_level,
    'risk', run_row.risk,
    'prepared_consumables', run_row.prepared_consumables,
    'depth_reached', run_row.depth_reached,
    'escrow_credits', run_row.escrow_credits,
    'escrow_xp', run_row.escrow_xp,
    'escrow_scrap', run_row.escrow_scrap,
    'entry_fee', run_row.entry_fee,
    'milestone_drops', run_row.milestone_drops,
    'paid_credits', run_row.paid_credits,
    'paid_xp', run_row.paid_xp,
    'paid_scrap', run_row.paid_scrap,
    'payout_fraction', run_row.payout_fraction,
    'pending_mutator_offer', coalesce(run_row.pending_mutator_offer, '[]'::jsonb),
    'active_mutators', coalesce(run_row.active_mutators, '[]'::jsonb)
  );
$$;

create or replace function public.cc_apply_endless_encounter(
  _player_id uuid,
  _nonce text,
  _run_id uuid,
  _depth integer,
  _victory boolean,
  _rewards jsonb,
  _encounter jsonb,
  _milestone_drop jsonb default null,
  _cap_reached boolean default false,
  _action_skill_tree text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.profiles%rowtype;
  prior jsonb;
  result jsonb;
  v_run public.endless_runs%rowtype;
  v_slot public.active_actions%rowtype;
  v_fraction numeric := public.cc_economy_config_number('endlessDeathPayoutFraction', 0.5);
  v_xp bigint := greatest(0, coalesce((_rewards ->> 'xp')::bigint, 0));
  v_credits bigint := greatest(0, coalesce((_rewards ->> 'credits')::bigint, 0));
  v_scrap bigint := greatest(0, coalesce((_rewards ->> 'scrap')::bigint, 0));
  v_payout jsonb := null;
  v_pay_credits bigint;
  v_pay_xp bigint;
  v_pay_scrap bigint;
  v_pay_fraction numeric;
  xp_state jsonb;
  -- 0030: action skill charge resolution.
  v_mod_payload jsonb;
  v_charge_after numeric;
  v_charge_rate numeric := least(100, greatest(0,
    public.cc_economy_config_number('actionSkillChargePerEndlessEncounter', 20)));
begin
  if _player_id is null then raise exception 'Authentication required'; end if;
  if _nonce is null or length(trim(_nonce)) < 8 then raise exception 'nonce is required'; end if;

  select result_payload into prior
    from public.verified_action_ledger
   where user_id = _player_id and idempotency_key = _nonce;
  if prior is not null then return prior || jsonb_build_object('idempotent_replay', true); end if;

  select * into p from public.profiles where id = _player_id for update;
  if not found then raise exception 'Profile not found'; end if;

  select * into v_run from public.endless_runs
   where id = _run_id and user_id = _player_id for update;
  if not found then raise exception 'Endless run not found'; end if;
  if v_run.status <> 'active' then raise exception 'Endless run is not active'; end if;

  -- The run must hold the personal slot (occupations law): switching
  -- away mid-run pauses the Chamber until the player returns to it.
  select * into v_slot from public.active_actions where user_id = _player_id;
  if not found or v_slot.active_action <> 'endless_run' or v_slot.target_id <> _run_id::text then
    raise exception 'Endless run does not hold the action slot';
  end if;

  if _depth <> v_run.depth_reached + 1 then
    raise exception 'Endless depth mismatch';
  end if;

  -- 0030: action skill spend / accrue (the boss applier's block).
  if _action_skill_tree is not null then
    if _action_skill_tree not in ('Gunslinger', 'Demolition', 'Scavenger', 'Fixer') then
      raise exception 'Unknown action skill tree: %', _action_skill_tree;
    end if;
    if coalesce(p.action_skill_selection, '') <> _action_skill_tree then
      raise exception 'Action skill selection mismatch';
    end if;
    select payload into v_mod_payload from public.item_instances
     where owner_user_id = _player_id and runtime_state = 'equipped' and payload ? 'treeBonus'
     limit 1;
    if not public.cc_action_skill_qualified(p.skill_spends, v_mod_payload, _action_skill_tree) then
      raise exception 'Action skill not qualified for the selected tree';
    end if;
    if coalesce(p.action_skill_charge, 0) < 100 then
      raise exception 'Action skill is not charged';
    end if;
    v_charge_after := 0;
  else
    v_charge_after := least(100, coalesce(p.action_skill_charge, 0) + v_charge_rate);
  end if;

  v_run.encounters := v_run.encounters || jsonb_build_array(
    coalesce(_encounter, '{}'::jsonb) || jsonb_build_object('depth', _depth, 'victory', _victory));

  if _victory then
    v_run.escrow_credits := v_run.escrow_credits + v_credits;
    v_run.escrow_xp := v_run.escrow_xp + v_xp;
    v_run.escrow_scrap := v_run.escrow_scrap + v_scrap;
    v_run.depth_reached := _depth;
    if _milestone_drop is not null then
      v_run.milestone_drops := v_run.milestone_drops || jsonb_build_array(jsonb_build_object(
        'depth', _depth,
        'rarity', _milestone_drop ->> 'rarity',
        'kind', _milestone_drop ->> 'kind',
        'name', _milestone_drop ->> 'name'));
    end if;
    if _cap_reached then
      v_run.status := 'banked';
      v_pay_fraction := 1;
    elsif _depth % 5 = 0 then
      -- 0108: a milestone clear (every ENDLESS_MILESTONE_EVERY = 5
      -- depths, src/content/endless.ts) deals a fresh 1-of-3
      -- contract draft, replacing any unpicked offer. The hand is
      -- deterministic: the roster minus the contracts already
      -- signed, ordered by cc_hash_string over
      -- '<run>:mutators:<depth>:<id>' — the exact ordering
      -- endlessMutatorOffer mirrors in TS, so the Pg applier and
      -- the in-memory twin deal the identical hand for the
      -- identical run. The client never sees the seed math as a
      -- choice: it can only pick from what lands here.
      v_run.pending_mutator_offer := coalesce((
        select jsonb_agg(x.id)
          from (
            select d.id
              from public.endless_mutator_definitions d
             where not (coalesce(v_run.active_mutators, '[]'::jsonb) ? d.id)
             order by public.cc_hash_string(v_run.id::text || ':mutators:' || _depth::text || ':' || d.id), d.id
             limit 3
          ) x
      ), '[]'::jsonb);
    end if;
  else
    v_run.status := 'died';
    v_pay_fraction := v_fraction;
  end if;

  if v_run.status <> 'active' then
    -- 0108: mutators are run-temporary — the pending offer and
    -- every signed contract wipe clean when the run ends.
    v_run.pending_mutator_offer := '[]'::jsonb;
    v_run.active_mutators := '[]'::jsonb;
  end if;

  if v_run.status <> 'active' then
    -- Run end: settle escrow from the run row's own totals — the
    -- only payout source. XP rides cc_apply_xp like every faucet.
    -- 0030: the charge pool resets at run end, in the same update.
    v_pay_credits := floor(v_run.escrow_credits * v_pay_fraction)::bigint;
    v_pay_xp := floor(v_run.escrow_xp * v_pay_fraction)::bigint;
    v_pay_scrap := floor(v_run.escrow_scrap * v_pay_fraction)::bigint;
    xp_state := public.cc_apply_xp(p.player_level, p.player_xp, v_pay_xp);
    update public.profiles
       set credits = credits + v_pay_credits,
           materials = jsonb_set(coalesce(materials, '{}'::jsonb), '{Scrap}', to_jsonb(coalesce((materials ->> 'Scrap')::bigint, 0) + v_pay_scrap), true),
           player_level = (xp_state ->> 'player_level')::integer,
           player_xp = (xp_state ->> 'player_xp')::bigint,
           action_skill_charge = 0,
           updated_at = now()
     where id = _player_id
     returning * into p;
    v_charge_after := 0;
    v_run.ended_at := now();
    v_run.paid_credits := v_pay_credits;
    v_run.paid_xp := v_pay_xp;
    v_run.paid_scrap := v_pay_scrap;
    v_run.payout_fraction := v_pay_fraction;
    v_payout := jsonb_build_object(
      'credits', v_pay_credits, 'xp', v_pay_xp, 'scrap', v_pay_scrap,
      'fraction', v_pay_fraction);
    -- Release the slot (only when it still points at this run).
    update public.active_actions
       set active_action = 'idle_standby', target_type = null,
           target_id = null, target_label = null, scene_key = null,
           notes = null, activity_payload = '{}'::jsonb,
           public_payload = '{}'::jsonb, updated_at = now()
     where user_id = _player_id and active_action = 'endless_run'
       and target_id = _run_id::text;
  else
    -- Run continues: persist the encounter's charge outcome.
    update public.profiles
       set action_skill_charge = v_charge_after,
           updated_at = now()
     where id = _player_id
     returning * into p;
  end if;

  update public.endless_runs
     set encounters = v_run.encounters,
         escrow_credits = v_run.escrow_credits,
         escrow_xp = v_run.escrow_xp,
         escrow_scrap = v_run.escrow_scrap,
         depth_reached = v_run.depth_reached,
         milestone_drops = v_run.milestone_drops,
         status = v_run.status,
         ended_at = v_run.ended_at,
         paid_credits = v_run.paid_credits,
         paid_xp = v_run.paid_xp,
         paid_scrap = v_run.paid_scrap,
         payout_fraction = v_run.payout_fraction,
         pending_mutator_offer = coalesce(v_run.pending_mutator_offer, '[]'::jsonb),
         active_mutators = coalesce(v_run.active_mutators, '[]'::jsonb)
   where id = v_run.id
   returning * into v_run;

  result := jsonb_build_object(
    'action_type', 'cc_apply_endless_encounter',
    'run_id', v_run.id,
    'depth', _depth,
    'victory', _victory,
    'rewards', jsonb_build_object('xp', v_xp, 'credits', v_credits, 'scrap', v_scrap),
    'escrow', jsonb_build_object(
      'credits', v_run.escrow_credits, 'xp', v_run.escrow_xp, 'scrap', v_run.escrow_scrap),
    'run_status', v_run.status,
    'milestone_drop', _milestone_drop,
    'payout', v_payout,
    'action_skill', jsonb_build_object(
      'tree', _action_skill_tree,
      'fired', _action_skill_tree is not null,
      'charge_after', v_charge_after),
    'profile', public.cc_profile_snapshot(p),
    'run', public.cc_endless_run_snapshot(v_run)
  );

  insert into public.verified_action_ledger(user_id, action_type, idempotency_key, result_payload)
  values (_player_id, 'cc_apply_endless_encounter', _nonce, result);

  return result;
end;
$$;

create or replace function public.cc_end_endless_run(
  _player_id uuid,
  _nonce text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.profiles%rowtype;
  prior jsonb;
  result jsonb;
  v_run public.endless_runs%rowtype;
  xp_state jsonb;
begin
  if _player_id is null then raise exception 'Authentication required'; end if;
  if _nonce is null or length(trim(_nonce)) < 8 then raise exception 'nonce is required'; end if;

  select result_payload into prior
    from public.verified_action_ledger
   where user_id = _player_id and idempotency_key = _nonce;
  if prior is not null then return prior || jsonb_build_object('idempotent_replay', true); end if;

  select * into p from public.profiles where id = _player_id for update;
  if not found then raise exception 'Profile not found'; end if;

  select * into v_run from public.endless_runs
   where user_id = _player_id and status = 'active' for update;
  if not found then
    return jsonb_build_object(
      'action_type', 'cc_end_endless_run',
      'ended', false,
      'reason', 'no_active_run');
  end if;

  xp_state := public.cc_apply_xp(p.player_level, p.player_xp, v_run.escrow_xp);
  update public.profiles
     set credits = credits + v_run.escrow_credits,
         materials = jsonb_set(coalesce(materials, '{}'::jsonb), '{Scrap}', to_jsonb(coalesce((materials ->> 'Scrap')::bigint, 0) + v_run.escrow_scrap), true),
         player_level = (xp_state ->> 'player_level')::integer,
         player_xp = (xp_state ->> 'player_xp')::bigint,
         action_skill_charge = 0,
         updated_at = now()
   where id = _player_id
   returning * into p;

  update public.endless_runs
     set status = 'banked', ended_at = now(),
         paid_credits = escrow_credits, paid_xp = escrow_xp,
         paid_scrap = escrow_scrap, payout_fraction = 1,
         pending_mutator_offer = '[]'::jsonb,
         active_mutators = '[]'::jsonb
   where id = v_run.id
   returning * into v_run;

  update public.active_actions
     set active_action = 'idle_standby', target_type = null,
         target_id = null, target_label = null, scene_key = null,
         notes = null, activity_payload = '{}'::jsonb,
         public_payload = '{}'::jsonb, updated_at = now()
   where user_id = _player_id and active_action = 'endless_run'
     and target_id = v_run.id::text;

  result := jsonb_build_object(
    'action_type', 'cc_end_endless_run',
    'ended', true,
    'run_id', v_run.id,
    'depth_reached', v_run.depth_reached,
    'payout', jsonb_build_object(
      'credits', v_run.paid_credits, 'xp', v_run.paid_xp,
      'scrap', v_run.paid_scrap, 'fraction', 1),
    'profile', public.cc_profile_snapshot(p),
    'run', public.cc_endless_run_snapshot(v_run)
  );

  insert into public.verified_action_ledger(user_id, action_type, idempotency_key, result_payload)
  values (_player_id, 'cc_end_endless_run', _nonce, result);

  return result;
end;
$$;

create or replace function public.cc_start_endless_run(
  _player_id uuid,
  _nonce text,
  _risk text,
  _prepared jsonb,
  _expected_fee bigint default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.profiles%rowtype;
  prior jsonb;
  result jsonb;
  v_fraction numeric := public.cc_economy_config_number('endlessDeathPayoutFraction', 0.5);
  v_fee_per_level numeric := public.cc_economy_config_number('endlessEntryFeePerLevel', 10);
  v_fee_cap numeric := public.cc_economy_config_number('endlessFeeEscalationCap', 8);
  v_runs_today bigint;
  v_fee bigint;
  v_run public.endless_runs%rowtype;
  v_old public.endless_runs%rowtype;
  v_abandoned jsonb := null;
  v_pay_credits bigint;
  v_pay_xp bigint;
  v_pay_scrap bigint;
  xp_state jsonb;
  next_consumables jsonb;
  con_key text;
  con_val integer;
  current_count integer;
  consumed_batches jsonb := '[]'::jsonb;
  consumed_one jsonb;
begin
  if _player_id is null then raise exception 'Authentication required'; end if;
  if _nonce is null or length(trim(_nonce)) < 8 then raise exception 'nonce is required'; end if;

  select result_payload into prior
    from public.verified_action_ledger
   where user_id = _player_id and idempotency_key = _nonce;
  if prior is not null then return prior || jsonb_build_object('idempotent_replay', true); end if;

  select * into p from public.profiles where id = _player_id for update;
  if not found then raise exception 'Profile not found'; end if;

  -- The Chamber takes living hunters only: a standing roaming death
  -- (0013) must be resolved first. Endless deaths themselves never
  -- write that record (containment ruling, header).
  if coalesce(p.death_state, '{}'::jsonb) <> '{}'::jsonb then
    raise exception 'Hunter is dead — resurrect before entering the Chamber';
  end if;

  -- Settle a still-active run first: abandoned at the death
  -- fraction. Its payout lands before the fee check, so a carried-out
  -- bank can fund the next entry. 0030: the abandonment is a run
  -- ending — the charge pool resets in the same update.
  select * into v_old from public.endless_runs
   where user_id = _player_id and status = 'active' for update;
  if found then
    v_pay_credits := floor(v_old.escrow_credits * v_fraction)::bigint;
    v_pay_xp := floor(v_old.escrow_xp * v_fraction)::bigint;
    v_pay_scrap := floor(v_old.escrow_scrap * v_fraction)::bigint;
    xp_state := public.cc_apply_xp(p.player_level, p.player_xp, v_pay_xp);
    update public.profiles
       set credits = credits + v_pay_credits,
           materials = jsonb_set(coalesce(materials, '{}'::jsonb), '{Scrap}', to_jsonb(coalesce((materials ->> 'Scrap')::bigint, 0) + v_pay_scrap), true),
           player_level = (xp_state ->> 'player_level')::integer,
           player_xp = (xp_state ->> 'player_xp')::bigint,
           action_skill_charge = 0,
           updated_at = now()
     where id = _player_id
     returning * into p;
    update public.endless_runs
       set status = 'abandoned', ended_at = now(),
           paid_credits = v_pay_credits, paid_xp = v_pay_xp,
           paid_scrap = v_pay_scrap, payout_fraction = v_fraction,
           pending_mutator_offer = '[]'::jsonb,
           active_mutators = '[]'::jsonb
     where id = v_old.id
     returning * into v_old;
    v_abandoned := jsonb_build_object(
      'run_id', v_old.id,
      'depth_reached', v_old.depth_reached,
      'payout', jsonb_build_object(
        'credits', v_pay_credits, 'xp', v_pay_xp, 'scrap', v_pay_scrap,
        'fraction', v_fraction));
  end if;

  -- Burn the prepared belt (boss-applier semantics exactly: validate
  -- against profiles.consumables, backfill legacy counts into 100%
  -- batches, consume through the batch path).
  next_consumables := coalesce(p.consumables, '{}'::jsonb);
  for con_key, con_val in
    select key, value::integer from jsonb_each_text(coalesce(_prepared, '{}'::jsonb))
  loop
    if con_val <= 0 then continue; end if;
    current_count := coalesce((next_consumables ->> con_key)::integer, 0);
    if current_count < con_val then
      raise exception 'Insufficient consumable quantity for %', con_key;
    end if;
    if not exists (
      select 1 from public.consumable_batches
       where owner_user_id = _player_id and consumable_type = con_key and quantity > 0
    ) then
      perform public.cc_add_consumable_batch(
        _player_id, con_key, current_count, 100, 'vendor', null, null,
        'admin_adjust',
        'Backfilled legacy count into 100% batch before endless belt burn',
        '{}'::jsonb);
    end if;
    consumed_one := public.cc_consume_consumable_batch(
      _player_id, con_key, con_val, 'endless', 'Endless Chamber entry belt',
      jsonb_build_object('mode', 'chaos_chamber'));
    consumed_batches := consumed_batches || jsonb_build_array(consumed_one);
    next_consumables := jsonb_set(next_consumables, array[con_key], to_jsonb(greatest(current_count - con_val, 0)), true);
  end loop;

  -- Entry fee: recomputed from live levers — perLevel × level,
  -- doubled per run already started today (UTC), capped. The
  -- route's _expected_fee is never charged.
  select count(*) into v_runs_today
    from public.verified_action_ledger
   where user_id = _player_id
     and action_type = 'cc_start_endless_run'
     and created_at >= (date_trunc('day', now() at time zone 'UTC') at time zone 'UTC');
  v_fee := (round(v_fee_per_level * greatest(1, p.player_level))
            * least(v_fee_cap, power(2, least(v_runs_today, 20))))::bigint;
  if p.credits < v_fee then
    raise exception 'Insufficient credits for endless entry fee';
  end if;

  update public.profiles
     set credits = credits - v_fee,
         consumables = next_consumables,
         updated_at = now()
   where id = _player_id
   returning * into p;

  insert into public.endless_runs (
    user_id, status, start_level, risk, prepared_consumables, entry_fee
  ) values (
    _player_id, 'active', p.player_level,
    coalesce(nullif(trim(_risk), ''), 'Balanced'),
    coalesce(_prepared, '{}'::jsonb), v_fee
  )
  returning * into v_run;

  -- Take the personal action slot (the cc_set_active_action upsert
  -- shape, written directly: this applier IS the transition).
  insert into public.active_actions as aa (
    user_id, active_action, started_at, completes_at, target_type,
    target_id, target_label, scene_key, notes, activity_payload,
    public_payload, last_heartbeat_at, public_visible, schema_version,
    updated_at
  ) values (
    _player_id, 'endless_run', now(), null, 'endless', v_run.id::text,
    'Chaos Chamber — Endless', 'endless:chaos_chamber',
    'Endless run in progress',
    jsonb_build_object('run_id', v_run.id, 'mode', 'chaos_chamber'),
    jsonb_build_object('activity_label', 'Endless — Chaos Chamber', 'scene_key', 'endless:chaos_chamber'),
    now(), true, 1, now()
  )
  on conflict (user_id) do update set
    active_action = excluded.active_action,
    started_at = excluded.started_at,
    completes_at = excluded.completes_at,
    target_type = excluded.target_type,
    target_id = excluded.target_id,
    target_label = excluded.target_label,
    scene_key = excluded.scene_key,
    notes = excluded.notes,
    activity_payload = excluded.activity_payload,
    public_payload = excluded.public_payload,
    last_heartbeat_at = excluded.last_heartbeat_at,
    public_visible = excluded.public_visible,
    schema_version = excluded.schema_version,
    updated_at = excluded.updated_at;

  result := jsonb_build_object(
    'action_type', 'cc_start_endless_run',
    'run', public.cc_endless_run_snapshot(v_run),
    'entry_fee', v_fee,
    'runs_started_today', v_runs_today + 1,
    'abandoned_settlement', v_abandoned,
    'consumed_batches', consumed_batches,
    'profile', public.cc_profile_snapshot(p)
  );

  insert into public.verified_action_ledger(user_id, action_type, idempotency_key, result_payload)
  values (_player_id, 'cc_start_endless_run', _nonce, result);

  return result;
end;
$$;

create or replace function public.cc_pick_endless_mutator(
  _player_id uuid,
  _nonce text,
  _mutator_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.profiles%rowtype;
  prior jsonb;
  result jsonb;
  v_run public.endless_runs%rowtype;
begin
  if _player_id is null then raise exception 'Authentication required'; end if;
  if _nonce is null or length(trim(_nonce)) < 8 then raise exception 'nonce is required'; end if;
  if _mutator_id is null or length(trim(_mutator_id)) = 0 then raise exception 'mutator id is required'; end if;

  select result_payload into prior
    from public.verified_action_ledger
   where user_id = _player_id and idempotency_key = _nonce;
  if prior is not null then return prior || jsonb_build_object('idempotent_replay', true); end if;

  select * into p from public.profiles where id = _player_id for update;
  if not found then raise exception 'Profile not found'; end if;

  select * into v_run from public.endless_runs
   where user_id = _player_id and status = 'active' for update;
  if not found then raise exception 'No active endless run'; end if;

  -- The pick validates against the run's STORED offer: a mutator
  -- that was never dealt to this run (or whose offer already
  -- resolved) is rejected — the client can never forge a contract.
  if not (coalesce(v_run.pending_mutator_offer, '[]'::jsonb) ? _mutator_id) then
    raise exception 'Mutator is not in the pending offer';
  end if;

  v_run.active_mutators := coalesce(v_run.active_mutators, '[]'::jsonb) || jsonb_build_array(_mutator_id);
  v_run.pending_mutator_offer := '[]'::jsonb;

  update public.endless_runs
     set active_mutators = v_run.active_mutators,
         pending_mutator_offer = v_run.pending_mutator_offer
   where id = v_run.id
   returning * into v_run;

  result := jsonb_build_object(
    'action_type', 'cc_pick_endless_mutator',
    'run_id', v_run.id,
    'mutator_id', _mutator_id,
    'active_mutators', v_run.active_mutators,
    'profile', public.cc_profile_snapshot(p),
    'run', public.cc_endless_run_snapshot(v_run)
  );

  insert into public.verified_action_ledger(user_id, action_type, idempotency_key, result_payload)
  values (_player_id, 'cc_pick_endless_mutator', _nonce, result);

  return result;
end;
$$;
