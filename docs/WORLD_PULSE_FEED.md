# World Pulse Feed

The first World Pulse surface is a read-only profile panel derived from real current state.

## What it uses

The feed derives entries from:

- current active activity
- player level and XP
- defeated boss IDs
- strongest weapon currently in inventory
- passive workshop queue state

## What it does not do

The feed does not mint rewards, roll loot, simulate events, or invent social activity.

It is a presentation layer over state the app already owns.

## Future server path

A multiplayer world pulse should eventually read from a server event ledger or server-safe projection of verified actions. That future feed should be based on real boss defeats, cache opens, legendary drops, craft completions, and activity transitions.

## Server path — shipped (migration 0109, Engagement PR-12)

The future path above is live. `GET /api/world-pulse` projects real
verified server milestones — no new event table; the projection
folds records the server already owns:

- **World Boss tier breaches** — `cc_apply_world_boss_attempt`
  ledger rows that cleared at least one tier (the highest tier the
  attempt burned through, keyed by week + tier).
- **The Chamber depth record** — the deepest ended Endless run and
  the hunter who most recently reached it.
- **Legendary drops** — Legendary `item_instances` at creation,
  named by their generated item name.

The fold is one shared pure function
(`projectWorldPulseMilestones` in `src/content/worldPulse.ts`);
the Pg store fetches raw rows and the in-memory store folds its
seed, so the two can never disagree. The payload is sanitized by
construction: hunter display names (`display_name ?? username ??
'Vault Runner'`) and content facts only — milestone ids are opaque
(kind + FNV-1a of the natural key), and no raw player, run, or item
id reaches the wire. The NPC market account never projects.

The strip renders inside the Dashboard's existing **Now** panel
(`WorldPulseMilestones` in `DashboardDeck.tsx`) — no new Home deck
block (DESIGN.md §4 Scarcity Rule).

### Salutes

`POST /api/world-pulse/salute` is the one write. The body carries
intent only — a milestone id and a nonce; identity comes from the
JWT and the recipient is resolved from the projection inside the
store, never from the request. `cc_salute_world_pulse` (0109,
service-only) applies it atomically:

- nonce-idempotent — a replayed nonce returns the original outcome
  and never mints twice (the `verified_action_ledger` row
  `world-pulse-salute:{saluter}:{nonce}` is the record);
- one salute per hunter per milestone;
- self-salutes refused (a self-tip would be a faucet);
- daily-capped per saluter by lever (`worldPulseSaluteDailyCap`,
  default 3);
- the tip is minted to the recipient's credits by lever
  (`worldPulseSaluteTipCredits`, default 25) — **credits only,
  never cores, keys, or XP** — and metered as
  `credits_minted_world_pulse_salutes` / `world_pulse_salutes_given`
  in `docs/ECONOMY.md`.

Salute facts live in `public.world_pulse_salutes` (one row per
salute); the feed's counts join from it.
