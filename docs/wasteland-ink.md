# Wasteland Ink • Phase 1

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
