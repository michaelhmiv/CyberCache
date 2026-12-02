# CyberCache Economy Operations

Meters and live tuning levers for the credit economy (migration
`0018_economy_observability.sql`). The economy's truth is the
`verified_action_ledger`: every credit that exists entered or left
through a ledger-recorded action, so the daily meters are a pure
recompute over the ledger plus `item_instances` — no separate
counters to drift.

## Meters

`POST /api/jobs/daily-heartbeat` (the existing 06:00 UTC cron) now
also recomputes **economy metrics for yesterday (UTC) plus the six
days before it** into `public.economy_metrics`, one row per UTC day.
Each day is a full recompute with an upsert, so re-running the
heartbeat — or backfilling after a missed day — is idempotent and
never double-counts. A metrics failure is reported in the heartbeat
response (`economyMetrics.error`) and never fails the snapshot job.

### Metrics dictionary

| Column | Meaning |
|---|---|
| `credits_minted_roaming` | Foreground roaming claims (`cc_apply_chef_rewards` → `rewards.credits_awarded`) |
| `credits_minted_boss` | Boss victories, **grossed up**: the ledger's `attempt.creditsGained` is already net of the entry fee, so the meter adds `entry_fee` back on victories |
| `credits_minted_offline` | Offline settlements (`cc_settle_offline_roaming` → `rewards.credits_awarded`; unsettled rows mint nothing) |
| `credits_minted_other` | Legacy idle claims (`cc_idle_claim`), legacy roaming claims (`cc_claim_roaming_rewards`), and new-account bundles (`cc_initial_bundle` — a flat 5,000-credit grant recorded as a literal in the function, so the meter counts rows × 5,000). From migration 0031 it also folds the Cache Rank Silver Tongue market uplift: Σ `market_fee.cache_rank_proceeds_bonus` over the day's `cc_accept_listing` rows (the uplift is minted to the seller; the fee share stays destroyed in `credits_destroyed_market_fees`) |
| `credits_minted_vendor_buyback` | Vendor buyback payouts (`cc_vendor_sell` → `total_payout`, migration 0020). The vendor counter creates these credits, so they are a mint; gross vendor sink stays in `credits_destroyed_vendor` and the counter's net is the difference |
| `credits_minted_login_streak` | Daily login-streak credit grants (Σ `credits_awarded` over `cc_login_streak_claim` rows, migration 0036). A real faucet — it folds into `credits_minted_total`. Sized small by design: a tier-1 week pays 1,900 credits ≈ 2 hours of baseline roaming (15 cr/min), spread over 7 days; the tier-5 ceiling week pays 5,700 |
| `credits_minted_world_boss` | Weekly World Boss settlement credits (Σ `credits_awarded` over `cc_settle_world_boss_week` rows, migration 0107). A real faucet — it folds into `credits_minted_total`. Bounded by construction: the personal ladder tops out at 6,200 credits per player-week (milestone 5, before the `worldBossRewardScalar` lever) and the communal leg pays 300 credits × tiers cleared per contributor |
| `world_boss_attempts` | World boss attempts per day (count of `cc_apply_world_boss_attempt` rows, migration 0107). Each attempt is also capped per player per UTC day by `worldBossDailyAttemptCap` (default 10), counted from the same ledger inside the applier |
| `world_boss_tiers_cleared` | Overkill tiers cleared per day (Σ `tiers_cleared` over `cc_apply_world_boss_attempt` rows, migration 0107). Drives the communal payout leg at settlement; escalation is infinite, so this meter is the week's engagement depth signal |
| `credits_minted_world_pulse_salutes` | World Pulse salute tips minted to milestone hunters (Σ `credits_awarded` over `cc_salute_world_pulse` rows, migration 0109). A real faucet — it folds into `credits_minted_total`. Bounded by construction: each salute mints only the `worldPulseSaluteTipCredits` lever (default 25) to the RECIPIENT, saluters are capped per UTC day by `worldPulseSaluteDailyCap` (default 3), one salute per hunter per milestone, self-salutes refused — the theoretical ceiling is tip × cap × saluting players per day, and the tip mints credits ONLY, never cores, keys, or XP |
| `world_pulse_salutes_given` | Salutes given per day (count of `cc_salute_world_pulse` rows, migration 0109). The social-pulse engagement signal; nonce replays write no row and never count |
| `credits_minted_contracts` | Contracts-board credit grants (Σ `credits_awarded` over `cc_claim_contract_reward` + `cc_claim_contract_set_bonus` rows, migration 0042). A real faucet — it folds into `credits_minted_total`, never into `_other`. Design budget: ≤ ~10% of daily mint — watch this column against `credits_minted_total`; a breach means contract rewards are out-pacing play and `contractRewardScalar` should come down |
| `contracts_claimed` | Contract claims per day (count of `cc_claim_contract_reward` rows; set-bonus rows are not claims) |
| `contracts_expired_unclaimed` | Instances whose window closed still `active`, counted on the window-end day (daily sets: period = day − 1; weekly sets: period = day − 7). The forfeiture meter — claims vs expiries is the board's completion pressure gauge |
| `contract_rerolls` | Rerolls per day (count of `cc_reroll_contract` rows, free and paid) |
| `contract_keys_awarded` | Cache keys paid by weekly full-set bonuses (Σ `cache_keys_awarded` over `cc_claim_contract_set_bonus` rows). Bounded by construction: ≤ 1/player/week at defaults |
| `scrap_destroyed_contract_rerolls` | Scrap destroyed by paid rerolls (Σ `scrap_charged` over `cc_reroll_contract` rows) — a sink, recorded on the reroll ledger row |
| `credits_destroyed_dispatch_rerolls` | Credits destroyed by dispatch board re-deals (Σ `credits_charged` over `cc_reroll_dispatch_board` rows, migration 0068) — the dispatch reroll sink breakout (escalating price, capped per UTC day); folds into `credits_destroyed_total` |
| `scrap_minted_salvage` | Scrap minted by applying the salvage rate to items (migration 0071): Σ `scrap_award` over `cc_recycle_item` rows only (migration 0104 — a `cc_recycle_batch` row's `scrap_award` is the sum of its per-item `cc_recycle_item` rows, so counting batch rows too double-counted batch salvage), plus the boss Second Opinion auto-scrap — Σ `scrap_awarded` over `cc_apply_boss_attempt` rows (the attempt's top-level field, credited through the attempt's scrap delta) |
| `scrap_minted_roaming` | The roaming scrap trickle wherever it is paid: Σ `rewards.scrap_awarded` over `cc_apply_chef_rewards` + `cc_settle_offline_roaming` (the same trickle paid in arrears) + legacy `cc_claim_roaming_rewards` rows |
| `scrap_minted_dispatch` | Σ `payout.scrap` over `cc_dispatch_settle` rows |
| `scrap_minted_endless` | Σ `payout.scrap` over `cc_end_endless_run` + `cc_apply_endless_encounter` rows, plus Σ `abandoned_settlement.payout.scrap` over `cc_start_endless_run` rows (an abandoned run's escrow pays out on the next start) |
| `scrap_minted_bundle` | The starter bundle's +500 Scrap: 500 × count of `cc_initial_bundle` rows (the bundle result carries no scrap field, counted as a literal exactly like the bundle's credits inside `credits_minted_other`) |
| `scrap_minted_total` | Sum of the five scrap faucets |
| `scrap_destroyed_crafting` | Scrap destroyed by crafting: the 'Scrap' leg of the materials fold (Σ `job.escrow_inputs` + `job.escrow_catalyst` over `cc_enqueue_craft_job` rows, − Σ `refunded_inputs` over `cc_cancel_craft_job` rows) **plus** tint escrows (Σ `job.escrow_inputs` 'Scrap' over `cc_enqueue_tint_job` rows — the brief names tint a crafting burn). Floored at 0. Note the scope difference: `materials_destroyed_crafting` does NOT include tint enqueues; this scalar is the scrap-complete view |
| `scrap_destroyed_total` | `scrap_destroyed_crafting` + `scrap_destroyed_reforge` + `scrap_destroyed_contract_rerolls` (the two single-purpose scrap sinks keep their own columns) |
| `net_scrap_change` | `scrap_minted_total` − `scrap_destroyed_total` — the daily report's net scrap line. Market trades carry no scrap breakout: a trade moves Scrap between players and burns none of it (the fee is credits-side), so the market is net-zero for scrap by construction |
| `credits_minted_total` | Sum of the four sources |
| `credits_destroyed_market_fees` | The market sale fee destroyed on completed player sales (`cc_accept_listing` → `market_fee.fee_credits`; NPC sales are exempt and record 0) |
| `credits_destroyed_vendor` | NPC vendor purchases (`cc_vendor_buy` → `total_price`) |
| `credits_destroyed_resurrection` | Revive charges (`cc_resurrect` → `creditsCharged`) |
| `credits_destroyed_respec` | Skill retrains (`cc_retrain` → `total_price`) |
| `credits_destroyed_boss_entry_fees` | Every boss attempt's `entry_fee`, win or lose |
| `credits_destroyed_boss_death_fees` | Defeat charges beyond the entry fee (`attempt.creditsLost − entry_fee` on defeats) |
| `credits_destroyed_total` | Sum of the six sinks |
| `net_credit_change` | Minted total − destroyed total. Sustained large positives = inflation; watch this first |
| `legendaries_roaming` / `_boss` / `_cache` | Legendary `item_instances` created that day, by `payload.sourceTag` (`World Drop` / `Boss Drop` / `Cache-Forged`). Offline-generated drops carry `World Drop`, so they count as roaming. Event legendaries are in none of the three (and not in the total) |
| `market_listings_created` | `cc_market_create` rows |
| `market_sales` / `market_volume` | Completed sales (`cc_accept_listing`) and Σ sale price |
| `market_median_price` | Median sale price (`percentile_cont(0.5)`); `null` on a day with no sales |
| `market_median_by_rarity` | Same median per item rarity, as jsonb — the pricing baseline other systems compare against |
| `cache_keys_from_ads` | Rewarded-ad key claims (`cc_claim_rewarded_cache_key`). **Legacy since 0037:** the claim function is dropped and no new rows are written; the fold survives so pre-lane history keeps counting |
| `cache_boxes_opened_free` | Cache openings resolved free that day (`cc_make_item` rows with `result_payload.payment = 'free'`, migration 0037) — the daily free box. **Historical since 0082:** the free box is abolished; no new rows resolve free |
| `cache_keys_from_roaming` | Whole cache keys paid by roaming/offline claims (Σ `rewards.cache_keys_awarded` over claim/settle rows, migration 0082). The roaming faucet at the `cacheKeyChance` lever (0.00012/tick default ≈ 1 key per ~7 roaming-equivalent hours), settled through the silent remainder on `profiles.cache_key_remainder`. Keys are not credits — this meter never enters the minted/destroyed totals |
| `cache_boxes_opened_ad` | Cache openings paid by a watch-ad attestation (`payment = 'ad'`, migration 0037) |
| `cache_boxes_opened_key` | Cache openings paid with a key (`payment = 'key'`, migration 0037). Pre-0037 `cc_make_item` rows carry no payment and count here — every historical opening was key-paid (or the free box, indistinguishable in the old payload) |
| `cache_keys_from_leaderboards` | Cache keys paid by weekly-leaderboard settlement (Σ `cache_keys_awarded` over `cc_leaderboard_settlement` rows, migration 0035). A deliberate separate key source: leaderboard keys join the stock and buy ad-free openings (every opening is paid since 0082 — no daily budget). Keys are not credits — this meter never enters the minted/destroyed totals. Ceiling by construction: 4 races/week × 6 podium keys = 24 keys/week across the whole player base |
| `cache_keys_from_login_streak` | Cache keys paid by the daily login streak (Σ `cache_keys_awarded` over `cc_login_streak_claim` rows, migration 0036). A third deliberate key source, metered distinctly from the ad lane and from leaderboard keys: one key per completed 7-day cycle, never scaled by tier — ceiling by construction: ≤1 key/week/player |
| `cache_fragments_from_login_streak` | Cache fragments paid by the daily login streak (Σ `fragments_awarded` over `cc_login_streak_claim` rows, migration 0036). **Historical since 0082:** fragments are abolished; new claims record 0 and this meter reads 0 on every day after the rebuild |
| `research_enrollments_started` | Course enrollments started that day (count of `cc_enroll_research` rows, migration 0038). One active enrollment per player, so this is also the count of players who committed credits to the education track that day |
| `research_courses_completed` | Course completions settled that day (count of `cc_research_complete` rows, migration 0038). Settlement is lazy (read-triggered), so a completion lands on the day it is first observed at/after its completes_at — the count is exact, the day attribution follows observation |
| `research_credits_destroyed` | Enrollment fees destroyed that day (Σ `cost_credits` over `cc_enroll_research` rows, migration 0038). Research is the game's largest structured credit sink: 310,000 cr across the 12-course catalog (77,500 per faculty), charged and destroyed at enroll — completion pays nothing back and cancel refunds nothing, so the sink lands exactly once per enrollment. Folds into `credits_destroyed_total` |
| `standing_points_awarded` | jsonb `{turn_in: {manufacturer: points}, drip: {manufacturer: points}}` (migration 0043). Turn-in points fold from `cc_turn_in_item` ledger rows; drip points fold from the `manufacturer_standing_daily` counter table (the accrual writes no per-claim ledger rows by design). Standing is reputation, not currency — it never folds into the credit totals; this meter exists to watch earn rates per ladder (a ladder out-earning the others is a content signal, not an economy bug — R6 keeps the ladders independent) |
| `standing_items_destroyed` | Items destroyed at the Rep Desk that day: `cc_turn_in_item` rows + tribute items on `cc_rank_up_manufacturer` rows. Deliberately separate from `legendaries_salvaged` — a turned-in Legendary mints NO cores and pays NO scrap, so it must never enter the salvage meters |
| `standing_tribute_credits_destroyed` | Rank-up tribute credits destroyed that day (Σ `tribute_credits` over `cc_rank_up_manufacturer` rows, migration 0043). 410,000 cr per full ladder at scalar 1.0 (R7). A component of `standing_credits_destroyed`; folds into `credits_destroyed_total` |
| `standing_credits_destroyed` | All Rep Desk credit destruction that day: tributes + `cc_standing_buy` + `cc_standing_order_weapon` totals. Folds into `credits_destroyed_total` (the tribute component is NOT double-counted — it is inside this total, with `standing_tribute_credits_destroyed` as its breakout) |
| `standing_orders_fulfilled` | Signature Orders persisted that day (count of `cc_standing_order_weapon` rows, migration 0043). Hard-bounded by design: ≤ 6/week/player (one per manufacturer per ISO week, rank 5 only) |
| `standing_rank_ups` | jsonb by manufacturer: rank grants that day (count of `cc_rank_up_manufacturer` rows grouped by `manufacturer`, migration 0043) |
| `slot_pulls` | Data Slots pulls that day (count of `cc_slot_pull` rows, migration 0049). Bounded per player by the `slotDailyPullCap` lever (100/day at default) — a day's total is also a player-count read on the machine's reach **RETIRED by 0074 (Data Slots removed): the column stays for history and reads 0 on every day after the removal** |
| `slot_credits_wagered` | Σ `bet_credits` over the day's `cc_slot_pull` rows. The machine's gross sink: every wager is destroyed at the pull. Folds into `credits_destroyed_total` **RETIRED by 0074 (Data Slots removed): the column stays for history and reads 0 on every day after the removal** |
| `slot_credits_paid` | Σ `payout.credits_paid` over the day's `cc_slot_pull` rows — credit prizes only (kickback / break-even / triple / ten-spot / jackpot). Identical to `credits_minted_slots`; folds into `credits_minted_total` **RETIRED by 0074 (Data Slots removed): the column stays for history and reads 0 on every day after the removal** |
| `slot_bundles_paid` | Vendor bundles paid that day (count of `cc_slot_pull` rows with outcome `vendor_bundle`). In-kind value ≈ 2× bet at vendor prices, minted as flat-100% staple batches (`slot_bundle` consumable events) — no credit value enters the totals **RETIRED by 0074 (Data Slots removed): the column stays for history and reads 0 on every day after the removal** |
| `slot_fragments_paid` | Σ `payout.fragments_paid` over the day's `cc_slot_pull` rows — fragment-drop prizes (5) plus key→fragment fallbacks (5). Fragments are not credits and never enter the totals **RETIRED by 0074 (Data Slots removed): the column stays for history and reads 0 on every day after the removal** |
| `slot_keys_paid` | Cache keys minted by the machine that day (count of `cc_slot_pull` rows with `payout.key_paid`). Each was charged against the winner's daily cache budget (0037) at payout. Keys are not credits — this meter never enters the minted/destroyed totals. Ceiling by construction: 100 pulls × 0.15% ≈ 0.15 keys/day for a max-grind player **RETIRED by 0074 (Data Slots removed): the column stays for history and reads 0 on every day after the removal** |
| `slot_fragment_fallbacks` | Key outcomes that paid 5 fragments instead because the winner's daily cache budget was exhausted (count of `cc_slot_pull` rows with `payout.key_fallback`, migration 0049). A rising count means the machine is out-pulling the cache budget — the consolation working as designed, not a leak **RETIRED by 0074 (Data Slots removed): the column stays for history and reads 0 on every day after the removal** |
| `credits_minted_slots` | Slot credit payouts (Σ `payout.credits_paid` over `cc_slot_pull` rows, migration 0049). A real faucet — it folds into `credits_minted_total`, never into `_other`. Design shape (R9 strict table): credit RTP exactly 50.5%, derived from the seeded `slot_machine` odds table — at 1,000 cr wagered, ~505 cr returns as credits **RETIRED by 0074 (Data Slots removed): the column stays for history and reads 0 on every day after the removal** |
| `credits_destroyed_slots` | The NET slot sink memo: `slot_credits_wagered − slot_credits_paid`, floored at 0 per day (migration 0049). A breakout only — it does NOT fold into `credits_destroyed_total` separately: the totals take the gross flows (`slot_credits_wagered` destroyed, `credits_minted_slots` minted), so `net_credit_change` stays the true credit delta. Expected ≈ 495 cr destroyed per 1,000 wagered **RETIRED by 0074 (Data Slots removed): the column stays for history and reads 0 on every day after the removal** |
| `cache_opens` | Cache opens (`cc_make_item`) |
| `cache_fragments_awarded` | Σ `rewards.cache_fragments_awarded` over claim/settle/legacy-roaming rows. **Historical since 0082:** fragments are abolished — new claim payloads carry `cache_keys_awarded` instead (see `cache_keys_from_roaming`) and this meter reads 0 on every day after the rebuild |
| `craft_jobs_completed` | Craft jobs whose last unit completed that day (`craft_jobs.completed_at`, migration 0024) |
| `craft_units_completed` | Individual units settled that day (job outputs stamped with their completion instant) |
| `craft_xp_awarded` | Σ player XP paid by craft completions that day (the occupation faucet; compare against roaming XP to audit the 70–85% band) |
| `materials_destroyed_crafting` | jsonb by material id: escrow consumed at enqueue minus cancel refunds, netted per day from the craft ledger rows. This is the crafting sink — refining inputs and recipe inputs leave supply here |
| `extraction_passes` | Extraction passes finalized that day (Σ `passes_completed` over `cc_apply_extraction` ledger rows, migration 0033) |
| `extraction_xp_awarded` | Σ player XP paid by extraction passes that day (the second occupation faucet; audit against `craft_xp_awarded` and roaming XP for the 0.75 peg) |
| `materials_minted_extraction` | jsonb by material id: units minted by extraction finds that day, aggregated per id across the payload's `finds_materials` and `finds_essences` (disjoint id spaces). The mint mirror of `materials_destroyed_crafting` — the supply side of the crafter economy |
| `refined_units_produced` | Refined/composite material units created by refine jobs that day (the sink's other side: 10 in → 8–10 out) |
| `gear_items_crafted` | `item_instances` created that day with `payload.origin = 'crafted'` (gear frames; never Legendary by construction) |
| `crafted_market_sales` / `crafted_market_volume` | Completed market sales whose listing was a crafted batch or a crafted-origin item, and Σ their prices — the crafter-economy pulse (specialization proof tracking) |
| `repair_jobs_posted` | Repair-board jobs posted that day (migration 0025; counted at posting) |
| `repair_jobs_completed` | Repair jobs reaching a terminal settlement that day (`service_jobs.completed_at`) |
| `repair_points_restored` | Σ condition points actually restored by board jobs settled that day (the work the XP prices) |
| `repair_credits_volume` | Σ gross service payouts (paid part only; refunds never move) |
| `repair_fees_destroyed` | Σ service fees destroyed at settlement — these also fold into `credits_destroyed_total` |
| `repair_kits_consumed` | Patch kits burned that day across BOTH lanes (board jobs + timed self-repair units) |
| `repair_xp_awarded` | Σ player XP paid by board settlements (2/point restored at the default lever) |
| `shieldtech_jobs_posted` | Shield-tech board jobs posted that day (migration 0044; counted at posting) |
| `shieldtech_jobs_completed` | Shield-tech jobs reaching a terminal settlement that day (`service_jobs.completed_at`, `profession_id = 'shield_tech'`) |
| `shieldtech_points_calibrated` | Σ calibration points actually applied by board jobs settled that day (the work the XP prices) |
| `shieldtech_credits_volume` | Σ gross shield-tech payouts (paid part only; refunds never move) |
| `shieldtech_fees_destroyed` | Σ service fees destroyed at shield-tech settlement — these also fold into `credits_destroyed_total` |
| `shieldtech_cores_consumed` | Calibration cores burned that day across BOTH lanes (board jobs + timed self-recalibration units) |
| `shieldtech_xp_awarded` | Σ player XP paid by board settlements (0.25/point calibrated at the default lever) |
| `legendaries_salvaged` | Legendary items destroyed by salvage that day (`cc_recycle_item` rows whose result item is Legendary). A DESTRUCTION meter — deliberately separate from the `legendaries_*` creation meters above; a legendary is counted once at creation (by source) and once here when it dies, never twice in the same meter |
| `legendary_cores_minted` | Σ `cores_award` over the day's `cc_recycle_item` rows — cores enter supply only when a Legendary is salvaged (migration 0026) |
| `legendary_cores_spent` | Σ `escrow_cores` over the day's `cc_enqueue_craft_job` rows − Σ `cores_refunded` over the day's `cc_cancel_craft_job` rows + Σ `cores_charged` over the day's `cc_reforge_item` rows (migration 0027) — cores that left player balances for a spend: catalyst escrows (held, refundable on cancel) plus reforge charges (destroyed outright). Each core is counted exactly once; the reforge share is broken out in `legendary_cores_destroyed_reforge` below |
| `reforges_completed` | Count of the day's `cc_reforge_item` rows (migration 0027) |
| `scrap_destroyed_reforge` | Σ `scrap_charged` over the day's `cc_reforge_item` rows — scrap destroyed by reforge (a scrap meter, never a credits meter: it does not enter `credits_destroyed_total`) |
| `legendary_cores_destroyed_reforge` | Σ `cores_charged` over the day's `cc_reforge_item` rows — the destroyed share of `legendary_cores_spent`, broken out so the reforge sink reads separately from catalyst escrow |
| `endless_runs_started` | Count of the day's `cc_start_endless_run` rows (migration 0028) |
| `endless_runs_ended` | Runs ended that day: `cc_end_endless_run` rows with `ended` true + `cc_apply_endless_encounter` rows whose `run_status` closed the run (`died` / `banked` at the depth cap). Abandoned runs end inside a start row and are counted in `endless_deepest_depth` / payouts but have no separate ending row |
| `endless_encounters_cleared` | Count of the day's victorious `cc_apply_endless_encounter` rows |
| `endless_deepest_depth` | Deepest `depth_reached` among runs ENDED that day (bank rows, closing encounter rows, and `abandoned_settlement` payloads inside start rows) |
| `endless_credits_paid` | Σ run-end payouts (`payout.credits` on end/encounter rows + `abandoned_settlement.payout.credits` on start rows). A real faucet: folds into `credits_minted_total` |
| `endless_xp_paid` | Same shape for XP — metered here only (XP is not a credits meter) |
| `endless_fees_destroyed` | Σ `entry_fee` over the day's `cc_start_endless_run` rows — destroyed at entry; folds into `credits_destroyed_total` |
| `endless_milestone_drops` / `endless_milestone_drops_by_rarity` | Count of milestone drops recorded on the day's encounter rows, total and as a rarity → count map |
| `cache_rank_tokens_granted` | Σ `tokens_granted` over the day's `cc_cache_rank_grant` rows (migration 0031) — level-derived grants only; the watermark + ledger key make replays invisible here (a replay inserts no row) |
| `cache_rank_tokens_spent` | Σ `cost` over the day's `cc_cache_rank_spend` rows — the token sink; lifetime granted − spent should track Σ `profiles.cache_rank_tokens` |

Transfers are not mints or sinks: a market sale's principal moves
buyer → seller (only the destroyed fee leaves supply), and repair
service payments (migration 0025) move escrow → mechanic the same
way — owners escrow the full price at posting, completion pays in
full, every other terminal state pays pro-rata for points actually
restored, and the shared market fee is destroyed from the paid part
(Darknet Broker's reduction applies; Market Manipulator's does not —
no item changes hands). The dormant 0004 `cc_item_job_finish` flow
is deleted.

### Price intelligence (migration 0019)

The daily `market_median_by_rarity` above covers gear sales only
(it keys off the sold item's rarity). Per-item pricing truth for
every listing kind lives in the price-stats fold
(`src/lib/market/priceStats.ts`, served at
`GET /api/market/price-stats?keys=…` to signed-in players): sales
group by the identity key stamped on each listing at creation —
gear: type/category + rarity + 10-level band; consumables: type +
quality band; materials: the material id — and compare on UNIT
price (listing price ÷ quantity), so stack sizes never distort a
median. The same fee (`marketFeeRate` lever + skill reductions)
applies to consumable and material sales; their completions land in
the same ledger rows, so the meters above count them unchanged.

## Levers

Live values live in `public.economy_config` (key → jsonb value).
Every change goes through `cc_set_economy_config`, which upserts the
value and appends the old/new pair to the append-only
`public.economy_config_history`. TypeScript consumers read through
the ONE accessor, `src/server/economy/config.ts` (`EconomyConfig`,
≤60 s in-memory cache — a change lands within a minute, no
redeploy). A key with no row resolves to its code default; a stored
value that fails validation is ignored; a database read failure
serves the last good snapshot or the defaults — config can never
take the game down.

| Key | Default | Safe range | Consumers |
|---|---|---|---|
| `marketFeeRate` | 0.05 | 0 – 1 | `cc_accept_listing` reads the table itself (`cc_economy_config_number('marketFeeRate', 0.05)`, clamped 0..1); the TS mirror (`src/lib/market/marketFee.ts`) takes the rate from the accessor-driven provider where wired |
| `bossDedicatedChance` | 0.10 | 0 – 1 | Verify-boss route stamps it onto `BossAttemptRequest.economy`; the Chef uses it over `BOSS_DEDICATED_DROP_CHANCE` |
| `cacheKeyChance` | 0.00012 | 0 – 1 | The roaming cache-key faucet (0082, replacing `fragmentChance`): claim + settle-offline routes stamp it onto `ClaimRequest.economy`; the Chef accrues it per tick into the silent key remainder (activity-module bonuses still multiply on top). 0.00012/tick ≈ 0.144 keys/hour |
| `rematchEscalationCap` | 8 | 1 – 64 (integer) | Verify-boss route passes it to `escalatedBossFee` — **the charged fee is the truth**. Client prep-panel displays use the shipped default (×8) and are advisory only |
| `roamingLegendaryScalar` | 1.0 | 0 – 5 | Claim + settle-offline routes stamp it onto `ClaimRequest.economy`; the Chef multiplies the Legendary entry of the area's `dropPoolRarityWeights` on a copy at roll time. The area tables are constants and are never edited |
| `vehicleYieldScalar` | 1.0 | 0 – 3 | Claim + settle-offline routes stamp it onto `ClaimRequest.economy`; the Chef multiplies the equipped vehicle's yield bonus by it (`1 + (baseYield − 1) × (1 + yieldAffixPct) × conditionFraction × vehicleYieldScalar`). 0 parks every vehicle at ×1.0 without touching the class table in `src/lib/vehicles/vehicles.ts` |
| `vendorBuybackRate` | 0.4 | 0 – 0.9 | `cc_vendor_sell` reads the table itself (`cc_economy_config_number('vendorBuybackRate', 0.4)`, clamped 0..0.9); the TS mirror (`src/server/writes/memory.ts`) takes the rate from a provider where wired. The catalog it pays against is `src/lib/vendor/catalog.ts` (SQL twin `cc_vendor_catalog`, migration 0020) |
| `craftXpRate` | 0.775 | 0.70 – 0.85 (**hard band**: validation clamps into it; the occupation law's crafting-vs-roaming XP ratio can never leave 70–85% via config) | Craft settlers (`cc_settle_craft_jobs` via `cc_craft_unit_xp`; TS twin `src/content/crafting.ts` `craftUnitXp`) — read live at each unit's completion |
| `craftTimeScalar` | 1.0 | 0.5 – 2.0 | Craft enqueue (SQL + TS twin) — snapshotted into each job's unit duration at enqueue |
| `craftQualityShift` | 0 | −10 – +10 | Quality bounds at completion (`cc_craft_quality_bounds`; TS twin `craftQualityBounds`) — shifts both bounds |
| `gearTemperBaseChance` | 0.05 | 0 – 0.30 | Gear-frame completion (temper draw count) — +0.01 per gear-mastery level from the same formula, read live at completion |
| `refineBaseYield` | 0.80 | 0.50 – 1.00 | Refine completion — yield rate = base + 0.004 × refining mastery level (cap 1.00), read live at completion |
| `repairWorkRateBase` | 20 | 1 – 200 | Repair work rate (condition points/hour at mastery 1) — snapshotted into self-repair unit durations at enqueue and board-job snapshots at accept (migration 0025) |
| `repairMasterySpeedPerLevel` | 0.02 | 0 – 0.1 | Work-rate multiplier per repair-mastery level above 1 (speed factor caps ×2.0); snapshotted with the rate |
| `repairMasteryEfficiencyPerLevel` | 0.02 | 0 – 0.1 | Per-kit restoration multiplier per repair-mastery level above 1 (caps ×1.5); snapshotted with the rate |
| `serviceXpPerPoint` | 2 | 0 – 10 (integer) | Player XP per condition point actually restored on board jobs, paid once at settlement (partial jobs included) |
| `repairAbandonWindowHours` | 48 | 1 – 720 (integer) | Owner reclaim window: an accepted job with no progress for this long can be reclaimed (settles pro-rata, outcome `abandoned`) |
| `repairListingExpiryDays` | 7 | 1 – 30 (integer) | Unaccepted board listings expire and refund in full after this many days |
| `shieldTechWorkRateBase` | 500 | 50 – 5000 | Shield-tech work rate (calibration points/hour at mastery 1) — snapshotted into self-recalibration unit durations at enqueue and board-job snapshots at accept (migration 0044; rules owner `src/content/shieldTech.ts`) |
| `shieldTechMasterySpeedPerLevel` | 0.02 | 0 – 0.1 | Work-rate multiplier per shield-tech-mastery level above 1 (speed factor caps ×2.0); snapshotted with the rate |
| `shieldTechMasteryEfficiencyPerLevel` | 0.02 | 0 – 0.1 | Per-core capacity multiplier per shield-tech-mastery level above 1 (caps ×1.5); snapshotted with the rate |
| `shieldTechXpPerPoint` | 0.25 | 0 – 2 | Player XP per calibration point actually applied on board jobs, paid once at settlement (partial jobs included) |
| `shieldTechAbandonWindowHours` | 48 | 1 – 720 (integer) | Owner reclaim window for shield-tech jobs: an accepted job with no progress for this long can be reclaimed (settles pro-rata, outcome `abandoned`) |
| `shieldTechListingExpiryDays` | 7 | 1 – 30 (integer) | Unaccepted shield-tech listings expire and refund in full after this many days |
| `reforgeScrapScalar` | 1.0 | 0 – 5 | Multiplier on the reforge scrap cost (salvage value × 3 × scalar; migration 0027). `cc_reforge_item` reads the table itself (`cc_economy_config_number('reforgeScrapScalar', 1)`); the TS pricing mirror is `src/content/reforge.ts` `reforgeCostFor`, fed live values through a provider where wired |
| `reforgeLegendaryCoreCost` | 2 | 0 – 8 (integer) | Flat legendary cores charged when reforging a Legendary-rarity item (0027); other rarities never pay cores |
| `endlessHpGrowth` | 1.12 | 1 – 1.5 | Endless enemy health/shield/armor multiplier per depth, compounding (0028); rules owner `src/content/endless.ts` |
| `endlessDpsGrowth` | 1.10 | 1 – 1.5 | Endless enemy DPS multiplier per depth, compounding (0028) |
| `endlessXpPerLevel` | 6 | 0 – 50 | Escrow XP per endless encounter, per encounter level (before the +4%/depth reward growth) — vs a boss victory's 50/level for a discrete fee-charged attempt |
| `endlessCreditsPerLevel` | 22 | 0 – 200 | Escrow credits per endless encounter, per encounter level — vs a boss victory's 150/level gross |
| `endlessScrapPerLevel` | 0.5 | 0 – 10 | Escrow scrap per endless encounter, per encounter level |
| `endlessRewardDepthGrowth` | 0.04 | 0 – 0.25 | Additive per-depth growth on per-encounter escrow rewards |
| `endlessDeathPayoutFraction` | 0.5 | 0 – 1 | Fraction of escrow paid when an endless run ends in death (or abandonment at re-entry); banking pays 1.0. `cc_apply_endless_encounter` / `cc_start_endless_run` read the table themselves |
| `endlessEntryFeePerLevel` | 10 | 0 – 100 | Endless entry fee base, per player level; doubled per run started today (UTC) up to `endlessFeeEscalationCap`. `cc_start_endless_run` recomputes and charges its own figure |
| `endlessFeeEscalationCap` | 8 | 1 – 64 (integer) | Cap on the endless entry-fee escalation multiplier |
| `endlessMilestoneLegendaryPerDepth` | 0.10 | 0 – 1 | Milestone-drop Legendary rarity-weight growth per depth (weight multiplier 1 + rate × depth, capped ×10) |
| `endlessMilestoneEpicPerDepth` | 0.05 | 0 – 1 | Milestone-drop Epic rarity-weight growth per depth (multiplier capped ×5) |
| `endlessMaxDepth` | 250 | 10 – 1000 (integer) | Hard endless depth cap — reaching it banks the run in full (anti-pathology valve) |
| `cacheRankTokensPerLevel` | 1 | 0 – 3 (integer) | Cache Rank tokens per level gained (0031); entitlement is recomputed from the watermark, so a raise never re-pays old levels |
| `cacheRankMilestoneBundleBase` | 5 | 0 – 25 (integer) | Cache Rank bundle at the first milestone (L10); bundle at milestone k = base + step × (k − 1) |
| `cacheRankMilestoneBundleStep` | 5 | 0 – 25 (integer) | Growth between milestone bundles (defaults give +5/+10/+15/+20/+25 at L10/25/50/75/100; total earnable at defaults = 174) |
| `cacheRankCostBase` | 1 | 1 – 10 (integer) | Cache Rank cost of a track's first ranks: cost(next at r) = round(base + growth × floor(r / 2)) |
| `cacheRankCostGrowth` | 1 | 0 – 2 | Cost growth per rank pair (defaults: 1,1,2,2,3,3,4,4,5,5 = 30/track; full menu 210 > 174 earnable) |
| `cacheRankCreditsPerRank` | 0.01 | 0 – 0.02 | Greed: +credits earn fraction per rank (×10 ranks = +10% max), multiplied LAST in the Chef rates |
| `cacheRankXpPerRank` | 0.01 | 0 – 0.02 | Fast Learner: +XP fraction per rank — Chef rates + craft/repair completion XP in both twins |
| `cacheRankScrapPerRank` | 0.01 | 0 – 0.02 | Salvage Hound: +scrap fraction per rank |
| `cacheRankDamagePerRank` | 0.005 | 0 – 0.01 | Heavy Hand: +damage fraction per rank (+5% max) — Chef derived DPS + the boss sim seam |
| `cacheRankMaxHpPerRank` | 0.01 | 0 – 0.02 | Thick Skin: +max HP fraction per rank (+10% max) on base HP only; shield HP is never scaled |
| `cacheRankCacheQualityPerRank` | 0.02 | 0 – 0.04 | Cache Optimizer: +cache quality per rank (+0.20 max) — non-minimum rarity weights × (1 + q) in `cc_make_item` + the TS draw twin; shares the lane with the `cacheQuality` skill effect |
| `cacheRankMarketProceedsPerRank` | 0.005 | 0 – 0.01 | Silver Tongue: +fraction of POST-FEE proceeds per rank (+5% max), minted to the seller in `cc_accept_listing` + the TS fee mirror; NPC listings exempt |
| `streakCreditScalar` | 1.0 | 0 – 3 | Scalar on every daily login-streak credit grant (0036). `cc_record_login_streak_day` reads the table itself (`cc_economy_config_number('streakCreditScalar', 1)`, clamped 0..3, floored after scaling); the content owner is `src/content/loginStreak.ts`. 0 turns streak credits off without touching the ladder |
| `worldBossRewardScalar` | 1.0 | 0 – 3 | Scalar on every Weekly World Boss credit/XP payout (personal ladder + communal leg), read by `cc_settle_world_boss_week` via `cc_economy_config_number`. Cache keys NEVER scale. 0 turns boss payouts off without touching the race. Content owner: `src/content/worldBoss.ts` |
| `worldBossDailyAttemptCap` | 10 | 1 – 100 | Max world boss attempts per player per UTC day, counted from the attempt ledger inside `cc_apply_world_boss_attempt` (replays don't consume the cap) |
| `worldBossTierScalingFactor` | 1.6 | 1.1 – 3 | Overkill Escalation growth: Tier N+1 HP = round(Tier N HP × factor), applied inside the attempt applier under the cycle row lock |
| `worldBossTier1HpFactor` | 4.5 | 1 – 10 | Adaptive Tier 1 HP factor: max(participants, floor) × median attempt damage × factor, snapshotted when a cycle is created |
| `worldBossWeeklyKeyCap` | 3 | 0 – 10 | Cap on communal cache keys per player per week (1 key per 3 tiers cleared, capped). Personal milestone keys are outside this cap and never scale |
| `worldBossMinParticipants` | 8 | 1 – 100 | Participant floor in the adaptive Tier 1 HP formula (the ratified max(participants, 8)) |
| `worldBossColdStartMedianDamage` | 40000 | 1000 – 1000000 | Fallback median attempt damage for the Tier 1 HP formula when the prior week's median is missing or below it (cold start / thin telemetry) |
| `worldPulseSaluteTipCredits` | 25 | 0 – 500 (integer) | Credits minted to a World Pulse milestone's hunter per salute (0109), read by `cc_salute_world_pulse` via `cc_economy_config_number`. The tip is the whole salute economy: it is minted fresh to the recipient, never debited from the saluter. 0 turns salute tips off without touching the feed. Content owner: `src/content/worldPulse.ts` |
| `worldPulseSaluteDailyCap` | 3 | 0 – 20 (integer) | Max salutes one hunter may give per UTC day, counted from `world_pulse_salutes` inside `cc_salute_world_pulse` (nonce replays don't consume the cap). Content owner: `src/content/worldPulse.ts` |
| `streakFragmentScalar` | — | — | **Retired by 0082** with the fragment currency (the row is deleted from `economy_config` by the migration). The day-7 cache key was never scaled by any lever — it stays 1 per completed cycle by construction |
| `contractRewardScalar` | 1.0 | 0 – 2 | Contracts board (0042): scalar on every contract credit reward AND the full-set bonuses. Priced AT ISSUANCE into the instance's frozen `reward` (the set bonus prices at claim); a later move never reprices an issued contract. `cc_contract_terms` / `cc_claim_contract_reward` read it via `cc_economy_config_number('contractRewardScalar', 1)`, clamped 0..2; the content owner is `src/content/contracts.ts` (fragment legs abolished by 0082) |
| `contractTargetScalar` | 1.0 | 0.5 – 2 | Contracts board (0042): scalar on every contract target, priced at issuance into the frozen instance. Same read pattern (`cc_economy_config_number('contractTargetScalar', 1)`, clamped 0.5..2) |
| `contractDailyCount` | 3 | 1 – 5 (integer) | Contracts board (0042): contracts on the daily board. Read by `cc_issue_contracts` at issuance (clamped 1..5) |
| `contractWeeklyCount` | 5 | 1 – 8 (integer) | Contracts board (0042): contracts on the weekly board. Read by `cc_issue_contracts` at issuance (clamped 1..8) |
| `contractRerollScrapDaily` | 100 | 0 – 1,000 (integer) | Contracts board (0042): scrap DESTROYED by a non-free daily reroll (the first reroll per set is free). Read by `cc_reroll_contract` (clamped 0..1000); the destruction meters as `scrap_destroyed_contract_rerolls` |
| `contractRerollScrapWeekly` | 400 | 0 – 5,000 (integer) | Contracts board (0042): scrap DESTROYED by a non-free weekly reroll. Read by `cc_reroll_contract` (clamped 0..5000) |
| `contractWeeklyKeys` | 1 | 0 – 3 (integer) | Contracts board (0042): cache keys in the weekly full-set bonus — the contracts system's ONLY key source, hard-bounded by the weekly cadence (≤ 3/week at the clamp ceiling, 1 at default). Read by `cc_claim_contract_reward` (clamped 0..3); meters as `contract_keys_awarded` |
| `researchDurationScalar` | 1.0 | 0.5 – 2 | Research (0038): multiplies catalog course durations AT ENROLL ONLY — the result snapshots into the enrollment, so moving the lever never moves a running course. `cc_enroll_research` reads the table itself (`cc_economy_config_number('researchDurationScalar', 1)`, clamped 0.5..2); the content owner is `src/content/research.ts` |
| `researchCostScalar` | 1.0 | 0.5 – 3 | Research (0038): multiplies catalog course costs AT ENROLL ONLY (floored, snapshotted, destroyed at enroll). Same read pattern as `researchDurationScalar`. No lever touches an unlock magnitude — those are content, like skill node values |
| `standingScrapDivisor` | 10 | 2 – 50 | Manufacturer Standing (0043): turn-in award divisor — standing = round(item scrap value / divisor), minimum 1. Read by `cc_turn_in_item` via `cc_economy_config_number('standingScrapDivisor', 10)`, clamped 2..50; the content owner is `src/content/manufacturerStanding.ts` |
| `standingPerKill` | 1 | 0 – 10 | Manufacturer Standing (0043): use-drip points per recorded kill with that manufacturer's weapon equipped as primary (foreground claims AND offline settlement). Read by `cc_accrue_manufacturer_standing` (default 1); points floor per accrual |
| `standingDripDailyCap` | 100 | 0 – 1,000 (integer) | Manufacturer Standing (0043): per-manufacturer daily cap on drip points (UTC day). Turn-ins are uncapped; this caps only the passive drip, so the 25,000-point rank-5 threshold stays a long road (~127 days of maxed drip alone at defaults, before turn-ins) |
| `standingTributeScalar` | 1.0 | 0 – 3 | Manufacturer Standing (0043): multiplies rank-up tribute credit costs (rounded at charge). Read by `cc_rank_up_manufacturer`. The item tributes (Rare+/Epic+ items at ranks 3–5) are content, never levered |
| `standingOrderPrice` | 150,000 | 0 – 10,000,000 (integer) | Manufacturer Standing (0043): Signature Order price, destroyed at order. Read by `cc_standing_order_weapon` (clamped 0..10,000,000) |
| `standingOrderEnabled` | 1 | 0 – 1 (integer) | Manufacturer Standing (0043): Signature Order kill switch. 0 refuses new orders server-side; standing, ranks, and every other desk op are unaffected |

Skill-based fee reductions (Darknet Broker, Market Manipulator)
apply multiplicatively **after** the levered rate, in both the SQL
and TS paths. Service payments (0025) take the Darknet Broker
reduction only — no item changes hands, so Market Manipulator does
not apply.

## Pulling a report / moving a lever

Both endpoints sit behind the same `x-chef-job-secret` gate as the
job routes and are not mounted when `CHEF_JOB_SECRET` is unset.
They are operator surface only — never player-visible, no client UI.

```bash
# Last 14 days of metrics + effective lever values (days: 1..90)
curl -s https://chef-production.up.railway.app/api/admin/economy?days=14 \
  -H "x-chef-job-secret: $CHEF_JOB_SECRET"

# Move one lever (validated; unknown keys and out-of-range → 400)
curl -s -X POST https://chef-production.up.railway.app/api/admin/economy/config \
  -H "x-chef-job-secret: $CHEF_JOB_SECRET" \
  -H 'content-type: application/json' \
  -d '{"key": "marketFeeRate", "value": 0.08}'
```

The response echoes the full effective config after the write. For
history: `select * from public.economy_config_history order by changed_at desc;`

## Watching for abuse: repair-board self-dealing (live, migration 0025)

The repair board is live, and per Michael's ruling self-dealing is
NOT blocked upfront (same-account self-accept is refused; alts are
a **detection** problem, not new schema): repair completions land
in the same verified ledger as everything else, and the repair
meters above make wash volume visible per day. The detection query
shape is: per provider, repair-job
completions grouped by counterparty — flag providers whose volume
concentrates on one or two counterparties, whose charged prices sit
far from the day's `market_median_by_rarity`-style medians for
comparable work, or whose completion cadence is machine-regular.
The meters in this doc provide the economy-wide baselines those
deviations are measured against. No new tables are needed when the
repair slice lands.

Shield-tech services (migration 0044) inherit this discipline
unchanged: same-account self-accept is refused, nothing else is
blocked upfront, and the `shieldtech_*` meters above plus the
board's per-rarity median credits-per-1,000-points guidance are
the baselines wash volume is measured against. The one hard rule
the lane adds is not economic at all: recalibrating a Legendary
shield to Standard behavior is refused outright (DECISIONS R8) —
the one behavior swap that would let a recalibration destroy value
instead of moving it.

## Roaming-variance levers (migration 0023, visual overhaul slice)

The roaming event system (§2 of the overhaul brief) is economy
surface and rides the same lever registry:

| Lever | Default | Range | Meaning |
|---|---|---|---|
| `eventChanceBase` | 0.05 | 0..0.15 | Per-tick roaming event roll. 0 silences events. Hard ceiling = the brief's 15% clamp. |
| `eventValueBudgetPct` | 0.08 | 0..0.5 | The anti-leak budget the event tables were authored against: expected event value per tick ≤ this fraction of a plain tick's value (`eventValuePerTick` vs `plainTickValue` in `src/content/roamingEvents.ts`, asserted in tests). |
| `hotAreaMaterialBonus` | 0.2 | 0..1 | Extra material-find chance in the day's hot area. |
| `eliteEscalationChance` | 0.18 | 0..1 | Chance an elite rotating into the kill cycle escalates into the area's named elite (HP ×3, Epic-floor drop). |
| `hotAreaYieldBonus` | 0.1 | 0..1 | Yield bonus in the hot area (danger also ×1.15 — a code constant, `HOT_AREA_DANGER_MULTIPLIER`). |
| `absoluteOfflineCapHours` | 24 | 1..24 (int) | The AFK ceiling: effective cap = min(earned tier + keystone, user limiter, this). |

Deliberately NOT levers: `lootBeaconEventBonus` / `scannerEventBonus`
(their sources of truth are the consumable defs and vehicle affix
rolls the Chef already reads) and `eliteRarityFloor` (an enum —
Epic — not a number; it lives in `roamingEvents.ts` as a constant).
Fragments once gained a second faucet from events (cache finds,
storm doubling, elite bonus). Migration 0082 abolished fragments
entirely: events pay credits/scrap/XP only, and the roaming faucet
pays whole keys at `cacheKeyChance` (above).

## Legendary cores (migration 0026, collections slice)

Cores are the sink-loop currency for duplicate/unwanted legendaries:
they are minted ONLY by salvaging Legendary gear and are priced to
stay scarce.

**Yield** (`legendaryCoreYieldFor` in `src/content/collections.ts`;
the SQL inside `cc_recycle_item` mirrors it and parity tests pin the
two): 1 base for any Legendary, +1 at item level 25, +1 at item
level 50, +1 for a weapon carrying a legendary effect — range 1–4.
Nothing multiplies cores: Market Crash's 4× and the Scavenger
salvage skills are SCRAP economy (their defs say "scrap value"), and
they compose with the core yield by leaving it untouched.

**Scarcity math:** roaming legendary weights were cut to ×0.1 in the
tuning slice, so legendaries arrive slowly; a low-level non-weapon
legendary — the common salvage — yields exactly 1 core, and even the
single most valuable salvage in the game (a level-50+ effect weapon)
yields 4. Core-priced spends are denominated in whole cores per unit
(the crafting catalyst below; reforge next), so every spend costs at
least one whole legendary.

**Spends in this slice:** the Legendary Core Catalyst — gear-frame
craft jobs escrow 1 core per unit at enqueue (Forge/bench 2+,
mutually exclusive with the material catalyst) and each completed
unit generates with +2 draws (best-of-N rollQuality, the gear
system's quality currency — the same lever tempering uses). Cancels
refund escrowed cores on the material catalyst's schedule (full for
unstarted units, half floored for the in-progress unit).

**Reforge (migration 0027)** is the second core spend and the first
outright destruction: rerolling one affix on a Legendary costs
2 cores (lever `reforgeLegendaryCoreCost`) plus scrap priced at
three times the item's salvage value (lever `reforgeScrapScalar`;
non-legendary reforge is scrap-only). At the modal salvage yield
(2–3 cores for a mid/high-level legendary), one legendary reforge
costs roughly one salvaged legendary — the loop stays tight by
construction. The rules live in `src/content/reforge.ts`; both
currencies are destroyed on use and metered above.

**Watch:** `legendary_cores_minted` vs `legendary_cores_spent` per
day, and the minted/salvaged ratio (average yield per destroyed
legendary should sit between 1 and 4 — outside that band, something
is mis-attributing).

## Decision record — passive shield recharge (2026-11-10)

**Ruling (owner, 2026-11-10):** adopt Borderlands-style passive
shield recharge as a NEW mechanic, with damage-tick suppression as
its governing law. This closes the D1 arc of the 2026-11-10 economy
tuning package: D1 was first approved as *suppressing* an existing
recharge; the T1 premise check (`T1-PREMISE-CHECK.md`, in the
tuning program's prep folder) then proved no recharge mechanic
existed — `rechargeRate` was a generated, displayed stat that no
engine consumed, a fact the repo itself stated in three places.
Presented with that finding, the owner re-ruled the same day: add
the mechanic deliberately ("that's what Borderlands does" — the
game's north star), suppression rule included.

**Terms:** consume the generated `rechargeRate` as-is (10 + 1.5 ×
item level per second, affix and behavior transforms included —
Turtle's halved rate is now a real tradeoff). A tick restores
rate × 3 (the 3-second tick) only when the hunter took zero damage
(shield or HP) that tick; the first damage-free tick recharges, no
additional delay; never above the equipped shield's capacity. The
boss sim folds it pooled (`modelShieldRechargeForBoss`): continuous
boss damage leaves no damage-free tick, so it restores nothing
mid-fight. No stat numbers changed anywhere — the generator formula
included. Expected economy effect: Shield Cell demand softens for
roaming sustain (pressure now comes from exposure/pool math, per
the premise check), and dented shields stop being a standing belt
tax between fights.

## Tuning decisions — D2 consumable magnitudes (2026-11-10)

Owner ruling 2026-11-10: D2 (the economy tuning brief's consumable
magnitude package) approved as a package — proposals P3, P4, P5
implemented; P6 NOT implemented (see below).

- **P3 — ammo magnitudes (at Q100):** Ammo Pack +5% → +10% DPS;
  High-Capacity Ammo Pack +5% → +12%; Incendiary Ammo +8% → +12%;
  Elemental Coating breaks 1.08/1.08 → 1.15/1.15; Prism Coating
  breaks 1.12/1.12 → 1.18/1.18 (the brief table's "1.12 → 1.18
  breaks" read against the def's symmetric pair — flagged in the
  implementing PR for an owner strike if shield-only was meant);
  Redline Tonic +10% → +14%. DELTA quality caps follow each item's
  own convention (cap ≈ 1 + 2× the base delta), so the brief's Q175
  worked check holds: an Ammo Pack at Q175 = +17.5%. Unchanged:
  Void Ammo +22%, Target Painter +15%, Overcharge Stim +12%.
- **P4 — survival flat → % of pool:** Med Kit 150 flat → 20% of
  pool; Med Kit (Refined) 260 → 30%; Nano Swarm 300 flat / 30s →
  35% of pool / 30s; Shield Cell 120 flat → 25% of shield capacity
  (its 15% damage reduction unchanged); Adrenaline Shot 80 flat →
  10% of pool (its +10% DPS burst unchanged). "Pool" = max HP +
  shield capacity — the brief's measured pool (L1 940 → a Q100 Med
  Kit heals 188; L50 ≈ 7,330 → ≈1,470). Quality scales the
  fractions linearly in flat mode: Q175 Med Kit = 35% of pool.
- **P5 — ordnance flat riders ×4:** `ordnanceBonusDps` 50/60/70/80/90
  → 200/240/280/320/360 (Ordnance Charge / EMP Charge / Corrosive
  Charge / Phase Shift Grenade / Magnetized Payload); Forgeheart
  Charge 25 → 120.
- **P6 — tempo consumable: NOT implemented in this slice.** The
  brief names the role only (+attack speed % for a window,
  crafter-only) — no name, magnitude, duration, or recipe — and the
  runtime-effects contract has no attack-speed channel. It lands as
  tuning slice T6 once a one-line supplement supplies name,
  magnitude, window, and recipe inputs — see the P6 supplement
  section at the foot of this document.

Vendor staple prices are unchanged — magnitudes only. P4's expected
effect is stated in per-engagement pool terms (fights cost ~0.5–8%
of pool over 1–3 ticks); the brief's original falsifier cited P1's
attrition model, which the 2026-11-10 premise check invalidated
(the shipped game has no shield-recharge mechanic) — the falsifier
is to be rebaselined after the fleet measures the new magnitudes.

- **Prism Coating flag — RESOLVED (owner ruling 2026-11-10).** The
  P3 entry above flagged the symmetric-pair read for an owner strike
  if shield-only was meant. The owner reviewed it after the merge
  and ruled: Prism Coating raises BOTH shieldBreak and armorBreak
  to 1.18, and that stands. No values change — the shipped pair is
  the ruled pair.

## Boss first-clear fee discount (tuning D4 / proposal P10, owner ruling 2026-11-10)

**Rule.** Every boss's sticker entry fee is unchanged (the Mnemosyne Mirror still lists at 5,000 cr). While a player has never beaten a given boss, attempts at that boss cost **half the entry fee**; the player's first victory over that boss ends the discount for it permanently, and rematch pricing applies from then on. The discount is per boss — beating one boss does not touch another's first-clear price.

**Where it lives.** The pre-escalation base fee has one derivation, `bossBaseFee` (with `firstClearEntryFee`) in `src/lib/bossFees.ts`, read by every surface that names a price: the verify-boss route's charge AND its insufficient-credits refusal (`src/server/routes/claim.ts`), the boss prep panel, and the boss picker. "Has beaten this boss" is the existing victory record — `boss_state.defeatedBossIds` on the profile, maintained by the boss-attempt applier. No new storage, no migration: the fact already existed and already drove the entry-vs-rematch branch; D4 extends that same branch's undefeated side. Escalation is untouched and composes on top of the base — for a never-beaten boss today's victory count is always 0, so escalation first bites on the rematch base after a same-day victory.

**Watch.** Attempts should spread further up the ladder earlier (the Mirror is attemptable holding 2,500 cr instead of 5,000), and time-to-first-Mirror-attempt should roughly halve for new hunters. **Falsifier (from the tuning brief):** if open-beta humans routinely reach the Mirror holding ≫10,000 cr, the discount is a giveaway on a non-binding fee — remove it and keep fees flat.

## Elite escalation dial (tuning proposal P2, owner ruling 2026-11-10)

Owner ruling 2026-11-10: P2 (the economy tuning brief's elite
pressure dial) approved — GO.

- **Change.** The named-elite escalation chance rises 0.12 → 0.18 at
  both of its homes: the shipped constant `ELITE_ESCALATION_CHANCE`
  in `src/content/roamingEvents.ts` and this lever's default
  (`eliteEscalationChance`, in the lever table above). No other
  change — no elite stat, reward, or other rate moves.
- **Mechanism.** The kill cycle rotates the area roster in order, so
  an elite is every 4th target; when an elite target rotates in, it
  escalates into the area's named elite (HP ×3, drops floored at
  Epic) with probability equal to this dial. Named-elite encounters
  therefore rise from ~3% to ~4.5% of targets — per elite target,
  from about 1 in 8 to about 1 in 5.6. An Elite Patrol roaming event
  still forces escalation regardless of the dial.
- **Watch.** Elites are the roaming fights that already cost real
  pool; slightly more of them sharpens the belt-check moments without
  touching trash pacing. **Falsifier (from the tuning brief):** if
  fleet data post-recharge (P1 was re-ruled as passive shield
  recharge, slice T1R) shows elite share of deaths ≫ elite share of
  fights, revert the dial.

## Tuning decisions — D3 scrap portfolio (2026-11-10)

Owner ruling 2026-11-10: D3 (the economy tuning brief's scrap
portfolio package) approved as a package — proposals P7 and P8
implemented; P9 NOT implemented and the P8 expiry leg NOT
implemented, both on premise findings verified against the shipped
code before building (below).

- **P7 — consumable recipe Scrap legs repriced, tiered ×2–8.** 38
  consumable recipes carry Scrap legs (30 legacy registry recipes,
  4 vehicle consumables, 3 batch recipes, 1 standing recipe; the
  brief's "37 of 43" used a different count basis). Staples ×2–3:
  Patch Kit 4 → 10, Field Patch Kit 6 → 15, Fuel Cell 6 → 15,
  Master Patch Kit 8 → 20, Ammo Pack 10 → 25, Med Kit 15 → 40.
  Mid band ×5: Ordnance and Salvage Contract 12 → 60; the elemental
  ammos, Elemental Coating, Luck Charm, Magnetized Payload, Signal
  Scrambler 15 → 75; High-Capacity Ammo Pack, EMP Charge, Corrosive
  Charge, Workshop Rush Ticket 18 → 90; Shield Cell, Void Ammo,
  Target Painter, Scanner, Jammer, Loot Beacon, ThrowTech Decoy Kit
  20 → 100; Med Kit (Refined), Overcharge Stim, Dataskimmer
  25 → 125. High band ×6–8: Nano-Swarm 30 → 200, Insurance Contract
  30 → 200, Phase Shift Grenade 30 → 250, Adrenaline Shot 40 → 300.
  Batch recipes keep migration 0038's construction law (a batch leg
  is exactly 2.5× the single leg): Patch Kit Batch 10 → 25, Ordnance
  Batch 30 → 150, Shield Cell Batch 50 → 250. The repricing moves
  the catalog literals — the TS registry and the SQL catalog
  restated in migration 0087 — so the per-recipe recipeScrap.<id>
  lever keeps resolving on top and a running job's escrow snapshot
  is never repriced. No consumable magnitudes change (T2's shipped
  state stands); refining legs, gear frames, cosmetic part legs and
  the tint leg are out of scope and untouched.
- **P8 — market listing deposit: 25 Scrap.** Charged on listing
  creation across all seven create paths (gear/vehicle, cosmetic,
  consumable, material, core, essence — the fragment path is
  retired), snapshotted onto the listing (migration 0087's
  deposit_scrap column; the InMemory twin holds it per listing id),
  **refunded in full when the item sells** (the brief's own terms)
  and **burned on cancel** — the cancel result carries
  deposit_burned so the burn is traceable in the activity ledger.
  A seller who cannot cover the deposit cannot list (refused before
  anything moves; a listing OF Scrap itself must clear the deposit
  against the post-escrow remainder). Quick-Buy fills a stack in
  legs: partial legs refund nothing — the deposit rides with the
  listing and refunds on the leg that closes it. The figure is a
  live lever, marketListingDepositScrap (clamp [0, 100000], default
  owned by src/lib/market/listingDeposit.ts), and a lever move never
  reprices a live listing. Pre-0087 listings hold 0 and refund 0.
  The 5% sale fee and its floor are untouched — the deposit is a
  separate Scrap hold beside the credit fee — and the Sell form
  labels it before listing: "Listing deposit: 25 Scrap · refunded
  on sale · burned on cancel". Deposit facts ride the existing
  verified-action ledger payloads (creates carry deposit_scrap,
  cancels carry deposit_burned); migration 0087 deliberately does
  not restate the metrics fold — a deposit breakout can be folded
  from those payloads later with no flow change.
- **P8 expiry leg — premise false, not built.** The brief prices a
  burn on listing expiry, but listings never expire in the shipped
  game: src/lib/market/listingAge.ts states it verbatim (listedAt
  is the sole timestamp), the 'expired' status in migration 0003's
  CHECK is never set by any code or migration, and no expires_at
  column, sweep or TTL exists. If listing expiry is ever designed,
  the deposit's burn-on-expire leg rides that slice.
- **P9 — premise false, not built.** The brief proposed moving
  reforge's cost to Scrap on the unconfirmed assumption it might
  charge credits. Reforge already charges Scrap only — 3× the
  salvage value of a same-rarity/level item — plus legendary cores
  on Legendary-rarity gear, both destroyed on use and metered
  (scrap_destroyed_reforge, legendary_cores_spent); the cost is
  already lever-addressable (reforgeScrapScalar,
  reforgeLegendaryCoreCost). No credit cost exists to move. The
  brief's fallback (vehicle-side scrap costs) needs its own slice
  if wanted.

**Watch / falsifiers (from the tuning brief).** P7: if consumables
crafted falls more than 25% against the pre-T3 baseline, halve the
mid tier. P8: if listings per day collapses more than 60% while
buys stay flat, cut the deposit to 10. Migration 0087 is applied
manually, staging rehearsal first — the Chef never runs migrations.
## Tuning decisions — P6 supplement: Overclock Serum, the tempo consumable (tuning T6, 2026-11-10)

Owner ruling 2026-11-10 (the one-line supplement D2 waited on):
**Overclock Serum** — a NEW crafter-only consumable: **+15% attack
speed** for a **60-second** window; recipe **30 Scrap + 2 Ballistic
Parts** (20 minutes at the bench).

**Rule.** The serum opens the attack-speed channel the
runtime-effects contract lacked. +15% attack speed means +15%
attack CADENCE — more attacks at unchanged per-attack damage — at
Q100. Quality scaling follows the sibling %-buff DELTA convention:
Q175 lands at **1.2625**, hard cap **1.30** (1 + 2x the base delta).
Crafter-only by the recipe path: `vendorExcluded`, never a vendor
staple, craftable, player-market allowed; the def's 400 cr figure is
the price/buyback anchor only — the vendor never sells it.

**Where it lives.** A dedicated `attackSpeedMultiplier` channel,
separate from `dpsMultiplier` on purpose — cadence and damage
compose multiplicatively without folding into each other, so the
serum stacks sanely with the Redline/Overcharge/ammo DPS family and
nothing double-counts. The surfaces that price damage:
`src/lib/stats/dpsChain.ts` step 1 multiplies the weapon's
attackSpeed term by it (boss sim aggregates it per prepared TYPE,
mirroring its crit read; the sim's 30s nominal window sits inside
the 60s buff, so the buff applies attempt-wide like every other
pre-fight buff); the roaming engine carries it in its per-tick mods
for exactly the 60s window — 20 ticks at the 3s tick, one unit per
window, auto-renewed while stock lasts; the Chef folds it into the
tick damage rate's attack-rate term (roaming resolves damage per
tick as a rate, so cadence scales that rate — the documented
equivalent of more attacks; per-attack damage and the ordnance flat
burst are untouched by it). Recipe: TS registry +
`cc_craft_recipe_catalog` (migration 0088 restates the catalog:
migration 0087's live catalog — T3's 83 objects at their repriced
Scrap legs — + this one; applied by the parent, staging rehearsal
first — never by the Chef).

**Watch.** The fleet's consumables-used coverage (1 of 42 types in
the week to 2026-11-10) should finally move: the serum is a
crafter-economy item, so watch the crafter archetype's adoption and
whether roaming kill tempo rises ~15% inside serum windows without
a matching rise outside them (a rise everywhere would mean the
channel is leaking past its window).

## Boss attack cadence (boss cadence slice C1, owner rulings D1–D8, 2026-11-10)

Owner rulings 2026-11-10 (boss cadence & setup-diversity brief, D1–D8 approved as recommended): bosses gain a Borderlands-style hit cadence — smaller hits on a rhythm, a named special on a slower cycle — folded into the pooled boss sim rather than a per-tick rewrite (D1), with the flat 30-second exposure window kept (D2), Endless encounters excluded (D3), and prep gaining an Attack Pattern intel block (D7).

- **Rule.** Every authored boss carries a `cadence` on its def (`src/types/boss.ts`): hit interval, special name/cycle, the share of the damage budget specials carry (0.25–0.45 by archetype), and a damage-free wind-up. The boss's total damage budget is **invariant**: the sim computes B exactly as before (boss dps × 30 × the shipped stagger/burst folds) and cadence only splits B into a regular bucket and a special bucket that sum to B. Cadence moves outcomes through ONE channel only: the damage-free ticks its rhythm leaves are counted by `bossCadenceTimeline` (`src/lib/simulation/bossSimulator.ts`) and fed to the shield-recharge fold (`modelShieldRechargeForBoss` in `src/lib/combat/shieldBehaviors.ts`, slice T1R) — at a zero recharge rate, a cadence boss sims bit-identically to its cadence-less self.
- **The roster's shape.** Slow archetypes (Bruiser/Duelist/Siege/Ghost/Mountain/Anchor rhythms) leave 9–15 damage-free seconds in the window, where recharge is real; the two swarm-cadence bosses (Ashgut, Widow-9 — hits every 3 s) leave none by construction, so capacity and mitigation, not recharge, answer them. Specials stay bounded by the brief's 35% one-shot rule (acceptance 4: a single special ≤ 35% of the reference parity survival pool, pinned in `bossCadence.test.ts`). Two shares were set by that bound rather than by the archetype table's first estimates: the two slowest cycles (Verdant Maw 20s, Sister Null 18s) land only ONE special inside the 30s window, so the table's 0.45 / 0.40 shares would have put a single hit at ~50% / ~50% of the parity pool; their shares are **0.30 / 0.27** — still the two heaviest single specials on the roster — and every other boss sits at ≤ 25% of its pool.
- **Watch.** Fleet shield observations post-C1 should show the archetype split (recharge visible vs the wide rhythms, absent vs the swarm pair). **Falsifier:** if boss win rates at parity move for matched builds beyond the recharge channel's expected lift, the fold is double-counting — the acceptance pins (budget invariance + recharge-zero isolation) are the first place to look.

## Boss setup-diversity (boss cadence slice C2, owner rulings D1–D8, 2026-11-10)

Owner rulings 2026-11-10 (same brief as C1): the mechanic leg collects the thresholds bosses have advertised since they shipped (D4, full strength — no softening exponent was needed), the Scrap Bishop's three phases compose into one leg (D5), CryoAmmo is re-read as cadence-slowing only if measured value holds (D6), and the 13-boss archetype matrix is the acceptance evidence. Suite: `src/test/bossSetupDiversity.test.ts` (matrix fixtures are solved in the sim's own score space — real generated kits run 16–50× recommendedPower and saturate every row).

- **Rule.** In `simulateBoss`'s mechanic check, a mechanic declaring a checkType + threshold now collects `mechanicScore = min(1, axisScore ÷ threshold)`: Enrage Protocol (Siltstalker, DPS 1.3), Rapid Shield Regen (Heap Guard, shield break 1.2), Burning Ground (Ashgut, survival 1.4), Heavy Repair (Rust Prophet, armor break 1.5), Living Armor (Verdant Maw, armor break 1.5). The Scrap Bishop's `three_phase` collects the min over the composite its def declares (`mechanic.composite` — shield 1.25 / armor 1.25 / DPS 1.35, pinned equal to its phase targets). Everything around the leg is untouched: trait gates stay binary, the consumable patch (flat + reduction, e.g. Ordnance Charge's +0.04) applies to the collected score in the shipped order, the Jammer rule still forces enrage/phase mechanics to 1, Adaptive Plating and the overclock ramp keep their own paths, and the pity/floor/cap assembly is unchanged. Boss prep text and the wiki now state the lines the sim collects.
- **Matrix (measured, pre-C2 → post-C2 win chance; matched / ignoring brute).** Matched builds moved **0.0 points on all 13 bosses** (every matched kit clears its line, leg = 1.00 — the D4 softened exponent was never touched). Brutes ignoring a C2-collected demand dropped: Siltstalker 0.760 → 0.498 (−26.2), Heap Guard 0.528 → 0.373 (−15.5), Ashgut 0.659 → 0.497 (−16.2), Rust Prophet 0.528 → 0.302 (−22.5), Scrap Bishop 0.581 → 0.395 (−18.6), Verdant Maw 0.528 → 0.302 (−22.5) — six bosses at ≥15 points from the new legs alone, every ignoring brute ≤ 0.65. The other seven rows' brutes were already taxed by their pre-existing legs (trait trio 0.277–0.356, Mirror 0.612, Widow/Omega 0.653 via the ramp) and are bit-stable, so the brief's "≥15 on ≥8 of 13" reads 6-of-13 on new-leg drops but 13-of-13 on the matched-vs-brute separation (minimum gap 19.8 points, Dune Tyrant — whose brute pays only the element tax, the tutorial carrying no demand by design). Widow/Omega brutes sit at 0.653, a hair over the ~65% cap line, priced entirely by their pre-C2 legs.
- **Endless.** The Chamber is bit-identical, enforced two ways: generated boss-depth defs are presented with the borrowed mechanic's `threshold` and `composite` removed (trait gates preserved whole — they have always priced Chamber fights), and the sim keys the Bishop's leg on the declared composite field rather than the mechanic id. An early in-slice cut keyed on the id and leaked the siege into depth-35 Chamber fights (0.0239 → 0.0200 on the strong fixture); the shipped pins (flat + off-floor fixtures at depths 15/20/30/35/55) hold the pre-C2 numbers exactly.
- **CryoAmmo re-read: DROPPED on its parity gate (D6).** Implemented as ×1.15 hit intervals in the cadence fold, cryo's survival value measured **1.0000 on 11 of 13 matrix rows** (1.0145 on Widow/Omega) against the shipped flat read's **1.1500 / 1.1667** — the recharge channel cannot carry the value (the matrix shields run rechargeRate 0, and even gapped cadences convert only a sliver before the dent cap). Shipping it would have been a ~13-point cryo nerf wearing a re-read's clothes, so the flat read stands and a suite pin holds it at 1.1500. Revisit only with a different value channel, as a labeled retune, never as a re-read.
- **Watch.** The boss fleet bot's per-boss win rates at parity should step DOWN on the six collected bosses for generic builds and hold for answered builds; scrap/credit income per boss kill is unchanged (fees, pity, and drop tables untouched). **Falsifier:** if matched-archetype fleet win rates on the six move more than ~5 points, the leg is collecting something other than the advertised axis — the threshold-truth pins (axis at threshold → exactly 1.0, at half → exactly 0.5) are the first place to look.

## Chamber milestone mutators + Boss Counter Stance (Engagement PR-10, owner ruling 2026-12-01)

- **Mutators (0108).** Clearing a milestone depth deals a deterministic 1-of-3 contract draft (seeded by run id + depth, generated inside `cc_apply_endless_encounter`; the pick is validated against the stored offer by `cc_pick_endless_mutator`). Signed contracts fold into every later encounter in `processEndlessEncounter`: combat terms through the sim's own channels (merged skillBonuses keys, the encounter def's dps/pool scaling, the shield-pierce seam) and yield terms onto the escrow deltas — `escrowMult` on all three currencies, `xpMult` on XP alone, both applied ahead of Cache Rank, which still scales last. Magnitudes are content constants in `src/content/endless.ts` (no new economy levers): the richest contract (Blood Escrow) doubles escrow yield at −35% survival pool; Escrow Fever pays ×1.4 at 20% shield pierce. Contracts are run-temporary — both mutator fields wipe on every run-ending path. **Watch:** escrow paid per run and mean depth reached, split by whether a greed contract was signed. **Falsifier:** if greed-signed runs bank MORE total escrow per entry fee than unsigned runs at matched levels, the downside pricing is too soft — the fold pins in `src/test/endlessMutators.test.ts` are the first place to look.
- **Counter Stance (Option A).** A pre-fight stance on cadence-boss prep, priced in the sim from `src/content/counterStance.ts` constants: Guard Special cuts the special's share of the damage budget to ×0.5; Punish Wind-up raises shield break by the wind-up's share of the special cycle × 1. No stance (or a cadence-less boss) sims bit-identically. No economy surface: fees, drops, and payouts are untouched.
