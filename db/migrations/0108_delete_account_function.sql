-- 0108: restore cc_delete_account on databases that applied the original
-- 0104 before its PR #648 rebuild. Production Chef logs (2026-12-09)
-- show "function public.cc_delete_account(unknown) does not exist" —
-- POST /api/account/delete 500s for every account (App Store Guideline
-- 5.1.1(v) surface). This file re-asserts 0104 section 2 (FK detaches)
-- and section 3 (the function) verbatim; both are idempotent, so it is
-- safe on databases that already have them.

-- ---------------------------------------------------------------------
-- 0104 section 2 (verbatim): detach ON DELETE RESTRICT FKs on
-- historical market_listings / service_jobs
-- ---------------------------------------------------------------------

alter table public.market_listings
  alter column item_instance_id drop not null;

alter table public.market_listings
  drop constraint if exists market_listings_item_instance_id_fkey,
  add constraint market_listings_item_instance_id_fkey
    foreign key (item_instance_id)
    references public.item_instances(id)
    on delete set null;

alter table public.service_jobs
  alter column target_item_instance_id drop not null;

alter table public.service_jobs
  drop constraint if exists service_jobs_target_item_instance_id_fkey,
  add constraint service_jobs_target_item_instance_id_fkey
    foreign key (target_item_instance_id)
    references public.item_instances(id)
    on delete set null;

-- ---------------------------------------------------------------------
-- 0104 section 3 (verbatim): cc_delete_account
-- ---------------------------------------------------------------------

create or replace function public.cc_delete_account(p_account_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_exists boolean;
  v_job record;
  v_escrow record;
begin
  if p_account_id is null then
    raise exception 'Authentication required';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_account_id::text));

  select exists(select 1 from public.auth_accounts where id = p_account_id) into v_exists;
  if not v_exists then
    return false;
  end if;

  -- 4a. Cancel active market listings owned by this player so no buyer can
  --     purchase an item belonging to a deleted account.
  update public.market_listings
     set status = 'cancelled',
         item_instance_id = null
   where seller_user_id = p_account_id
     and status = 'active';

  -- Detach historical closed listings referencing items owned by this player.
  update public.market_listings
     set item_instance_id = null
   where item_instance_id in (
     select id from public.item_instances where owner_user_id = p_account_id
   );

  -- 4b. Unwind open/accepted/in-progress service jobs where this player is
  --     the PROVIDER so customer items and escrowed credits are never stranded.
  for v_job in
    select id, owner_user_id, target_item_instance_id, escrow_id
      from public.service_jobs
     where provider_user_id = p_account_id
       and status not in ('completed', 'cancelled')
     for update
  loop
    if v_job.escrow_id is not null then
      select * into v_escrow from public.escrow_records where id = v_job.escrow_id for update;
      if found and v_escrow.status = 'held' then
        update public.profiles
           set credits = credits + coalesce(v_escrow.held_credits, 0)
         where id = v_job.owner_user_id;
        update public.escrow_records
           set status = 'refunded', released_at = now()
         where id = v_escrow.id;
      end if;
    end if;

    if v_job.target_item_instance_id is not null then
      update public.item_instances
         set runtime_state = case when is_locked then 'locked' else 'available' end
       where id = v_job.target_item_instance_id
         and owner_user_id = v_job.owner_user_id
         and runtime_state = 'in_service';
    end if;

    update public.service_jobs
       set status = 'cancelled',
           provider_user_id = null
     where id = v_job.id;
  end loop;

  -- Cancel any active service jobs owned by this player & detach historical rows.
  update public.service_jobs
     set status = case when status in ('completed', 'cancelled') then status else 'cancelled' end,
         target_item_instance_id = null
   where owner_user_id = p_account_id
      or target_item_instance_id in (
           select id from public.item_instances where owner_user_id = p_account_id
         );

  -- 4c. Revoke all refresh tokens and delete auth_accounts (cascades profiles,
  --     item_instances, identities, refresh tokens, and owned child rows).
  update public.auth_refresh_tokens
     set revoked_at = now()
   where account_id = p_account_id
     and revoked_at is null;

  delete from public.auth_accounts where id = p_account_id;
  return true;
end;
$function$;
