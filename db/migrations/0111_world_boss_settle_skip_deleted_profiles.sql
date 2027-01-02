-- Migration 0111: Skip deleted profiles during weekly world boss settlement
--
-- cc_settle_world_boss_week (0107) guarded the public.profiles update with
-- `if found`, but still inserted rows for missing user_ids into
-- world_boss_payouts and verified_action_ledger, failing the settlement job
-- with verified_action_ledger_user_id_fkey whenever a contributor's profile
-- had been deleted before the week closed.
--
-- Fix: lock and verify the contributor's profiles row at the top of the loop
-- and skip orphaned contributions cleanly so the week settles for all active
-- players.

create or replace function public.cc_settle_world_boss_week(_week text)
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
    select * into m from public.profiles where id = c.user_id for update;
    if not found then
      continue;
    end if;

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
      xp_state := public.cc_apply_xp(m.player_level, m.player_xp, v_total_xp);
      update public.profiles
         set credits = credits + v_total_credits,
             cache_tokens = cache_tokens + v_total_keys,
             player_level = (xp_state ->> 'player_level')::integer,
             player_xp = (xp_state ->> 'player_xp')::bigint
       where id = c.user_id;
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
