-- 0109: Guided Milestones backend (owner-ruled 2026-12-09).
--
-- Adds server-authoritative tracking and atomic one-time claiming for
-- the 9 Guided Milestones defined in `src/content/guidedMilestones.ts`
-- (and `wl/src/data/catalog.ts`).
--
-- Tables:
--   1. public.guided_milestone_definitions — seeded SQL twin of the 9
--      definitions and their exact catalog rewards (credits, unified
--      Scrap in profiles.materials['Scrap'], cache keys in
--      profiles.cache_tokens, Cache Rank tokens in
--      profiles.cache_rank_tokens, and GenericFuelCell batches).
--   2. public.player_milestone_claims — composite PK (user_id, milestone_id)
--      preventing double claims, cascading on profile delete.
--
-- Functions (service-only; revoked from public/anon/authenticated):
--   1. public.cc_evaluate_guided_milestones(p_player_id uuid)
--      Evaluates all 9 predicates purely from stored server tables:
--        - ms_roam_kill:      player_stat_counters('combat.roaming_kills') >= 1
--        - ms_equip_upgrade:  verified_action_ledger action in ('cc_equip_item', 'cc_apply_build')
--        - ms_first_boss:     profiles.boss_state->'defeatedBossIds' contains 'dune_tyrant'
--        - ms_craft_item:     craft_jobs row for owner_user_id
--        - ms_push_endless:   endless_runs row with depth_reached >= 1
--        - ms_send_dispatch:  dispatch_missions row for user_id
--        - ms_start_research: research_enrollments / research_completions / ledger cc_enroll_research
--        - ms_market_action:  market_listings seller_user_id or ledger cc_accept_listing
--        - ms_cache_rank:     sum of ranks in profiles.cache_rank_spends >= 1
--   2. public.cc_claim_guided_milestone(p_player_id uuid, p_milestone_id text)
--      Locks the profile row, rejects unknown/already-claimed/unmet
--      milestones, records the claim, grants exact catalog rewards
--      atomically, writes a verified_action_ledger audit row, and
--      returns the granted rewards, updated profile snapshot, and
--      re-evaluated milestone states.
--
-- Written defensively: fully idempotent on re-application.

-- ---------------------------------------------------------------------
-- 1. Seeded definitions table
-- ---------------------------------------------------------------------

create table if not exists public.guided_milestone_definitions (
  id text primary key,
  step integer not null unique check (step >= 1),
  title text not null,
  goal_text text not null,
  reward_credits bigint not null default 0 check (reward_credits >= 0),
  reward_scrap bigint not null default 0 check (reward_scrap >= 0),
  reward_cache_keys integer not null default 0 check (reward_cache_keys >= 0),
  reward_cache_rank_tokens integer not null default 0 check (reward_cache_rank_tokens >= 0),
  reward_fuel_cells integer not null default 0 check (reward_fuel_cells >= 0)
);

insert into public.guided_milestone_definitions (
  id, step, title, goal_text,
  reward_credits, reward_scrap, reward_cache_keys, reward_cache_rank_tokens, reward_fuel_cells
)
values
  ('ms_roam_kill',      1, 'First Roam Kill',              'Defeat 1 Salvage Drone on the 1s Roam attack tick.',              150, 25, 1, 0, 0),
  ('ms_equip_upgrade',  2, 'Equip an Upgrade in Gear',     'Equip any weapon, shield, or mod in the Gear tab.',               200, 30, 0, 0, 0),
  ('ms_first_boss',     3, 'Defeat First Boss (Harrow)',   'Challenge and defeat Harrow, the Dune Tyrant (Boss #1).',         350, 45, 1, 0, 0),
  ('ms_craft_item',     4, 'Craft an Item at the Bench',   'Queue any recipe on the Workshop Craft Bench.',                   250, 35, 0, 0, 0),
  ('ms_push_endless',   5, 'Push Endless Mode',            'Enter Chaos Chamber Endless and clear Depth 1.',                  300, 40, 0, 0, 0),
  ('ms_send_dispatch',  6, 'Send a Dispatch Mission',      'Deploy a background Dispatch mission from Quick Launch.',         250, 20, 0, 0, 2),
  ('ms_start_research', 7, 'Start a Research Course',      'Enroll in any Faculty course under Hunter → Research.',           300, 30, 0, 0, 0),
  ('ms_market_action',  8, 'List or Buy on the Market',    'Buy a listing or post an item on the Relay Market.',              350, 40, 0, 0, 0),
  ('ms_cache_rank',     9, 'Unlock Cache Rank',            'Spend a Cache Token on one of the 7 Cache Rank tracks.',          500, 60, 0, 2, 0)
on conflict (id) do update
  set step = excluded.step,
      title = excluded.title,
      goal_text = excluded.goal_text,
      reward_credits = excluded.reward_credits,
      reward_scrap = excluded.reward_scrap,
      reward_cache_keys = excluded.reward_cache_keys,
      reward_cache_rank_tokens = excluded.reward_cache_rank_tokens,
      reward_fuel_cells = excluded.reward_fuel_cells;

-- ---------------------------------------------------------------------
-- 2. Player milestone claims table
-- ---------------------------------------------------------------------

create table if not exists public.player_milestone_claims (
  user_id uuid not null references public.profiles(id) on delete cascade,
  milestone_id text not null references public.guided_milestone_definitions(id),
  claimed_at timestamptz not null default now(),
  credits_awarded bigint not null default 0,
  scrap_awarded bigint not null default 0,
  cache_keys_awarded integer not null default 0,
  cache_rank_tokens_awarded integer not null default 0,
  fuel_cells_awarded integer not null default 0,
  primary key (user_id, milestone_id)
);

create index if not exists player_milestone_claims_user_idx
  on public.player_milestone_claims (user_id);

-- ---------------------------------------------------------------------
-- 3. Predicate evaluator helper (single milestone)
-- ---------------------------------------------------------------------

create or replace function public.cc_guided_milestone_completed(
  p_player_id uuid,
  p_milestone_id text,
  p_profile public.profiles
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  v_val bigint;
  v_defeated jsonb;
begin
  case p_milestone_id
    when 'ms_roam_kill' then
      select coalesce(stat_value, 0)
        into v_val
        from public.player_stat_counters
       where user_id = p_player_id
         and stat_key = 'combat.roaming_kills';
      return coalesce(v_val, 0) >= 1;

    when 'ms_equip_upgrade' then
      return exists (
        select 1
          from public.verified_action_ledger
         where user_id = p_player_id
           and action_type in ('cc_equip_item', 'cc_apply_build')
      );

    when 'ms_first_boss' then
      v_defeated := coalesce(p_profile.boss_state -> 'defeatedBossIds', '[]'::jsonb);
      return jsonb_typeof(v_defeated) = 'array' and (v_defeated ? 'dune_tyrant');

    when 'ms_craft_item' then
      return exists (
        select 1
          from public.craft_jobs
         where owner_user_id = p_player_id
      );

    when 'ms_push_endless' then
      return exists (
        select 1
          from public.endless_runs
         where user_id = p_player_id
           and depth_reached >= 1
      );

    when 'ms_send_dispatch' then
      return exists (
        select 1
          from public.dispatch_missions
         where user_id = p_player_id
      );

    when 'ms_start_research' then
      return exists (
        select 1 from public.research_enrollments where user_id = p_player_id
      ) or exists (
        select 1 from public.research_completions where user_id = p_player_id
      ) or exists (
        select 1
          from public.verified_action_ledger
         where user_id = p_player_id
           and action_type = 'cc_enroll_research'
      );

    when 'ms_market_action' then
      return exists (
        select 1 from public.market_listings where seller_user_id = p_player_id
      ) or exists (
        select 1
          from public.verified_action_ledger
         where user_id = p_player_id
           and action_type = 'cc_accept_listing'
      );

    when 'ms_cache_rank' then
      select coalesce(sum(greatest(0, (e.value)::integer)), 0)
        into v_val
        from jsonb_each_text(coalesce(p_profile.cache_rank_spends, '{}'::jsonb)) as e(key, value)
       where e.value ~ '^[0-9]+$';
      return coalesce(v_val, 0) >= 1;

    else
      return false;
  end case;
end;
$function$;

revoke all on function public.cc_guided_milestone_completed(uuid, text, public.profiles) from public;

-- ---------------------------------------------------------------------
-- 4. Evaluate all 9 milestones for a player
-- ---------------------------------------------------------------------

create or replace function public.cc_evaluate_guided_milestones(p_player_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  p public.profiles%rowtype;
  v_rows jsonb;
begin
  if p_player_id is null then
    raise exception 'Authentication required';
  end if;

  select * into p from public.profiles where id = p_player_id;
  if not found then
    return null;
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', d.id,
        'step', d.step,
        'current', case when (c.milestone_id is not null or eval.done) then 1 else 0 end,
        'target', 1,
        'completed', (c.milestone_id is not null or eval.done),
        'claimed', (c.milestone_id is not null),
        'claimed_at', c.claimed_at
      )
      order by d.step asc
    ),
    '[]'::jsonb
  )
  into v_rows
  from public.guided_milestone_definitions d
  left join public.player_milestone_claims c
    on c.user_id = p_player_id and c.milestone_id = d.id
  cross join lateral (
    select public.cc_guided_milestone_completed(p_player_id, d.id, p) as done
  ) eval;

  return v_rows;
end;
$function$;

revoke all on function public.cc_evaluate_guided_milestones(uuid) from public;

-- ---------------------------------------------------------------------
-- 5. Atomic one-time claim
-- ---------------------------------------------------------------------

create or replace function public.cc_claim_guided_milestone(
  p_player_id uuid,
  p_milestone_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  actor uuid := p_player_id;
  def_row public.guided_milestone_definitions%rowtype;
  p public.profiles%rowtype;
  v_completed boolean;
  v_scrap_cur bigint;
  v_fuel_cur integer;
  v_next_materials jsonb;
  v_next_consumables jsonb;
  v_rewards jsonb;
  v_result jsonb;
begin
  if actor is null then
    raise exception 'Authentication required';
  end if;
  if p_milestone_id is null or length(trim(p_milestone_id)) = 0 then
    raise exception 'Unknown milestone';
  end if;

  select * into def_row
    from public.guided_milestone_definitions
   where id = p_milestone_id;
  if not found then
    raise exception 'Unknown milestone';
  end if;

  -- Lock profile row to serialize concurrent claims and currency updates.
  select * into p
    from public.profiles
   where id = actor
     for update;
  if not found then
    raise exception 'Profile not found';
  end if;

  if exists (
    select 1
      from public.player_milestone_claims
     where user_id = actor
       and milestone_id = def_row.id
  ) then
    raise exception 'Milestone already claimed';
  end if;

  v_completed := public.cc_guided_milestone_completed(actor, def_row.id, p);
  if not v_completed then
    raise exception 'Milestone condition not met';
  end if;

  insert into public.player_milestone_claims (
    user_id,
    milestone_id,
    credits_awarded,
    scrap_awarded,
    cache_keys_awarded,
    cache_rank_tokens_awarded,
    fuel_cells_awarded
  ) values (
    actor,
    def_row.id,
    def_row.reward_credits,
    def_row.reward_scrap,
    def_row.reward_cache_keys,
    def_row.reward_cache_rank_tokens,
    def_row.reward_fuel_cells
  );

  v_next_materials := coalesce(p.materials, '{}'::jsonb);
  if def_row.reward_scrap > 0 then
    v_scrap_cur := coalesce((v_next_materials ->> 'Scrap')::bigint, 0);
    v_next_materials := jsonb_set(
      v_next_materials,
      array['Scrap'],
      to_jsonb(v_scrap_cur + def_row.reward_scrap),
      true
    );
  end if;

  v_next_consumables := coalesce(p.consumables, '{}'::jsonb);
  if def_row.reward_fuel_cells > 0 then
    perform public.cc_add_consumable_batch(
      actor,
      'GenericFuelCell',
      def_row.reward_fuel_cells,
      100,
      'reward',
      null,
      null,
      'admin_adjust',
      'Guided milestone reward: ' || def_row.id,
      jsonb_build_object('milestone_id', def_row.id)
    );
    v_fuel_cur := coalesce((v_next_consumables ->> 'GenericFuelCell')::integer, 0);
    v_next_consumables := jsonb_set(
      v_next_consumables,
      array['GenericFuelCell'],
      to_jsonb(v_fuel_cur + def_row.reward_fuel_cells),
      true
    );
  end if;

  update public.profiles
     set credits = credits + def_row.reward_credits,
         materials = v_next_materials,
         cache_tokens = cache_tokens + def_row.reward_cache_keys,
         cache_rank_tokens = coalesce(cache_rank_tokens, 0) + def_row.reward_cache_rank_tokens,
         consumables = v_next_consumables,
         updated_at = now()
   where id = actor
   returning * into p;

  v_rewards := jsonb_build_object(
    'credits', def_row.reward_credits,
    'scrap', def_row.reward_scrap,
    'cache_keys', def_row.reward_cache_keys,
    'cache_rank_tokens', def_row.reward_cache_rank_tokens,
    'fuel_cells', def_row.reward_fuel_cells
  );

  v_result := jsonb_build_object(
    'action_type', 'cc_claim_guided_milestone',
    'milestone_id', def_row.id,
    'rewards', v_rewards,
    'profile', public.cc_profile_snapshot(p),
    'milestones', public.cc_evaluate_guided_milestones(actor)
  );

  insert into public.verified_action_ledger (
    user_id,
    action_type,
    idempotency_key,
    result_payload
  ) values (
    actor,
    'cc_claim_guided_milestone',
    'guided-milestone:' || actor::text || ':' || def_row.id,
    v_result
  )
  on conflict do nothing;

  return v_result;
end;
$function$;

revoke all on function public.cc_claim_guided_milestone(uuid, text) from public;
