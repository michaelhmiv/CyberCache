# Wasteland Ink • Phases 1–11

[DESIGN.md](../DESIGN.md) governs this slice. The approved A layout and C icons introduce a scoped visual variant. Navigation uses the nine original three-layer 20 × 16 drawings. Resource colors, rarity, stage drawing, item generation and activity logic retain their existing owners. The remaining surfaces will migrate in subsequent slices.

## Use the shared controls

- Load [ink.css](../wl/assets/ink.css) after the base stylesheet. The WL build copies assets for normal and CrazyGames packages. Barlow Condensed Black Italic travels with its OFL in assets/fonts. Use the display face for actions and headings. Keep body copy and precise numbers in their existing fonts.
- Use ink-ground, ink-surface and ink-raised for surfaces. Use ink-paper for headings and ink-muted for labels. Keep ink-yellow for selected navigation and primary actions. Theme values live in the stylesheet. Do not use item rarity to choose an action color.
- Use the existing btn class for paper actions, btn-primary for the main action and btn-danger for destructive actions. Preserve the existing confirm, skill and cache states. Keep native disabled attributes, accessible labels and event keys. Test keyboard focus, touch, disabled and reduced motion. Wrap whole words or scroll the rail before shrinking text. The floor is 11px.
- Call icon in [icons.ts](../wl/src/ui/icons.ts) with the mode or tab ID. Existing captions name these decorative SVGs. Keep running dots and badges independent of the selected tab. The four tab buttons and five activity buttons are the first consumers. Leave the real stage and all event subscriptions mounted.
- No preview switcher, persistent theme setting, sample rewards or new services are part of this change. Screen-specific panel layout, remaining legacy small text, wallet and sheet redesign and end-to-end account testing remain separate work.

## Offline check

In a disposable checkout after installing project dependencies, run the following. An installed Chromium can be selected through CHROME_PATH instead of downloading one.

~~~sh
npm install --no-save --package-lock=false playwright-core@1.66.1
npx playwright-core install chromium
VITE_BACKEND_MODE=mock npm run build
node scripts/check-ink.mjs
npm run build
npm run typecheck:wl
bash scripts/guard-architecture.sh
~~~

The browser check runs the packaged offline client with external requests blocked. It tests nine visible labeled glyphs, font availability, button bounds and touch navigation through all four tabs at 320, 360, 412 and 1024 CSS pixels. It does not test live accounts or settlement.

## Phase 2 • Shared shell

Use the existing top bar for wallet state. Balances live in one horizontal scroll area. Level, milestones, optional notifications, sound and settings stay reachable outside it. Home retains its vehicle and buff strip and the numeric XP readout. Other tabs use the compact level progress bar. Keep the original alert destinations, including Garage versus Vendor when fuel runs out.

- Update the strip with updateStrip so timers cannot reset scrolled balances. Focus follows the same action while totals change.
- Use the shared notice stack for temporary messages and legendary drops. Its clearance follows the rail height on phones and switches to a side rail on desktop. The loot card yields to modal inspection. No changes to the claim, equip or dismiss handlers.
- Use the existing sheet header, scrolling body and wrapping footer. The top bar and bottom navigation stay inert while a sheet is open.
- The offline check also forces an oversized wallet, toggles audio, visits Settings, Missions and Return Summary, checks the XP track and tests notification clearance. The simulated notice height checks layout only. Run real reward and native safe-area checks separately.

## Phase 3 • Home

[DESIGN.md](../DESIGN.md) governs Home. Load assets/home.css after ink.css. The mode buttons show the selected view independently of the running action. Home keeps one stage canvas with the existing stage clock, enemy HP, gain indicators and recovery overlay. When idle, the launch action and its cost sit immediately under the stage. The combat log, source breakdowns, three belt ledgers, race and workspace follow in reading order. Narrow layouts wrap values and status actions. Horizontal telemetry strips retain their existing scroll behavior.

The Home stylesheet is scoped to the existing Home grid and stage IDs. The loot feed continues to use renderCompactItemRow, rarity classes, inspect and swipe actions, equip, salvage confirmation and lock protection. The activity-specific workspace redesign is a separate pass. Do not move derived combat calculations or timers into the stylesheet or preview code.

After the mock build, run `node scripts/check-home.mjs` with the browser setup above. It exercises stopping and restarting Roam, expanding the tick log, opening stat, consumable and item sheets, and switching through all five activity views. It checks the stage and controls for overflow at four widths. It does not verify server settlement, purchase or equipment mutations.

## Phase 4 • Activity workspaces

DESIGN.md governs the five workspaces. Each occupies the same position between the shared stage and the launcher deck. The stylesheet in assets/activities.css uses the actual width of the activity column so that a split desktop layout can use the compact controls too. Mode colors are reserved for activity context. Item rarity and service-owned values retain their original meaning.

- **Roam** keeps the sector, hourly rates, kill metrics, action skill, cache and contracts together. The SOS and loot actions retain their original destinations.
- **Boss** separates the weekly raid from the selected boss. Expanded mechanics survive updates while viewing boss intel. The active-fight branch retains the existing HP IDs and leave action.
- **Endless** displays the existing death and bank credit amounts side by side. Boss and Endless share one risk selector using the existing risk descriptions.
- **Extract** shows pass progress, selection, mastery and site levels. Pass configuration results through the normal action handler so rejected choices produce feedback. The service still determines eligibility.
- **Craft** separates materials, queued jobs, repairs and recipes. Render the first 35 matches initially and let the player expand to all matching recipes. Show All clears the category, text and craftable-only filters. Quantity and the separate legacy preference are preserved.

After building with the mock backend, run `node scripts/check-activities.mjs` with the Chromium setup above. This checks interaction and layout across all five workspaces at four widths. It uses a disposable offline session. It does not verify fees, server eligibility, payouts or native WebView behavior.

## Phases 5–10 • Screen coverage

[DESIGN.md](../DESIGN.md) governs the remaining screens. These changes keep the WL services, reward calculations and animations in place.

| Area | What to check |
| --- | --- |
| Gear | Search, sort, grid and compare stay on the toolbar. Open **Filters & bulk** for rarity, slot, element, maker, lock state, filter presets, salvage and junk actions. EQP covers all hunters. Swipes and item actions remain on the list. Garage and belt retain their own tabs. |
| Inspection | Open a weapon from Gear or a listing. Its existing art, stats, manufacturer effects and item actions should agree across sources. Public loadouts stay read-only. |
| Hunter | Selecting a node puts the detail panel at its tier. Test planner and committed views separately. The active roster card links to Trees. |
| Market | The six lanes share one selector. Buy and Sell retain their subviews. The supply counter uses the pixel icon catalogue and the existing offer prices, quantities and refresh times. |
| Rewards | Test cache sealing, skip, reveal, inspection and return. Check the capped and empty recap paths separately. Total gains and hourly rates use separate visual groups. |
| Secondary | Start with a hunter or defer selection. Settings includes audio, display, automation, alerts, help and account controls. Provider choices still depend on build flags. |

## Phase 11 • Regression checks

Run the offline setup above in a disposable checkout. These scripts require Playwright Core and Chromium. They do not contact a game service. The packaged checks expect a mock build in dist. Run the normal build last to replace it.

~~~sh
set -e
npm run typecheck:wl
bash scripts/guard-architecture.sh
VITE_BACKEND_MODE=mock npm run build
for area in ink home activities gear inspection hunter market rewards secondary capacity
do
  node "scripts/check-$area.mjs"
done
VITE_BUILD_FLAVOUR=crazygames npm run build
npm run build
~~~

The first nine checks use 320, 360, 412 and 1024 CSS pixels. The capacity check uses a temporary 2,000-item inventory with both build flags at 320 × 640 and 412 × 915. It checks the first and last item, bounded DOM size, viewport identity and all twelve controls behind the disclosure. Keep bagPitch and the CSS row geometry in sync.

For optional historical comparison, use the capture script from [#702](https://github.com/michaelhmiv/CyberCache/pull/702) in the original and candidate checkouts. Keep the historical baseline intact. Line numbers and references in its static index describe the original revision. Use a disposable copy to regenerate the candidate index.

~~~sh
node scripts/ui-baseline/inventory.mjs --write candidate
node scripts/ui-baseline/inventory.mjs --check candidate
node scripts/ui-baseline/capture.mjs candidate
node scripts/ui-baseline/report.mjs candidate
node scripts/check-ui-coverage.mjs original/screens.json candidate/screens.json
node scripts/check-capacity.mjs
~~~

This pass compared 112 first viewports, including all 44 sheet types, with 22 independent navigation checks. A second pass expanded the bag tools in list, grid, comparison and empty states. All 238 distinct original control keys were accounted for on their respective screens. Matching keys do not prove that every control works in every conditional state. Direct captures can include unreachable fixture combinations.

Before release, exercise account linking, actual offline settlement, purchases, rewarded ads, portal login, Android safe areas and low-end device performance. Some legacy inline labels still use small type. The offline tests do not certify accessibility or server behavior.
