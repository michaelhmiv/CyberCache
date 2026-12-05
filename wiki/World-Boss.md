# World Boss

Every week, one enormous machine wakes up somewhere in the wastes, and every hunter in the Cache fights the **same** one. The World Boss is a shared health pool: your attempts burn it down alongside everyone else's, tier after tier, until the week closes and the spoils are divided. There is no queue and no instance — the boss you are hitting is the boss everyone is hitting.

> **Where it stands:** the World Boss server is live — the weekly chassis, modifiers, and shared pool all run on schedule — but the in-game World Boss screen has not shipped yet, so there is currently no way to open the boss, prep for it, or spend attempts in the app. The rules below describe the shipped server and the screen that is coming.

## The weekly shape

- **One chassis per month.** Four dedicated World Boss chassis rotate monthly — the Foundry Leviathan, the Void Choir, the Thornmother, and the Storm Regent. Each has its own damage profile, elemental resistances and weaknesses, and its own split of shield and armor, published on the boss's page before you commit an attempt (see [[Bosses]] for how prep intel works — facts only, never a readiness figure).
- **Two modifiers per week.** Every ISO week (Monday to Monday, UTC) deals two combat modifiers from the week's seeded draw: extra resistances, fatter shield or armor pools, a harder-hitting chassis, attempts that land heavier or lighter. The draw is deterministic — the whole player base faces the same pair, and next week's pair is fixed by the same rule.
- **The pool sizes itself.** Tier 1's health is set when the week opens from the week before: max(participants, 8) × max(median attempt damage, 40,000) × 4.5 — the more hunters showed up and the harder their median attempt hit, the bigger this week's pool. A quiet week means a smaller boss; a busy week means a monster.

## Attempts

An attempt throws your current build at the chassis and converts the fight into damage against the shared pool — how long your build survives the chassis's damage budget decides how much of your damage output lands. Gear and skills are priced from what you actually hold when you attempt, so swapping your loadout between attempts is legitimate play.

- You get a limited number of attempts per day.
- There is no win or loss on an attempt — only damage. Every point of it counts, from your first attempt of the week to your last.
- Attempts do not consume your prepared consumables in the current season.

## Overkill Escalation

Killing a tier does not end the week. When Tier N's pool hits zero, **Tier N+1 opens immediately** at a larger pool (×1.6 per tier), and the race continues — there is no cap and no late-week lockout. A strong week can push deep into double-digit tiers; every tier the community clears raises everyone's communal payout at settlement.

## Getting paid: the 60/40 split

When the week closes, settlement pays out automatically — no claim button, no expiry.

- **Personal (the 60% leg).** Your cumulative damage for the week climbs a five-step milestone ladder, measured against the week's Tier 1 pool: 1%, 3%, 6%, 12%, and 25%. Each step you reach pays credits and XP, and the top step also pays a cache key. Steps pay cumulatively — reaching step 3 pays steps 1, 2, and 3.
- **Communal (the 40% leg).** Every hunter who landed at least one damaging attempt shares the communal leg: a flat credit and XP rate **per tier the whole community cleared**, plus one cache key per three tiers cleared (capped per week). Your payout grows with the community's week, not just your own.

World Boss payouts never include Legendary Cores — cores come from recycling alone (see [[Collections]]). Your past weeks, your damage, and what each week paid you are on your World Boss history, next to the [[Leaderboards and Streaks|weekly leaderboards]].
