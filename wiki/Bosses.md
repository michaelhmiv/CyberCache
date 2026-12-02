# Bosses

Bosses are the game's named fights: **13 of them**, each with its own sprite, arena, mechanics, phases, weaknesses, and dedicated legendary drops. They are the main gear check, the main legendary chase, and — once roaming starts to feel safe — the main reason to keep building.

Boss fights occupy your personal action slot while they resolve (see [[Actions and Occupations]]), and the fight itself is a 30-second model of the loadout you bring — every decision happens at prep. How damage and survival are calculated is covered in [[Combat]].

## The ladder

You do not pick any boss you like from a menu. The ladder is sequential: **defeating a boss unlocks the next one.** The first boss, Harrow, the Dune Tyrant, is a level-5 tutorial fight; the ladder then climbs steadily to Vaultkeeper Omega at level 75. A boss's level is the level of the fight — its health, damage, and rewards are built for a hunter around that level.

The roster by band:

- **The early ladder (levels 5–15)** — Harrow, the Dune Tyrant (5), The Siltstalker (10), and Gromm, the Heap Guard (15). These teach the basics: reading a mechanic, bringing a counter element, surviving an enrage.
- **The middle ladder (levels 22–45)** — Ashgut (22), The Mirage Duster (28), The Rust Prophet (35), and Scrap Bishop (45). Phases and repair/shield mechanics start deciding fights here, and prep matters as much as raw DPS.
- **The high ladder (levels 50–65)** — Widow-9, the Spinneret (50), The Mnemosyne Mirror (55), The Static Choir (60), and The Verdant Maw (65). Expect adaptive and multi-phase fights that punish a one-note build.
- **The endgame (levels 70–75)** — Sister Null, the Void Anchor (70), and Vaultkeeper Omega (75). The last word, for now, in single-boss difficulty.

## The weekly World Boss

One boss is not on the ladder at all. The [[World Boss]] is a weekly communal fight — one shared health pool that every hunter burns together, on a chassis that rotates monthly with two seeded modifiers per week. It lives in the same Boss workspace as the ladder: the boss picker's segment switch at the top flips between **Regional Bosses** and **World Boss**. There is no unlock and no level gate, an attempt costs nothing but one of your daily attempts, and there is no win or loss — only damage against the pool, Overkill tiers when it breaks, and an automatic 60/40 payout when the week closes. Its full rules live on its own page: [[World Boss]].

## Boss intel — and what it never shows

Before an attempt, prep shows you the boss itself: its stats, its mechanic, its phases and what each phase checks, its weaknesses and resistances, and the consumables it recommends bringing. Read it — a phase's failure reason tells you plainly what kind of build the phase is testing.

Every boss is somebody: the prep surface also carries one **dossier line** per boss — a single dry line about who this boss is, above the mechanic. It is persona, not intel: it never rates your chances and tells you nothing about the fight.

The boss presents itself, literally: the prep header is a portrait plate of the creature itself, standing on its own arena — its name, tier and level, its first weakness as a colored chip (the strip along the plate's foot carries the same element color), and its mechanic's name. The same creature marks the boss picker rows, the fight's vitals line, and the defeat screen, each one cut from the same sprite — what prep promises is exactly what the fight delivers. And the presentation is not only in the header: on Home, the boss itself waits on the main stage while you prep, and when you launch, the fight plays out on that same stage — your hunter and the boss, blow by blow — above the panel that then carries the result. Your HP bar in the fight is your real HP pool — the same number your Hunter totals show, Cache Rank Thick Skin included — not a fight-only figure. The panel itself no longer snaps between its states: prep gives way to the fight, and the fight to the result, on the same short crossfade every stop in the game uses.

By design, prep **never shows a computed win chance, readiness score, or any odds figure about you**. That is a hard rule of the game, not a missing feature: the intel is the boss's facts, and judging whether your build is ready is your call. If a screen ever seems to be rating your chances, that is a bug — the game does not grade you.

Your saved **builds ride prep itself**: the loadout preset strip sits directly above the start bar, so switching between your Roam, Boss, and Deep Delve builds is one tap at the point of decision — no trip back to the Gear tab. The same strip rides [[Endless Mode|Chaos Chamber]] prep, above its entry bar.

One figure about your own build does appear, and it is a stat, not a grade: each picker row carries a **Your DPS vs …** chip — your equipped loadout's DPS priced against that boss through the same chain prep uses — and the prep stage prints the identical number as **Eff. DPS**. If the two ever disagree, that is a bug too. Both figures price your **class mod's skill boosts** in full — the boosted build is the build the fight pays for, so it is the build prep shows (see [[Gear#The Trade: what a swap does to your build]]).

What you bring is also yours to choose: your loadout, a prepared belt of consumables (burned by the attempt), a risk setting that trades survival margin against damage tempo and consumable use, and — if it is charged — your [[Combat|action skill]].

If your belt commits more of a consumable than you currently hold, that belt row carries the quick-buy **+** — it opens the [[Crafting|quick-buy sheet]] priced for exactly the gap, so a prepared belt never silently shrinks to whatever is left on the shelf. The same holds for the [[Endless Mode|Endless Chamber]]'s belt.

## Attack patterns

Every boss also fights to a **pattern** — the rhythm its damage lands in, printed in its prep under Attack Pattern. Regular hits land every few seconds; a named **special** lands on a slower cycle, after a short wind-up you can read in advance, and carries a fixed share of the boss's total damage. The pattern never changes how much damage a boss deals in a fight — the same total, dealt on a beat. What the beat changes is the quiet: between hits there are whole seconds where nothing lands, and in that quiet a shield **recharges**, exactly as it does between roaming fights. Wide rhythms — the slow, heavy bosses — leave long quiet stretches where a fast-recharging shield comes back; a boss that hits every 3 seconds leaves none at all, and against those, capacity and mitigation are the answer, not recharge. Reading the pattern is part of reading the boss: it tells you which kind of shield the fight rewards before you spend the fee.

The pattern is readable inside the fight, too. A regular hit is preceded by the same small eye-glow telegraph every counter gets. A **special** gets the big warning: while the boss winds it up, a charge-up glow builds on the boss, a red danger ring marks the ground at your hunter's feet where the blow will land, and the special's name is called out over the stage — all of it for exactly the wind-up window, gone the moment the attack lands. The warning names what is coming and when; it never says anything about your odds, and it never appears for a regular hit, so when you see it, it always means the same thing: the heavy one is on its way.

## Counter Stance: answering the special

Because the special is telegraphed, it can be **countered**. Boss prep for a pattern-carrying boss offers a **Counter Stance** next to your action skill — one tactic, chosen before the fight, priced into the attempt by the same engine that prices everything else:

- **Guard Special** — you brace for the telegraph: the special lands at **half damage**. Regular hits land exactly as normal; only the special's share of the fight is blunted.
- **Punish Wind-up** — you strike into the telegraph: your **shield break rises** while the special charges, in proportion to how much of the special's cycle the wind-up occupies — a long, readable wind-up is a long striking window.

The stance is a trade of attention, not a difficulty dial: guarding spends the window on defense, punishing spends it on the shield layer, and standing in neither stance leaves the fight exactly as it was. Inside the fight, the wind-up callout carries the stance's mark — **GUARDED** in steel cyan with the danger ring blunted to match, or **PUNISH WINDOW** in amber — so the window you planned for is the window you see. Like everything else on the prep surface, the stance card states mechanics only: what each tactic does to the special and to your shield break, never what it does to your chances.

## Mechanics charge what they advertise

A boss's mechanic names a demand, and the fight collects it. Where a mechanic states a line — the Siltstalker's enrage kill-speed line (DPS 1.3), the Heap Guard's shield-regen line (shield break 1.2), Ashgut's burn line (survival 1.4), the Rust Prophet's and the Verdant Maw's armor lines (armor break 1.5) — your matching score is measured against that line. Meet it and the mechanic costs you nothing; fall short and the shortfall taxes the whole attempt in proportion — half the line, half strength. There is no cliff and no free pass: the number on the prep screen is the number the fight uses.

The Scrap Bishop's siege is the same rule three times at once: shield break 1.25, armor break 1.25, and kill speed 1.35 are all measured, and the weakest of the three sets the tax — a build that maxes one layer and skimps another is taxed on the skimped layer. The other bosses' phases stay what they have always been: reporting. A phase tells you what it checks and whether your build answers it; only the mechanic itself collects.

Two mechanics work differently and always have: a trait gate (the Mirage Duster's, the Static Choir's, Sister Null's) is binary — bring the trait or fight at half strength — and the Mirror and the Widow/Omega answer specific counters (a second element; kill speed against the ramp) rather than a numeric line. Harrow, the tutorial, makes no demand at all.

## The risk setting

Each attempt is fought at one of four risk settings, chosen at prep:

- **Conservative** — survival priced 20% higher and damage 5% lower; you burn more consumables. For first attempts on a boss you respect.
- **Balanced** — the default: no adjustment either way.
- **Greedy** — damage priced 5% higher and survival 10% lower; fewer safety consumables burned. For bosses you are farming, not fearing.
- **All In** — damage priced 15% higher and survival 20% lower, with the heaviest consumable burn. A statement of confidence, priced like one.

The setting changes how the fight is modeled, not the boss: the boss's stats, phases, and drops are identical at every setting. What changes is the margin you are choosing to fight with — pick it the way you pick a belt, on purpose, per boss.

## Fees

Every attempt costs an entry fee, charged win or lose. The first boss is free to attempt (rematch 100 credits); fees climb the ladder from there — a 200-credit sticker price for The Siltstalker, up through 18,000 for Vaultkeeper Omega, with rematches priced a little higher than first entries.

**First-clear discount:** until you have beaten a boss, every attempt on it costs **half the entry fee** — The Siltstalker's first clear costs 100 credits, the Mnemosyne Mirror's 2,500 instead of 5,000, Vaultkeeper Omega's 9,000 instead of 18,000. The discount is per boss and ends permanently at your first victory over it; from then on, rematch pricing applies.

**Rematch escalation:** each victory you score over a boss doubles that boss's next fee for the rest of the day (UTC), up to **8× the base fee**. Beating the same boss a fourth time today means the fifth attempt costs eight times the sticker price. The escalation resets at the day boundary, and the fee shown at prep is the fee you will be charged.

**The prep bar:** the price and the launch ride the first screen. A bar pinned at the fold of the prep panel carries the boss's name, the exact fee for this attempt — entry or rematch, with the day's escalation named when it applies, and your balance when the fee is out of reach — and the **Start Encounter** button itself. The [[Endless Mode|Chaos Chamber]]'s entry prep carries the same bar: the Chamber's name, its entry fee under the day's escalation, and **Enter Chamber**.

## Winning: XP, credits, and the dedicated drop

A victory pays:

- **XP equal to the boss's level × 50**, before your XP bonuses — a level-45 boss is worth 2,250 XP, which is why the ladder stays a real progression source under the long XP curve (see [[Progression]]).
- **Credits equal to the boss's level × 150**, before legendary-effect and other multipliers.
- **At least one guaranteed loot roll** at the boss's level, with chances at bonus rolls on top.
- **The next boss unlocked.**

The prize roll is the **dedicated drop**: the guaranteed roll has a **10% chance** to land on one of the boss's own named legendaries instead of a generic drop. Dedicated drops are generated at **the higher of the boss's level or your level**, so farming a favorite boss after you outlevel it still produces a weapon at your strength. Generic rolls stay at the boss's level. Each boss's dedicated pool is listed in its intel — if you want a specific named legendary, its boss is where it lives (see [[Legendary Effects]]).

Failed attempts are not pure loss over time: the game remembers your attempts against a boss, and repeated failures quietly improve your position until a victory lands. It will still never tell you the number.

## Losing, death, and resurrection

Losing an attempt costs the entry fee plus a **death fee**: a percentage of the credits you are currently carrying, rising by boss tier — 3% on the first tier, 5% on the second, 7% on the third, and 10% above that — capped at 2,500 / 10,000 / 25,000 / 50,000 credits by the same tiers. Carrying a fortune into a boss you cannot beat is expensive; bank accordingly.

Death in the open world is a different, heavier thing. Dying while roaming is recorded against you, and getting back up works like this:

- **Free resurrection** — wait out the timer: **5 minutes** from the death.
- **Paid resurrection** — skip the wait for **the unlock level of the area you died in × 100 credits**, capped at **50,000**. Dying in the level-1 Dustwaste Frontier costs 100 credits; dying in the level-25 HelixWorks Labyrinth costs 2,500.

Deaths inside [[Endless Mode]] are contained by that mode's own rules and never create an open-world death record — the Chamber's price for dying is paid there, in the run's payout.

---

_Source of truth: `src/constants/bosses.ts`, `src/lib/bossFees.ts`, `src/lib/combat/resurrectionCost.ts`, `src/server/routes/resurrect.ts`, `src/server/chef.ts`, `src/lib/simulation/bossSimulator.ts`, `docs/BOSS_ACTIVITY_ENFORCEMENT.md`. Last synced from the repo `wiki/` directory — see `.sync-sha` for the master commit this page was published from._
