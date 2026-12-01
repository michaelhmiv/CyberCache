# Gear

Gear is your hunter. Everything you equip is a real item instance with its
own level, rarity, roll quality, affixes, and history — and what you see
rendered on your hunter is that actual item, never a generic stand-in.

## Your loadout: 7 gear slots + a vehicle

Your loadout has eight slots. Seven are gear:

- **Primary, Secondary, and Heavy** — three weapon slots. Your Secondary
  contributes a reduced share of its passive stats (30% instead of full),
  so it supports the Primary rather than duplicating it.
- **Ordnance** — your heavy hitter: flat damage plus shield and armor
  damage, with its own effect.
- **Shield** — hit points, recharge rate, and damage mitigation, plus a
  behavior archetype on newer shields (Standard, and types such as Nova,
  Absorb, Amp, and Turtle). The recharge rate is live: on any tick where
  you take no damage, the shield refills at that rate, up to full (the
  Combat page carries the full rule). A shield's art shows its behavior: each
  archetype has its own form (Standard's finned housing, Nova's shutter
  ring, Absorb's shelled orb, Amp's capacitor towers, Turtle's bulwark
  slab), the body wears its element's colors, and the frame carries its
  rarity.
- **Class Mod** — boosts one skill tree and specific nodes in it. Its
  artwork is a different device per tree (a Gunslinger core, a
  Demolition drive, a Scavenger chip, a Fixer relay rig), and the
  nodes it boosts light up as pips on the device face — position is
  the node, brightness is how hard it boosts.
- **Relic** — a pure affix piece: no base stats of its own, all rolled
  bonuses. Four **named craft relics** break the rolled pattern on
  purpose: their workshop effects are fixed (never rolled, never
  reforgeable) — see [[Crafting]] § Craft relics. A relic's picture is the object its name names — a Neural
  Key looks like a key, a Void Prism like a prism — and where it
  dropped only changes the base it rests on, never its shape.

The eighth slot is your **vehicle**, which works differently enough to
have its own page: [[Vehicles and the Garage]].

## Saved builds

You can save up to **5 builds** — free, no unlocks. A build captures
all eight slots (vehicle included) plus your belt assignments, so one
tap swaps your whole kit: boss build, farming build, market-day
build.

Every build also wears a **glyph** next to its name — a gun for the
combat kit, an anvil for the crafting kit, a truck for the courier
set. Pick one in **Manage** with the **Icon** control; the glyph
rides the build's chip and the Loadout header, so your kits read
apart at a glance. A new build starts with the gun.

Applying a build is one checked operation, not a best-effort shuffle.
Every slot either equips or tells you exactly why it didn't:

- **Gone** — the saved item was sold, salvaged, or traded away. Pick
  a replacement for that slot right from the report.
- **Listed** — the item is up on the market. One tap delists it and
  finishes the apply.
- **Out on dispatch** — the item is away on a mission; the report
  shows when it returns, or you can recall the mission and apply.
- **Committed to a job** — the item is in a repair or shield-tech
  job; it frees up when the job finishes.

Whatever can equip, equips — a partial apply still lands the rest of
the build and names the slots that need attention. A build only
shows as your active build once every slot actually landed, so the
label never claims a kit you aren't wearing.

## Weapons: type × manufacturer × element

Every weapon is built from three choices the roll makes for you:

**6 weapon types.** Pistol (balanced all-rounder), SMG (fast, ramping,
status-friendly), Shotgun (burst and multi-hit wave clearing), Sniper
(high crit, built for boss killing), Launcher (slow, huge hits, armor
break and stagger), and Beam (the elemental/status specialist).

**6 manufacturers**, each with a baked-in identity. Redline bakes in
attack speed and ramping damage. Ironwood is crits, precision, and boss
killing. BlastForge is explosions, splash, and armor cracking.
Prismatek specializes in elements, with status chance and status damage
baked into every roll. ThrowTech builds deployable tech with extra wave
damage. HelixWorks is modular and flexible, with a better roll-quality
floor on every roll.

Each maker is one founder's outfit, and a weapon's card says whose:
under the Maker row, the inspect sheet and the cache-reveal deck print
the founder's name and the house slogan — Della Voss of Redline ("It
only gets faster."), Amos Thorne of Ironwood, Hollis Brandt of
BlastForge, Iris Calloway of Prismatek, Tobin Larkin of ThrowTech,
Ada Kessler of HelixWorks (full table in [[Reference]]).

**6 elements.** Kinetic is the neutral baseline. Fire burns flesh and
organic targets over time but struggles against shields. Shock breaks
shields and struggles against heavy armor. Corrosive eats armor and
mechanical targets. Cryo slows and staggers, helping against fast and
enraging enemies. Void is high-variance power aimed at elites and
bosses. Matching an element to a target's weakness pays a ×1.3
multiplier; hitting a resistance pays ×0.7.

### How a weapon looks

Every weapon picture in the game is drawn from the actual item — its
type, manufacturer, element, rarity, affixes, and roll
quality — never a generic icon. One rendering serves every surface:
the gun in your hunter's hands on the stage is the same picture as
its card (inventory, market, loot, inspect, collections) — the
painting carries no display furniture to fold away. Compact
list rows and feed thumbnails use a smaller render of the same
painting.

Each type from each manufacturer has its own painting, and every
copy of that combination shows the same painting. Each manufacturer
owns a signature silhouette, readable by shape
before color: Redline is a swept **wedge** with a skeleton stock,
Ironwood a wooden **longbow**, BlastForge a bolted **anvil** slab,
Prismatek a faceted **prism**, ThrowTech a bolted-together **kit**,
and HelixWorks a rounded **coil** wrapped in brass rings.

What makes your copy yours rides on top of the painting. Your
weapon's element re-lights the painting's glow window — the lit
chamber window (on a beam rifle, the window and the channel along
its spine) — in the element's own colors. Your affixes stamp small
decals onto the body, and your roll quality shows as condition: a
beat-up gun's painting is speckled with wear, a mint one is clean,
and a godroll sparkles.

All of the game's art renders as pixels on canvas — item art,
icons, and interface marks alike. No vector-drawn art remains in
the game; the only vector mark anywhere is the Google "G" on the
sign-in button, which is Google's brand glyph, not game art.

The element shows in the painting's lit window, in the element's
color. Kinetic has no light of its own — the window dims to plain
grey metal, honestly unlit. Rarity shows in the frame and finish
around the painting — an edge glow on Epic, a gold halo on
Legendary (in hand, a Legendary keeps its gold trim; the halo ring
itself is card display only). Named legendaries keep their own
bespoke art on every surface: each one is its own painting, the
same portrait everywhere, and a named legendary is never worn or
stamped — its picture is fixed, exactly as it was made.

Shields, relics, class mods and ordnance picture differently: each
form is a full painting, the same portrait on every surface. A
shield's element recolors the painting's lit surfaces — its
emitter heart and glow lines — while the body stays the same
metal in every colorway; a class mod's casing painting arrives
with its deck window empty, and the live node field is drawn into
that window from the mod's own boosts.

## Manufacturer set bonuses

Wearing one maker's gear is a build, not a coincidence. Every equipped
item that carries a manufacturer's tag counts toward that maker's set:
weapons always carry their maker's tag, and shields, class mods,
relics, and ordnance rolled since the set system shipped carry theirs
too (older pieces were never stamped and simply don't count — nothing
you own was changed retroactively). At **2 pieces** and **4 pieces**
the set pays a breakpoint bonus:

| Maker | 2-pc | 4-pc |
| --- | --- | --- |
| Redline | Redline Rhythm — +6% attack speed, +4% weapon damage | Crit Streak Ramp — +8% crit chance, +6% attack speed |
| Ironwood | Heartwood Plating — +10% survival | Old-Growth Frame — +6% weapon damage, +10% survival |
| BlastForge | Forged Payload — +6% status chance, +15% status damage | Full Detonation — +8% weapon damage, +15% status damage |
| Prismatek | Prism Alignment — +5% crit chance | Full Spectrum — +40% crit damage, +5% crit chance |
| ThrowTech | Loose Grip — +8% status chance | Shieldbreaker Tempo — +25% shield damage, +6% status chance |
| HelixWorks | Helix Plating — +20% shield damage | Double Helix — +25% armor damage, +15% shield damage |

Both breakpoints stack: a 4-pc set pays its 2-pc bonus as well. The
bonuses are itemization — they come from the gear on your back, priced
by the same math everywhere (roaming, bosses, Endless, the World
Boss). They are **not** Manufacturer Standing: Standing is reputation
you earn with a maker over a lifetime and buys access and cosmetics;
set bonuses are stats you wear today and lose the moment you swap the
piece out.

Your current sets live on the Gear page: the **Synergy Strip** under
the Loadout header names each maker's piece count and lit breakpoints,
and tapping it opens the Build Synergies sheet with every maker's
progress and every [[Legendary-Effects#overclock-combos|Overclock
Combo]]'s state. The Trade prices crossings before you commit — a
swap that completes or breaks a breakpoint says so in plain words
("Activates Prismatek 4-pc", "Breaks Ironwood 2-pc") — and a cache
reveal flags a piece that would complete a set the moment it lands.

## Rarity and affixes

Gear rolls in **5 rarities**, and rarity sets how many affixes (rolled
bonus lines) the item carries:

- **Common** — 0–1 affixes
- **Uncommon** — 1 affix
- **Rare** — 2 affixes
- **Epic** — 3 affixes
- **Legendary** — 4–5 affixes

Higher rarity also rolls better on average: each tier adds a roll-quality
bias (Uncommon +5, Rare +10, Epic +15, Legendary +20). **Roll quality**
itself runs 0–100 and is labeled Poor, Low, Standard, Strong, Excellent,
and — at 96 or better — God Roll. Two items with the same name and rarity
can be very different items; the affixes and the roll quality are why.

Legendary weapons can additionally carry one named
[[Legendary Effects|legendary effect]] — see that page for how they work.

## The one gear home

Everything gear lives on the **Gear tab**, as one merged page — the
Loadout page. Everything below is on it, in one scroll:

[[images/ui/gear-loadout.png]]

*The Loadout page on day one: your hunter on the doll stage, the three gun rows down the right, the accessory band beneath, and the inventory below.*

Three **jump chips** under the strip — **Loadout · Inventory ·
Belt** — take you straight to that section of the page.
The inventory begins below the whole doll and the belt sits
under the inventory, so the chips are the fast way down (and
back up) instead of a long scroll.

- **The doll zone** — the equip surface: your hunter stands on a
  compact stage wearing your actual equipped gear — your primary
  weapon in his hands, shield, relic, and belt mounted on the
  figure. The stage carries a **Wardrobe** door (its home is on
  your Hunter profile; the door here is a shortcut) and, at its
  foot, your **DPS and HP** plate. Down the right side, the three
  gun slots are full rows — Primary biggest, with the rolled gun
  itself drawn wide — and the four accessories (Shield, Class Mod,
  Relic, Ordnance) sit in a band beneath. Each slot block prints
  the item's name in its rarity color and a **perk line**: the
  headline stat (DPS for a weapon, HP for a shield, payload for
  ordnance, node count for a class mod, the lead bonus for a
  relic) followed by the item's next real perks — status chance
  and crit on a weapon, mitigation and recharge on a shield, and
  so on. Rarity and element are read by color — the name's color
  is the rarity, the icon's tint is the element — never spelled
  out in the line. Tap any block to open the **slot picker** for
  that slot. The picker windows its candidate list the way the
  inventory does: past a few dozen candidates, only the rows
  around your scroll position are mounted, so even a deep
  inventory opens instantly — search, filters, and sort still
  cover every candidate. Your vehicle slot lives here too: it is the
  **button** in the panel's top-right corner — equipped vehicle,
  yield, tank, condition — and it opens the **Garage**, which
  expands in place under the panel with everything vehicle:
  equip, refuel, and repair (see [[Vehicles and the Garage]]).
  (Your credits, scrap, keys, and item count print once, in the
  strip at the top of the tab.)
- **Inventory** — everything you own, with salvage/recycle. Its
  header and toolbar stick to the top while you scroll. Two views:
  the **Grid** shows each item as a card — headline stats and the
  item's own rolled affix lines — while the **List** is one line
  per item for fast scanning: its level in a small LV column, the
  item's picture (kept bare), its element as a small badge beside
  the picture (the badge's color and symbol are the element; it is
  never spelled out), its full name in its rarity color — long
  names wrap onto a second line rather than cutting off — and the
  one number that kind is judged by (a weapon's DPS, a shield's
  HP, ordnance damage, a class mod's boost, a relic's top affix).
  Equipped items carry their slot chip; locked items carry the
  lock. Everything else about an item — affixes, maker, source,
  the rest of its stats — is on its inspect sheet, one tap away.
  The ⇄ button on a row starts a comparison: tap it on one item,
  then on another, and the two open side by side (tap it again on
  the same item to cancel). For weapons the cards print power,
  damage, and crit with their differences; for every other kind
  the second card carries the same delta strip the slot picker
  rows use — shield HP and mitigation, ordnance payload, a class
  mod's node boosts by name, a relic's affixes gained and lost —
  so a comparison reads the same on either surface.
- **Sorting** — one dropdown at the top of the inventory. The
  **General** group comes first — Best Overall, Rarity, Item
  Level, Newest, Name, Activity Value, Affix Count, Salvage
  Value — and applies to everything you own. Below it, one
  labeled group per kind carries that kind's real stats: weapon
  DPS, damage, crit chance and crit damage, status, attack
  speed, boss and farm power; shield HP, mitigation, recharge;
  ordnance payload, shield damage, armor damage; class mod node
  boosts; relic idle, drop, and scrap values. Picking a kind's
  stat also narrows the list to that kind — sorting by shield
  HP means you are looking at shields — and a banner under the
  toolbar says so, with a one-tap **All gear** return. General
  sorts always cover the full list again. Sorts run highest
  first (names run A–Z), with a direction toggle beside the
  menu, and your choice is remembered between sessions.
  Equipped items stay pinned at the top either way.
- **Belt & Stacks** — your belt, plus every stack you carry:
  consumable batches with their quality % printed, materials,
  and essences. (Up in the Loadout panel, the belt's three slots
  print under a **Consumable Belt** label with a **?** beside it —
  the ? carries the belt's explanation: slots load at the Loadout
  Bench, all owned consumables auto-activate while roaming, and
  changes verify server-side with no Save button.)
- **The Workshop status strip** — at the page's foot, printing the
  bench at a glance (jobs running / queued / ready, and whether
  Craft holds your action slot); it opens the **Workshop** on the
  Home tab's Craft workspace, where the bench lives (see
  [[Crafting]]).

Tap any item to open its **inspect sheet**: full stats, affixes, source,
and your options — equip or unequip it, lock it (locked items are
protected from salvage), or salvage it. A legendary weapon's effect —
its name and what it does — prints at the top of its sheet, inside the
item's own header card. A class mod's sheet names the
hunter it belongs to (Vesper Cole · Gunslinger, and so on) — a mod only
works on its own hunter. The stat deck is one shared
rendering everywhere it appears: the inspect sheet and the
[[Caches|cache reveal]] print the same numbers the same way — DPS,
every affix spelled out, and a legendary effect's name *and* what it
does — so the deck you read at the reveal is the deck you inspect
later, word for word.

[[images/ui/gear-inspect.png]]

*An inspect sheet: the item drawn at card size, its headline numbers and rolled stats, where it came from, and the actions you can take on it.*

### The Trade: what a swap does to your build

For a weapon, the inspect sheet prints **The Trade** directly under
the item's header card, above the stat poster — the item weighed
against the piece it would replace. (Other gear reads its poster
first, as before.) Two groups, and
only the numbers that actually change: **You gain** and **You give
up**, each line showing the value your hunter ends up with and the
signed change beside it — DPS, HP, shield and armor break, rare
find, offline earnings, scrap, XP, and the activity rates your
skills feed (crafting and salvage speed, market bonuses, and the
rest). The things no single number can carry print as their own
lines: a legendary effect you'd gain or lose, **with what it does**;
affixes gained and lost by name; a class mod's skill-node boosts by
skill name; and an action skill a swap would qualify you for — or
cost you. If a swap moves nothing, the sheet says so plainly: *No
build change.* When you've picked a boss, the DPS line prices
against that boss, like your Home rundown. The same Trade prints in
the Market's inspect sheet, weighed against your equipped piece —
it's the buy decision, answered before you spend.

The slot picker and the Market's item rows carry the lighter half
of the comparison: a compact strip of the item's own numbers against
the equipped piece — weapon DPS first, relic affixes by name, class
mod boosts by skill name — so you can scan a list fast, then open
the inspect sheet for the full build trade before you commit.

One honesty fix rides with this: your **class mod's skill boosts
now count in every number the game shows you** — Home, Profile,
boss prep, and The Trade all price the boosted skills, the same
values the game has always paid out. If you wear a class mod, your
skill-driven numbers on screen went up to meet the truth; nothing
about payouts changed.
payout, and the salvage result names exactly what you got. Salvaging a
Legendary also pays out **legendary cores** — see [[Collections]] for
the exact yield, because cores are the scarcest currency in the game.
Crafting materials come back only one way: with the **King of Scrap**
keystone, breaking down a **Common** item can pay one bonus material
matched to the item's kind (weapons lean toward Ballistic Parts,
shields and ordnance toward Reactive Components, class mods and
relics toward Tech, everything else toward Scrap Alloy). Essences
never come from salvage — roam for those, or buy them.

**Bulk salvage** clears space in one move. The salvage button on the
Gear tab opens a rarity sheet — **Commons only**, **Uncommon & under**,
**Rare & under**, or **Epic & under** — with the live count each level
would take. Pick one and the sheet closes right away: everything
eligible at or under that rarity leaves your inventory immediately
and the settlement finishes in the background, followed by one summary
card showing the totals you gained when it lands. If a settlement
ever fails, nothing is scrapped — the items come back and a notice
says so. **Epic & under** asks you to
confirm first, with the epic count stated. Locked and equipped items
are always left alone — and so is any gear assigned to a benched
hunter's saved loadout, even when it is not the set in your hands —
and **Legendaries are never bulk-scrapped** —
they are salvaged one at a time from the item's inspect sheet.

**Auto-Salvage Rules** (in Settings) put that same breakdown on
autopilot for fresh drops. Set a max rarity (up to **Epic** — never
Legendary), a max roll quality, and a yield: **Scrap**, or
**Materials**, which breaks each item down into +1 of its kind's
crafting material instead (weapons → Ballistic Parts, shields and
ordnance → Reactive Components, class mods and relics → Tech) and
reports the scrap you traded away. Whenever a **roaming claim** or an
**offline settlement** stores new drops, each drop at or under both
caps is salvaged on the spot, for exactly what manual salvage would
have paid — skill bonuses like Hoarder's Instinct included. Boss
loot, cache contents, market deliveries, and crafted items are never
auto-salvaged, and the rule never reaches back into your existing
bag: it only ever sees the drops a settlement just brought in. Every
auto-salvage is announced — a feed line per item, a summary in the
claim and the offline recap, and a marked record in the
[[Activity-Log]].

## Reforge: fix one affix

The **reforge bench** rerolls **one** rolled affix on a weapon, shield,
class mod, relic, or ordnance piece, drawing the replacement from the
same pool the item originally rolled from.

- **Cost:** scrap equal to **3× the item's own salvage value**, so the
  price scales with the item's rarity and level.
- **Legendary items** additionally burn **2 legendary cores** per reroll.
  Short on cores at the bench, the confirm's core line carries the
  quick-buy **+** — it opens the [[Crafting|quick-buy sheet]] priced
  for exactly the gap, so the reforge in front of you never waits on
  a Market trip. (The cost's Scrap half never carries a **+** —
  Scrap is earned, not bought.)
- A reforge changes that one affix and nothing else. Rarity, level,
  element, manufacturer, roll quality, and a weapon's legendary effect
  are the item's identity — they never change, a non-Legendary can never
  gain a legendary effect here, and a Legendary never loses one.
- **Vehicles cannot be reforged** — they are a separate item family
  managed in the Garage.

Reforging is a decision, not a chore: you are burning roughly three
items' worth of salvage to fix one keeper. Save it for items you intend
to keep.

## Where gear comes from

Roaming drops, [[Bosses|boss loot]], [[Caches]], the [[The Market|player
market]], and the [[Crafting|Workshop]] all feed the same inventory.
Workshop gear is capped at Epic — Legendaries are found, not made. Boss
prep shows you the boss's mechanics and your own numbers, never a
computed win chance; choosing which gear to bring is the game. See
[[Combat]] for how these stats meet an enemy, and [[Reference]] for the
full data tables. The Reference pictures all of it, too: every weapon
frame by type and maker, every element read on the frame, and every
shield, ordnance, class mod, and relic form the game renders.

---

_Source of truth: `src/constants/weaponTypes.ts`, `src/constants/manufacturers.ts`, `src/constants/elements.ts`, `src/constants/rarities.ts`, `src/content/reforge.ts`, `src/screens/ChestScreen.tsx`, `src/screens/InventoryScreen.tsx`, `src/store/slices/loadoutSlice.ts`, `src/lib/gear/affixPools.ts`. Last synced from the repo `wiki/` directory — see `.sync-sha` for the master commit this page was published from._
