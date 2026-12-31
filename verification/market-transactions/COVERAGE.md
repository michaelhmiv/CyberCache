# Coverage record — market transactions verification

- **Property:** A market trade moves exactly the listed goods and
  price between buyer and seller, exactly once — nothing created,
  nothing destroyed beyond the documented market fee, no matter how
  calls interleave or repeat.
- **Route:** property-test the real PL/pgSQL code on a real Postgres
  (no verifier exists for PL/pgSQL; no hand-model is verified).
- **Sync commit:** `d224fee90317f3ccfd0ba94f26434c6305b98529`
  (master, at generation 2026-12-30). The sync commit moves forward
  only after a human/agent re-confirms the verification describes
  the code at the new commit — never as a side effect of a passing
  run (see `maintain_formal_verification_skill`).

## Covered files and functions

| File | Function / surface | Role in the property |
|---|---|---|
| `db/migrations/0099_whole_skins.sql` (~line 1984) | `public.cc_accept_listing(p_player_id, nonce, listing_id)` | The trade itself: idempotency check, advisory lock, buyer/listing row locks, guards, fee math, debit/credit, delivery, ledger insert — one transaction. Latest full definition in the chain. |
| `db/migrations/0099_whole_skins.sql` (~line 1842) | `public.cc_market_create(p_player_id, nonce, item_id, price_credits)` | Gear listing creation + Scrap deposit escrow. |
| `db/migrations/0099_whole_skins.sql` (~line 2214) | `public.cc_market_cancel(p_player_id, nonce, listing_id)` | Cancel: escrow return, deposit burn. |
| `db/migrations/0087_scrap_portfolio.sql` (§7–§8) | `public.cc_market_create_material(...)`, `public.cc_market_create_core(...)` | Stack listing creation (material / legendary core escrow). Latest definitions in the chain. |
| `db/migrations/0087_scrap_portfolio.sql` (§6) | `public.cc_market_create_consumable(...)` | Consumable batch listing creation (escrow). Latest definition in the chain. |
| `db/migrations` (whole chain 0001–0110) | schema + helpers (`verified_action_ledger`, `cc_economy_config_number`, `cc_jsonb_add_int`, `cc_add_consumable_batch`, `can_use_player_economy`, …) | Applied in filename order to build the real database the functions run against. |
| `src/server/writes/store.ts` (~line 2137) | `acceptListing` (and sibling market wrappers) | In scope as the calling shape (one RPC per transaction); not itself executed by the harness. |

Supporting real paths exercised transitively: fee lever
`marketFeeRate` via `cc_economy_config_number`, Cache Rank proceeds
bonus via `cc_cache_rank_bonus_fraction` (zero in fixtures), deposit
lever `marketListingDepositScrap` (default 25).

## Bounds (as shipped)

- ≤ 4 players per scenario; kinds: gear, material, consumable, core.
- Prices 1..100000 credits (log-uniform).
- ≤ 8 simultaneous accepts per race in the bound; generator races
  ≤ 4 distinct buyers plus a same-buyer/same-nonce pair race.
- 240 seeded scenarios per CI run (default), ≤ 12 generated
  operations per scenario plus forced opening/closing probes.
- One-command rerun: `gh workflow run formal-verification-market.yml`
  then `gh run download` for the `fv-market-evidence` artifact.

## Not covered

Vehicle / cosmetic / skin / essence / fragment listing delivery;
nonzero fee-reduction and Cache Rank bonus inputs; NPC listings;
the TypeScript/HTTP layer; listing expiry; non-market RPCs. See
`README.md` for the full list and the reasoning.
