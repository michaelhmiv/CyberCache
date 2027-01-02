# CyberCache UI baseline • Phase 0

Reference [d224fee](https://github.com/michaelhmiv/CyberCache/tree/d224fee90317f3ccfd0ba94f26434c6305b98529/wl). This records the current WL client before the approved A layout and C icons. Keep the original animated stage, real actions and underlying state. No runtime changes.

- [Screen checklist](screens.md) tracks 112 first viewports, including all 44 ModalSpec variants across 53 sheet scenarios. 104 renders used live build flags and 8 used mock flags. Both use local sample data.
- [Control index](controls.md) maps 328 dataset keys, including 265 delegated click registrations. Some are metadata, selectors or branches with no literal trigger. These counts are not a feature count.
- The downloadable gallery includes source.tsv (9,822 source references), screens.json (fixture inputs, rendered text, control labels, disabled state, bounds, tap selectors and errors) and the PNGs. Match a capture ID to flags-ID.png. Text and bounds can extend below the fold. The browser selected all four main tabs and all 18 Gear, Hunter and Market subviews by touch in one fixture session.

## What must survive

Use the screen checklist for implementation status. For each row, compare the same fixture before and after, map every changed control to its handler, then test the actual entry, side effect, failure, back path and recovery. Record proof in the implementing PR. Explicitly document any relocation and its tap cost. Do not mark a row verified on screenshot evidence alone.

| Area and owner under wl/src | Information to preserve | Interactions and states to exercise |
|---|---|---|
| Entry and shell • main.ts, ui/topBar.ts, ../index.html | Starter choice, deferred selection, guest status, currencies, level, XP, resource changes, notifications, activity and navigation selection | Start or defer, tour spotlight and skip, auth prompt, hydrate, restore, reconnect, guest restrictions, toast action and dismissal, safe areas, keyboard and back |
| Home • ui/tabs/homeTab.ts | One stage, viewed vs running activity, current actor, weapon and secondary, HP, shields, damage, crit, buffs, risk, tick timing, loot, belt quantities, goal and progress | Swipe modes without accidentally starting one, switch confirmation, use skill or belt, expand log, open breakdowns, downed and revive, alert and rare drop actions |
| Roam, Boss and Endless • homeTab.ts, ui/modals.ts | Sector and subzone, danger, area requirements, enemies, boss HP, costs, intel, rewards, wave and record | Area picker, challenge, leave, world boss, locked or unaffordable, victory, defeat, restart, concurrent dispatch slots and claims |
| Extract and Craft • homeTab.ts | Method, yields, duration, recipe inputs, output, proficiency, pantry, queue, batch size, active work and ready state | Change method, search categories, inspect recipe, start, blocked materials, full queue, collect, return while working elsewhere |
| Gear • ui/tabs/gearTab.ts | Equipped slots, presets, item identity, power, rarity, affixes, comparison deltas, vehicle, stacks and belt roles | Equip, clear, inspect, filter, sort, grid, compare, empty, scroll restoration, swipe lock or junk, confirm salvage and reforge, preset create/rename/diff |
| Inspect • ui/modals.ts, ui/weaponShowcase.ts, ui/weaponRenderer.ts | Same item and roll provenance across loot, inventory, slots and listings. Preserve animated weapon, damage sources, manufacturer, sets, synergy and stat totals | Open each entry point, compare, fire preview, nested sheet back, absent item, clipboard/share and return to the original position |
| Hunter • ui/tabs/hunterTab.ts | Roster, active build, skills and planner, research, rank, standings and races, collection proofs, wardrobe and account | Switch confirmation, allocate/reset, start or claim research, standings refresh, inspect profile, rename, account linking and unavailable data |
| Market • ui/tabs/marketTab.ts | Listings, prices, quantities, vendor stock, owned listings/history, repairs, shield behavior and costs, manufacturer reputation | Filter, watch, paginate, refresh, inspect, buy/sell, retry, stale listing, insufficient funds, self versus bench recalibration, rank reward |
| Rewards and utilities • ui/modals.ts, ui/socialModals.ts | Cache odds and reveal, streak, contracts, milestones, offline cap and gains, alerts, activity feed, P&L, forensics, manual, changelog, settings and automation | Claim once, skip reveal safely, dismiss and reopen, search and filter, reduced motion, persisted settings, stacked sheets, auth failure and retry |

## State and animation checks

The live path reads the hydrated GameState through api/service.ts, api/liveAdapter.ts and api/clientStateStore.ts. Preserve Chef authority for rewards, timers, computed totals and mutations. UI selection and filters belong to the tab UI objects and modal stack. Compare the same loadout, currency and derived totals between tabs and sheets after a change and after reload. Search source.tsv by renderer, dataset key, read, branch, condition or API call. The source extract lists syntactic references and truncated expressions, not a complete dependency graph.

- main.ts subscription defers rendering during touch drag. Test scrolling through a tick, inventory virtualization, stage swipes, row swipes, pull-to-refresh on Market and standings, keyboard dismissal and toast actions separately from clicks.
- main.ts onStageFx forwards events to ui/stageCanvas.ts. Check bench-ready, low alerts, level-up, legendary loot and upgrade prompts against actual events. Preserve haptics, sound settings, top-bar pulses, hunter rig and individual activity backgrounds. Check pause/resume and reduced motion.
- Weapon showcase fire and cache opening have independent render ticks. Check reveal, skip, close mid-sequence and reopen without duplicate claims. Static frames cannot verify timing or synchronization.

## Findings to resolve before changing behavior

1. In ui/modals.ts the area card emits data-pick-area alone. The main.ts warning branch also checks outmatched. No literal warning confirmation or cancel control was found. Verify intended behavior before adding a confirmation step.
2. Eight registered keys lack a matching literal assignment in the scan. They are roamAnyway, cancelAreaWarn, claimRepCrate, claimSetBonus, copyLog, dismissDisplacement, recalShield and reopenMilestones. Check dynamic and alternative paths first. For example, the current shield panel uses selfRecal and benchRecal.
3. data/featureFlags.ts gates social, crews, duels, bounties, syndicate wars, extended market, sector encounters and onboarding claims to mock. Data slots are disabled. Milestone claims are enabled. Hunter redirects Glitch to Proofs in live mode. Preserve these distinctions. Treat CrazyGames Basic and Full separately.
4. The profile card fixture records the unavailable state. Successful public profile, authenticated accounts, install-specific behavior, real offline settlement, live transactions, transient overlays, tour steps and time-dependent sequences still need runtime evidence. Some seeded data can be impossible in production. First-viewport capture cannot establish reachability, full scroll coverage, or absence of clipping. Repeat on narrow phones and Android before sign-off. Keep text at least 11px in the redesign and scroll instead of shrinking.

## Reproduce from the repository root

Use project dependencies and a disposable checkout. The extra browser driver is for this audit only. Set CHROME_PATH to a local Chromium executable or install the matching browser as below.

~~~sh
npm ci
npm install --no-save --package-lock=false playwright-core@1.66.1
npx playwright-core install chromium
node scripts/ui-baseline/inventory.mjs --check ui-evidence
node scripts/ui-baseline/capture.mjs ui-evidence
node scripts/ui-baseline/report.mjs ui-evidence
~~~

Open ui-evidence/index.html locally. Keep the generated folder outside commits. capture.mjs replaces boot in an in-memory bundle, blocks HTTP requests, uses MockGameService for both flag sets, pauses simulation and renders direct states with the normal animation loop. Timers and animation frames can vary. The report checks sheet coverage, file presence, control keys, tap count and the reviewed screen list.

The index checks literal dataset assignments, registered clicks and d-based conditions in main.ts. Line shifts can trigger drift. Dynamic markup, native listeners and gestures require manual review. Run inventory.mjs --write only after reviewing differences. Maintain screens.md by hand as verification progresses. Keep the original revision and gallery as the comparison point.
