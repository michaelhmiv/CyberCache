-- CrazyGames identity (CrazyGames channel slice 6, PLAN section 4.7).
--
-- A CrazyGames user token carries a userId, a username and an avatar URL —
-- but no email. Accounts linked to a CrazyGames identity therefore hold
-- neither an email nor a password, which the B1 check constraint
-- auth_accounts_email_or_guest forbids. Following the 0002 precedent (the
-- password check was dropped when provider accounts made it wrong), this
-- migration drops that constraint: what makes an account legitimate is
-- enforced by the application — every account is a guest, holds an email,
-- or is created together with an auth_identities row in the same
-- loginWithIdentity flow.
--
-- The identity row also gains the provider display snapshot (username +
-- avatar URL from the verified token), refreshed on every verified login,
-- and cc_my_profile_summary surfaces the account's sign-in provider plus
-- that snapshot so any client can show the two-layer identity (Chef handle
-- for the world, provider identity at the Account door).

alter table auth_accounts drop constraint if exists auth_accounts_email_or_guest;

alter table auth_identities add column if not exists username text;
alter table auth_identities add column if not exists avatar_url text;

create or replace function public.cc_my_profile_summary(p_player_id uuid)
returns jsonb
language sql
stable
set search_path = public
as $$
  select jsonb_build_object(
    'user_id', p.id,
    'username', p.username,
    'display_name', p.display_name,
    'account_type', p.account_type,
    'has_username', p.username is not null,
    'username_updated_at', p.username_updated_at,
    'can_rename_at', p.username_updated_at + interval '7 days',
    'auth_provider', i.provider,
    'provider_display_name', i.username,
    'provider_avatar_url', i.avatar_url
  )
  from public.profiles p
  left join lateral (
    select provider, username, avatar_url
    from public.auth_identities
    where account_id = p.id
    order by created_at asc
    limit 1
  ) i on true
  where p.id = p_player_id;
$$;
