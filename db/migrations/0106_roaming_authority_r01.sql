-- 0106 — Server-owned roaming authority & survival state (R01, #557).
--
-- Hardens the foreground roaming claim path in three ways:
--   1. Active-action enforcement under lock: cc_apply_chef_rewards now
--      rejects claims unless active_actions holds active_action =
--      'roaming_loot' with target_id matching _area_id (replacing the
--      0082 warning-only check).
--   2. Atomic DB wall-clock pacing: elapsed-time allowance moves out of
--      process-local handler memory into profiles.last_roaming_claim_at
--      and profiles.roaming_claim_banked_ticks, evaluated under the
--      profiles row lock against greatest(last_roaming_claim_at,
--      last_roaming_settled_at) so restarts, multi-instance deploys,
--      concurrent bursts, and post-settlement bursts cannot mint time.
--   3. Server-persisted foreground survival state: profiles.roaming_survival_state
--      is owned by the Chef across foreground claims and cleared
--      atomically on resurrection (cc_resurrect) and offline settlement
--      handoff; client-supplied body.survival is never trusted.

alter table public.profiles
  add column if not exists roaming_survival_state jsonb,
  add column if not exists last_roaming_claim_at timestamptz,
  add column if not exists roaming_claim_banked_ticks numeric(10, 4) not null default 4;

-- ---------------------------------------------------------------------
-- 1. cc_apply_chef_rewards restated from 0082_cache_lane_rebuild.sql
--    Drop the 14-arg overload first so no unhardened overload remains.
-- ---------------------------------------------------------------------
drop function if exists public.cc_apply_chef_rewards(
  uuid, bigint, bigint, bigint, integer, jsonb, jsonb, integer, bigint, text,
  numeric, numeric, numeric, numeric
);

create or replace function public.cc_apply_chef_rewards(
  _player_id uuid,
  _credits bigint,
  _scrap bigint,
  _xp bigint,
  _keys integer,
  _materials jsonb,
  _essences jsonb,
  _kills integer,
  _tick_count bigint,
  _area_id text,
  _scrap_remainder numeric default null,
  _credits_remainder numeric default null,
  _xp_remainder numeric default null,
  _keys_remainder numeric default null,
  _ticks integer default 1,
  _enforce_pacing boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.profiles%rowtype;
  result jsonb;
  xp_state jsonb;
  new_level integer;
  new_xp bigint;
  activity_row public.active_actions%rowtype;
  nonce_key text;
  prior jsonb;
  next_materials jsonb;
  next_essences jsonb;
  mat_key text;
  mat_val integer;
  ess_key text;
  ess_val integer;
  now_ts timestamptz;
  claimed_ticks integer;
  claim_ref_ts timestamptz;
  elapsed_ticks numeric;
  base_banked_ticks numeric;
  available_ticks numeric;
  next_banked_ticks numeric;
begin
  select * into p from public.profiles where id = _player_id for update;
  if not found then raise exception 'Profile not found'; end if;

  nonce_key := _player_id::text || ':chef:' || _tick_count::text;
  select vl.result_payload into prior
    from public.verified_action_ledger vl
   where vl.user_id = _player_id
     and vl.idempotency_key = nonce_key;
  if prior is not null then return prior; end if;

  if _tick_count <= p.last_claimed_tick then
    raise exception 'tick_count % is not after last claimed tick %', _tick_count, p.last_claimed_tick;
  end if;

  -- 0106: hard active-action enforcement under row lock.
  select * into activity_row
    from public.active_actions
   where user_id = _player_id
   for update;
  if not found or activity_row.active_action <> 'roaming_loot' then
    raise exception 'roaming_not_active: No active roaming activity'
      using errcode = 'P0001';
  end if;
  if coalesce(activity_row.target_id, '') <> coalesce(_area_id, '') then
    raise exception 'roaming_area_mismatch: Active roaming area % does not match requested area %',
      coalesce(activity_row.target_id, ''), coalesce(_area_id, '')
      using errcode = 'P0001';
  end if;

  -- 0106: atomic DB elapsed-time allowance under the profiles row lock.
  now_ts := now();
  claimed_ticks := greatest(1, least(20, coalesce(_ticks, 1)));
  if coalesce(_enforce_pacing, true) then
    -- Postgres GREATEST ignores NULL unless both are NULL.
    -- Including last_roaming_settled_at prevents a burst right after offline settlement.
    claim_ref_ts := greatest(p.last_roaming_claim_at, p.last_roaming_settled_at);
    if claim_ref_ts is not null then
      elapsed_ticks := greatest(0::numeric, extract(epoch from (now_ts - claim_ref_ts))::numeric / 3.0);
      if p.last_roaming_settled_at is not null
         and (p.last_roaming_claim_at is null or p.last_roaming_settled_at > p.last_roaming_claim_at) then
        base_banked_ticks := least(coalesce(p.roaming_claim_banked_ticks, 4::numeric), 2::numeric);
      else
        base_banked_ticks := coalesce(p.roaming_claim_banked_ticks, 4::numeric);
      end if;
      available_ticks := least(25::numeric, base_banked_ticks + elapsed_ticks);
      if claimed_ticks > available_ticks then
        raise exception 'claim_rate_limited: Claim arrived faster than tick cadence allows'
          using errcode = 'P0001';
      end if;
      next_banked_ticks := greatest(0::numeric, available_ticks - claimed_ticks);
    else
      next_banked_ticks := 4::numeric;
    end if;
  else
    next_banked_ticks := coalesce(p.roaming_claim_banked_ticks, 4::numeric);
  end if;

  xp_state := public.cc_apply_xp(p.player_level, p.player_xp, _xp);
  new_level := (xp_state ->> 'player_level')::integer;
  new_xp := (xp_state ->> 'player_xp')::bigint;

  next_materials := coalesce(p.materials, '{}'::jsonb);
  for mat_key, mat_val in
    select key, value::integer from jsonb_each_text(coalesce(_materials, '{}'::jsonb))
  loop
    next_materials := jsonb_set(next_materials, array[mat_key], to_jsonb(coalesce((next_materials ->> mat_key)::integer, 0) + mat_val), true);
  end loop;
  -- 0069: the claim's scrap leg lands in the unified materials stock.
  next_materials := jsonb_set(next_materials, '{Scrap}', to_jsonb(coalesce((next_materials ->> 'Scrap')::bigint, 0) + _scrap), true);

  next_essences := coalesce(p.essences, '{}'::jsonb);
  for ess_key, ess_val in
    select key, value::integer from jsonb_each_text(coalesce(_essences, '{}'::jsonb))
  loop
    next_essences := jsonb_set(next_essences, array[ess_key], to_jsonb(coalesce((next_essences ->> ess_key)::integer, 0) + ess_val), true);
  end loop;

  -- 0082: fragments abolished — whole keys land directly and the
  -- fractional key remainder banks (the UPDATE below).
  update public.profiles
     set credits = credits + _credits,
         credits_remainder = coalesce(_credits_remainder, credits_remainder),
         scrap_remainder = coalesce(_scrap_remainder, scrap_remainder),
         player_level = new_level,
         player_xp = new_xp,
         xp_remainder = coalesce(_xp_remainder, xp_remainder),
         cache_tokens = cache_tokens + _keys,
         cache_key_remainder = coalesce(_keys_remainder, cache_key_remainder),
         materials = next_materials,
         essences = next_essences,
         last_claimed_tick = _tick_count,
         last_roaming_settled_at = now_ts,
         last_roaming_claim_at = now_ts,
         roaming_claim_banked_ticks = next_banked_ticks,
         updated_at = now_ts
   where id = _player_id
   returning * into p;

  update public.active_actions
     set last_heartbeat_at = now_ts,
         activity_payload = coalesce(activity_payload, '{}'::jsonb) || jsonb_build_object('last_claim_ticks', claimed_ticks, 'last_claim_at', (extract(epoch from now_ts) * 1000)::bigint)
   where user_id = _player_id;

  result := jsonb_build_object(
    'action_type', 'cc_apply_chef_rewards',
    'profile', public.cc_profile_snapshot(p),
    -- 0014: the area this claim farmed, for the mastery trigger.
    'area_id', _area_id,
    'rewards', jsonb_build_object(
      'credits_awarded', _credits,
      'scrap_awarded', _scrap,
      'xp_awarded', _xp,
      'cache_keys_awarded', _keys,
      'materials', coalesce(_materials, '{}'::jsonb),
      'essences', coalesce(_essences, '{}'::jsonb),
      'kills_recorded', _kills
    )
  );

  -- 0034: lifetime kill record — this claim's kills land under the
  -- weapon the hunter currently holds (derived server-side).
  perform public.cc_record_kill_stats(_player_id, _kills);

  insert into public.verified_action_ledger(user_id, action_type, idempotency_key, result_payload)
  values (_player_id, 'cc_apply_chef_rewards', nonce_key, result);

  return result;
end;
$$;

revoke execute on function public.cc_apply_chef_rewards(
  uuid, bigint, bigint, bigint, integer, jsonb, jsonb, integer, bigint, text,
  numeric, numeric, numeric, numeric, integer, boolean
) from public;

-- ---------------------------------------------------------------------
-- 2. cc_resurrect restated from 0013_death_resurrection.sql
--    Atomically clears roaming_survival_state = null alongside
--    death_state so the next roaming claim starts a fresh life.
-- ---------------------------------------------------------------------
create or replace function public.cc_resurrect(
  _player_id uuid,
  _nonce text,
  _method text,
  _paid_cost bigint,
  _free_timer_ms bigint
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := _player_id;
  p public.profiles%rowtype;
  prior jsonb;
  nonce_key text;
  death jsonb;
  died_at_ms bigint;
  now_ms bigint;
  free_ready_at_ms bigint;
  cost bigint := 0;
  cleared_entry jsonb;
  result jsonb;
begin
  if actor is null then raise exception '_player_id is required'; end if;
  if _nonce is null or length(trim(_nonce)) < 8 then
    raise exception 'nonce is required (min 8 chars)';
  end if;
  if _method is null or _method not in ('free', 'paid') then
    raise exception 'method must be ''free'' or ''paid''';
  end if;

  nonce_key := actor::text || ':resurrect:' || _nonce;
  select vl.result_payload into prior
    from public.verified_action_ledger vl
   where vl.user_id = actor
     and vl.idempotency_key = nonce_key;
  if prior is not null then
    return prior || jsonb_build_object('idempotent_replay', true);
  end if;

  perform pg_advisory_xact_lock(hashtext(actor::text));

  select * into p from public.profiles where id = actor for update;
  if not found then raise exception 'Profile not found'; end if;

  death := coalesce(p.death_state, '{}'::jsonb);
  if not (death ? 'diedAtMs') then
    return jsonb_build_object('resurrected', false, 'reason', 'no_death_recorded');
  end if;
  died_at_ms := (death ->> 'diedAtMs')::bigint;

  if _method = 'free' then
    -- Server-clock validation: the DB's now(), not the caller's.
    now_ms := (extract(epoch from now()) * 1000)::bigint;
    free_ready_at_ms := died_at_ms + greatest(0, coalesce(_free_timer_ms, 0));
    if now_ms < free_ready_at_ms then
      return jsonb_build_object(
        'resurrected', false,
        'reason', 'free_not_ready',
        'diedAtMs', died_at_ms,
        'freeReadyAtMs', free_ready_at_ms
      );
    end if;
  else
    -- Paid: the route derived _paid_cost from the shared price rule
    -- over the recorded death area; here it is only ever CHARGED —
    -- balance-checked and deducted in the same transaction that
    -- clears the death state.
    cost := greatest(0, coalesce(_paid_cost, 0));
    if coalesce(p.credits, 0) < cost then
      return jsonb_build_object(
        'resurrected', false,
        'reason', 'insufficient_credits',
        'cost', cost,
        'credits', coalesce(p.credits, 0)
      );
    end if;
  end if;

  cleared_entry := jsonb_build_object(
    'monsterId', coalesce(death ->> 'monsterId', ''),
    'monsterName', coalesce(death ->> 'monsterName', ''),
    'areaId', coalesce(death ->> 'areaId', ''),
    'at', died_at_ms
  );

  update public.profiles
     set credits = credits - cost,
         death_state = '{}'::jsonb,
         roaming_survival_state = null,
         updated_at = now()
   where id = actor
   returning * into p;

  result := jsonb_build_object(
    'resurrected', true,
    'method', _method,
    'creditsCharged', cost,
    'death', cleared_entry,
    'deathLog', coalesce(p.death_log, '[]'::jsonb),
    'profile', public.cc_profile_snapshot(p)
  );

  insert into public.verified_action_ledger(user_id, action_type, idempotency_key, result_payload)
  values (actor, 'cc_resurrect', nonce_key, result);

  return result;
end;
$$;

revoke execute on function public.cc_resurrect(uuid, text, text, bigint, bigint) from public;
