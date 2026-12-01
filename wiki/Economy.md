# Economy (player view)

CyberCache runs on credits, and the credit economy is a faucet-and-sink
system: credits are created by play and destroyed by play, and the
balance between the two is what keeps prices meaningful. This page is
the whole player-facing contract. The exact tuning behind these systems
is adjusted server-side from time to time, but the *shape* below — what
pays, what charges, and at what headline rates — is the game.

New accounts start with a one-time bundle that includes **5,000
credits**, so a fresh hunter can shop the [[Vendor]] and post a first
job before earning anything.

## Where credits come from (faucets)

- **Roaming** — your hunter earns credits as they roam, foreground and
  claimed.
- **Offline earnings** — roaming keeps paying while you're away, settled
  when you return (subject to the offline cap on [[Progression]]).
- **Boss victories** — a win pays credits on top of the loot; see
  [[Bosses]].
- **[[Endless Mode]] payouts** — banked run rewards pay credits. The Chamber is a fixed ladder, the same for every hunter, so this faucet scales with how deep a build can climb rather than with the runner's level.
- **Contracts** — completing contracts from [[The Board]] pays their
  credit rewards.
- **Login streaks** — daily streak claims include small credit grants;
  see [[Leaderboards and Streaks]].
- **Dispatch missions** — completed dispatches pay credits; see
  [[Actions and Occupations]].
- **[[World Boss]] settlement** — when a world boss week closes, the
  60/40 split pays every contributor: a personal credit ladder for
  your own damage, plus a communal rate for every tier the whole
  player base cleared. It also pays cache keys (the milestone top
  step and the communal leg) — never Legendary cores.
- **World Pulse salutes** — saluting another hunter's milestone on
  [[The Board]]'s World Pulse strip mints a small credit tip (25 cr
  at the standard setting) straight to that hunter. It is minted,
  never taken from the saluter; the daily cap (3 salutes a day) and
  the one-per-milestone rule bound it, and it pays credits only —
  never cores, keys, or XP.
- **Selling on [[The Market]]** — another player's credits become yours
  (minus the fee below). A transfer, not a creation — except that the
  fee share leaves the economy for good.
- **[[Vendor]] buyback** — the vendor pays **40% of an item's value**,
  on demand, for gear, consumables, materials, and essences.

## Where credits are destroyed (sinks)

Destroyed means gone: credited to nobody, removed from the economy
entirely.

- **The 5% market fee** on every completed player-to-player sale — the
  game's main credit sink. Service payouts on the [[Repair Board]] and
  [[Shield-Tech]] pay the same 5%.
- **[[Vendor]] purchases** — every credit spent at the NPC counter is
  destroyed (the counter doesn't bank it for anyone).
- **Boss entry and rematch fees**, and the extra defeat charges beyond
  the entry fee — full detail on [[Bosses]].
- **Resurrection charges** — dying costs credits to undo; see [[Bosses]].
- **[[Endless Mode]] entry fees** — destroyed at entry; see that page.
- **Skill respecs** — re-training your skill trees costs **100 cr per
  spent point** refunded.
- **[[Actions and Occupations|Research]] enrollment fees** — destroyed
  the moment you enroll, never refunded: **310,000 cr across the full
  12-course catalog**, the game's largest structured sink.
- **[[Manufacturer Standing]] tributes and desk prices** — a full
  five-rank ladder with one maker destroys **410,000 cr in tributes**,
  and Parts Crates and the 150,000 cr Signature Order are destroyed on
  purchase too.
- **Dispatch board re-deals** — re-dealing today's dispatch board costs
  credits at an escalating price (each re-deal today costs double the
  last, capped per day), destroyed on payment; see [[Dispatch]].

## Transfers are neither

Some big credit movements create and destroy nothing: a market sale's
principal moves buyer → seller, and a service job's escrowed price moves
owner → mechanic. Only the 5% fee share leaves supply. When you're
pricing your time — crafting, repairing, recalibrating — that fee is the
tax to plan around, not a cost on top of your price.

## The other economies

Credits are only one ledger. These run on their own rules and mostly
don't convert freely into credits — Scrap is the exception, because
it trades on the player market:

- **Scrap** — the workbench currency, and a material like any
  other. It drops from roaming, salvage, dispatch, endless runs and
  boss auto-scrap, and it is spent on crafting, skin parts, tints,
  reforge and contract rerolls. The stock in your materials is the
  one and only Scrap: what salvage pays is what the bench charges,
  and you can list it on [[The Market]] — salvage-rich hunters sell
  it, crafters buy it. There is no second scrap: what older hunters
  knew as Scrap Alloy was the same stock all along. The [[Vendor]]
  neither sells nor buys Scrap — play and the player market are the
  only doors — and scrap's faucets and sinks are metered daily
  alongside credits, so its supply is tuned on real numbers.
  Consumable recipes carry the heaviest Scrap legs in the game, and
  listing anything on the market posts a 25-Scrap deposit — refunded
  in full when the listing sells, burned if you cancel it. See
  [[Collections]] and [[Crafting]].
- **Cache keys** — the only cache currency: roaming drops one now
  and then, and the streak, contracts, and leaderboards pay them too.
  Every cache opening costs a key or a watched ad — no daily budget.
  See [[Caches]].
- **Legendary cores** — minted only by salvaging Legendary gear, spent
  on top-end crafting and reforge. See [[Collections]].
- **Materials and essences** — the crafting supply chain; see
  [[Crafting]].
- **Standing** — reputation per manufacturer, never spent, never traded.
  See [[Manufacturer Standing]].
- **Bench time** — not a currency you spend, but a bank you fill:
  watching a rewarded ad in the app banks one hour, up to a 24-hour
  bank. While the bank holds time, the Workshop bench runs wide —
  3 jobs at once and 15 queued instead of 1 and 5 — and the bank
  drains only while those extra lanes are actually working. A lone
  job on the bench is always free. See [[Crafting]].

## Live tuning

Crafting's Scrap prices are tuned live, per recipe — if one
recipe's Scrap cost is choking its supply (or barely matters), that
one cost can move without touching any other recipe. Two guarantees
come with that: the Workshop always displays the price that will
actually be charged, and a job already on a bench keeps the price
it started at — tuning never reprices work in progress.

Bench time's grant and bank cap are tuned live the same way: the
Workshop always shows the grant the next ad will bank and the cap
the bank fills to, and a banked hour is never taken back by tuning.

## The one-paragraph version

Play creates credits — roaming, bosses, contracts, streaks, dispatch.
Trading moves them around and skims 5% into the void. Permanence costs
them: research, standing, respecs, and boss fees all
destroy credits on purpose, so the credits you earn keep meaning
something. If you ever wonder why a price on [[The Market]] is what it
is, this page is most of the answer.

---

_Source of truth: `src/server/economy/config.ts`, `docs/ECONOMY.md`, `src/content/research.ts`, `src/content/manufacturerStanding.ts`. Last synced from the repo `wiki/` directory — see `.sync-sha` for the master commit this page was published from._
