/**
 * Visual overhaul structure (§4/§5) — manifest completeness for every
 * area/enemy/boss/prop/segment the new systems reference, palette
 * determinism, compositor instance fidelity (the §4.2 audit fixes),
 * the animated-node budget, and the art payload budget.
 */
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import manifestData from '@/assets/pixel/manifest.json';
import { ROAMING_AREAS } from '@/constants/roamingAreas';
import { REGION_1_BOSSES } from '@/constants/bosses';
import { ROAMING_EVENTS_BY_AREA } from '@/content/roamingEvents';
import { AREA_VISUALS, PIXEL_BOSS_ARENAS } from '@/content/areaPalettes';
import { ACTION_SETS, GRAMMAR } from '@/lib/pixel/grammar';
import { ELEMENT_DIALECTS } from '@/lib/pixel/elementFx';
import { MOVEMENT } from '@/lib/pixel/movement';
import { countRigNodes, enemyRig } from '@/lib/pixel/rig';
import { HUNTER_HEAD_VARIANTS } from '@/lib/pixel/headParts';
import { STANDARD_ISSUE } from '@/lib/pixel/standardIssue';
import { countPartNodes } from '@/lib/pixel/parts';
import { remapPixelData, type PaletteSpec } from '@/lib/pixel/paletteSwap';
import { composePixelWeapon, type PixelWeaponInput } from '@/lib/pixel/weaponCompositor';
import { Element, Manufacturer, Rarity, WeaponType } from '@/types/game';

const sprites = (manifestData as { sprites: Record<string, { src: string }> }).sprites;
const has = (id: string) => id in sprites;

const AREA_SLUG: Record<string, string> = {
  dustwaste_frontier: 'dustwaste',
  redline_circuit: 'redline',
  ironwood_bastion: 'ironwood',
  blastforge_yards: 'blastforge',
  prismatek_reactor: 'prismatek',
  throwtech_dumpnet: 'throwtech',
  helixworks_labyrinth: 'helixworks',
};

describe('manifest completeness (§4)', () => {
  it('every area resolves its one background painting (re-cuts retired)', () => {
    for (const area of ROAMING_AREAS) {
      const slug = AREA_SLUG[area.id];
      expect(has(`zone-${slug}-bg`), `${slug} bg`).toBe(true);
      // The parallax re-cuts retired with the vista band system
      // (plain-bg ruling, 2026-11-11): no band ids exist.
      expect(has(`zone-${slug}-far`), `${slug} far retired`).toBe(false);
      expect(has(`zone-${slug}-mid`), `${slug} mid retired`).toBe(false);
      expect(has(`zone-${slug}-near`), `${slug} near retired`).toBe(false);
    }
  });

  it('every archetype resolves its sprite and rig kit', () => {
    // The baked death-pose sprites (death-{archetype}-{a,b}) were
    // deleted in the 2026-11-07 hero ship slice: nothing ever rendered
    // them — stage death is played by the rig's `death` pose — and they
    // cost 244,492 B of payload. Do not re-add them here; if death
    // poses return, they are authored on the rig, not baked flats.
    for (const archetype of ['fodder', 'runner', 'brute', 'sniper', 'elite']) {
      const rig = enemyRig(archetype);
      for (const seg of rig.segments) expect(has(seg.spriteId), seg.spriteId).toBe(true);
    }
    for (const part of Object.values(STANDARD_ISSUE.parts)) {
      if (part) expect(has(part.spriteId), part.spriteId).toBe(true);
    }
    for (const variant of HUNTER_HEAD_VARIANTS) expect(has(variant.spriteId), variant.spriteId).toBe(true);
  });

  it('every boss resolves its sprite, unique arena, and arena prop', () => {
    for (const boss of REGION_1_BOSSES) {
      const arena = PIXEL_BOSS_ARENAS[boss.id];
      expect(arena, `arena for ${boss.id}`).toBeTruthy();
      expect(has(arena.backgroundId), arena.backgroundId).toBe(true);
      expect(has(arena.propId), arena.propId).toBe(true);
      expect(has(`boss-${boss.id.replace(/_/g, '-')}`)).toBe(true);
    }
    const arenaIds = new Set(Object.values(PIXEL_BOSS_ARENAS).map((a) => a.backgroundId));
    expect(arenaIds.size).toBe(REGION_1_BOSSES.length);
  });

  it('every event prop, area visual, dialect status, and action set resolves', () => {
    for (const events of Object.values(ROAMING_EVENTS_BY_AREA)) {
      for (const def of events) expect(has(def.propId), def.propId).toBe(true);
    }
    for (const visuals of Object.values(AREA_VISUALS)) {
      for (const propId of visuals.animatedProps) expect(has(propId), propId).toBe(true);
      expect(has(visuals.signaturePartId), visuals.signaturePartId).toBe(true);
      if (visuals.eliteSpriteId) expect(has(visuals.eliteSpriteId)).toBe(true);
    }
    for (const dialect of Object.values(ELEMENT_DIALECTS)) {
      expect(has(dialect.statusSpriteId), dialect.statusSpriteId).toBe(true);
    }
    for (const set of Object.values(ACTION_SETS)) {
      for (const spriteId of set) expect(has(spriteId), spriteId).toBe(true);
    }
    for (const id of [
      'prop-elite-banner', 'prop-hot-pennant', 'gear-shield-emitter', 'gear-relic-sigil',
      'gear-pauldron-gunslinger', 'gear-pauldron-demolition', 'gear-pauldron-scavenger',
      'vehicle-scrap-bike', 'vehicle-dune-buggy', 'vehicle-utility-rover', 'vehicle-cargo-hauler',
      'vehicle-armored-crawler', 'vehicle-relay-skimmer', 'vehicle-affix-cargo-rack',
      'vehicle-affix-scanner-array', 'vehicle-affix-reinforced-frame', 'vehicle-condition-scuff',
    ]) {
      expect(has(id), id).toBe(true);
    }
  });

  it('part anchors stay inside their part frames', () => {
    for (const part of Object.values(STANDARD_ISSUE.parts)) {
      if (!part) continue;
      for (const anchor of Object.values(part.anchors)) {
        expect(anchor.x).toBeGreaterThanOrEqual(0);
        expect(anchor.x).toBeLessThanOrEqual(part.width);
        expect(anchor.y).toBeGreaterThanOrEqual(0);
        expect(anchor.y).toBeLessThanOrEqual(part.height);
      }
    }
  });
});

describe('palette swaps (§4.4)', () => {
  const palette: PaletteSpec = { hueShiftDeg: 62, saturationScale: 1.1, accent: [127, 176, 105], accentBlend: 0.3 };

  it('are deterministic and alpha-preserving; grays stay gray', () => {
    const px = new Uint8ClampedArray([
      200, 60, 40, 255, // saturated red
      128, 128, 128, 255, // gray
      10, 20, 30, 0, // transparent
    ]);
    const a = new Uint8ClampedArray(px);
    const b = new Uint8ClampedArray(px);
    remapPixelData(a, palette);
    remapPixelData(b, palette);
    expect(Array.from(a)).toEqual(Array.from(b));
    expect(a[7]).toBe(255);
    expect(a[11]).toBe(0);
    // gray pixel unchanged
    expect([a[4], a[5], a[6]]).toEqual([128, 128, 128]);
    // red actually moved
    expect([a[0], a[1], a[2]]).not.toEqual([200, 60, 40]);
  });
});

describe('compositor instance fidelity (§4.2)', () => {
  // Note: the old "spec part variants and compositor part variants
  // agree per slot" case pinned buildWeaponVisualSpec against the
  // compositor. Gear slice 5 deleted buildWeaponVisualSpec (its
  // only live consumers were the retired gear SVG spec builders),
  // leaving the compositor's partVariant as the single source —
  // the two-source agreement the case guarded no longer exists
  // to drift.
  const parts = [
    { slot: 'Barrel' as const, modifier: { baseDamage: 12, statusChance: 5 } },
    { slot: 'Grip' as const, modifier: { attackSpeed: 8 } },
  ];
  const input: PixelWeaponInput = {
    id: 'fidelity-1',
    name: 'Fidelity Test SMG',
    weaponType: WeaponType.SMG,
    manufacturer: Manufacturer.Redline,
    element: Element.Fire,
    rarity: Rarity.Epic,
    pixelSeed: 777,
    parts,
    affixes: [
      { id: 'a1', category: 'combat', stat: 'damage', value: 12, displayText: '+12' },
      { id: 'a2', category: 'elemental', stat: 'statusChance', value: 5, displayText: '+5' },
    ],
    rollQuality: 88,
  };

  it('the full modifier map steers the variants (not just the first entry)', () => {
    const base = composePixelWeapon(input).signature;
    const tweaked = composePixelWeapon({
      ...input,
      parts: [
        { slot: 'Barrel' as const, modifier: { baseDamage: 12, statusChance: 9 } },
        { slot: 'Grip' as const, modifier: { attackSpeed: 8 } },
      ],
    }).signature;
    expect(tweaked).not.toBe(base);
  });

  it('condition treatment changes the render: beat-up ≠ godroll', () => {
    const beatUp = composePixelWeapon({ ...input, rollQuality: 5 });
    const godroll = composePixelWeapon({ ...input, rollQuality: 99 });
    expect(beatUp.condition).toBe('beat-up');
    expect(godroll.condition).toBe('godroll');
    expect(beatUp.signature).not.toBe(godroll.signature);
  });

  it('decals ride the pixel render for affixed instances', () => {
    const render = composePixelWeapon(input);
    expect(render.decals.length).toBeGreaterThan(0);
    const bare = composePixelWeapon({ ...input, affixes: [] });
    expect(bare.decals).toHaveLength(0);
  });
});

describe('performance + payload budgets (§4.9)', () => {
  it('a full stage scene stays inside the animated-node budget', () => {
    const nodes =
      countPartNodes(STANDARD_ISSUE) + // hunter parts 10
      1 + // held weapon layer
      countRigNodes(enemyRig('brute')) + // enemy rig 4
      3 + // parallax layers
      2 + // animated props
      1 + // weather tint
      1 + // hot pennant
      5 + // tracers (max cadence) + muzzle + sparks + status + hit flash
      5 + // vehicle + 3 affix overlays + status bars
      6; // gear overlays (shield, relic, pauldron, 3 belt)
    expect(nodes).toBeLessThanOrEqual(MOVEMENT.SEGMENT.MAX_ANIMATED_NODES);
    expect(GRAMMAR.card.widthPx).toBeGreaterThan(0);
  });

  it('a full vista stage stays inside the animated-node budget', () => {
    // The vista composition swaps the DOM dressing, nothing else:
    // the background is ONE plain painting (no band strips — the
    // V1 band stack retired with the plain-bg ruling, 2026-11-11),
    // and the drifting aprops + the generic ember spans are
    // superseded by 4 ambient canvases (far/mid/near/stage) whose
    // elements instance from scene data — canvas draws, not DOM
    // nodes, so the count is the canvases themselves.
    const nodes =
      countPartNodes(STANDARD_ISSUE) + // hunter parts 10
      1 + // held weapon layer
      countRigNodes(enemyRig('brute')) + // enemy rig 4
      4 + // ambient canvases (far, mid, near, stage)
      1 + // weather tint
      1 + // hot pennant
      5 + // tracers (max cadence) + muzzle + sparks + status + hit flash
      5 + // vehicle + 3 affix overlays + status bars
      6; // gear overlays (shield, relic, pauldron, 3 belt)
    expect(nodes).toBeLessThanOrEqual(MOVEMENT.SEGMENT.MAX_ANIMATED_NODES);
  });

  it('the shipped sprite payload stays inside the documented ceiling', () => {
    let total = 0;
    for (const entry of Object.values(sprites)) {
      total += statSync(join(process.cwd(), 'src/assets/pixel', entry.src)).size;
    }
    // Master shipped ~6.4MB; the overhaul adds ~3.5MB of rig segments,
    // layers, arenas, props, and vehicles. Ceiling pins the total so
    // future art lands deliberately, not by drift.
    // M4 (0053) raises the ceiling DELIBERATELY for the first skin
    // wave, with per-skin accounting (manifest-registered bytes):
    // pre-M4 total 11,375,686 B; Bulwark (T3 shaped, 10 parts)
    // +139,971 B; Dreadplate (T2 repaint, 10 parts) +87,194 B;
    // wave-1 total 11,602,851 B. The new ceiling leaves ~17 KB of
    // headroom — the next skin lands with its own accounting and
    // its own deliberate raise, exactly like this one.
    // Hero pxl ship (2026-11-07): the character conversion REPLACED
    // the 39 baked character sprites (413,061 B on this tree) with
    // pxl-authored renders — 38 ship (34,483 B incl. the retained H1
    // hood cowl; the pxl hood was excluded by owner ruling) for
    // −378,578 B — and the 10 never-rendered death-pose sprites were
    // deleted (−244,492 B). Post-ship total 10,971,493 B. The ceiling
    // is NOT lowered: it stays 11,620,000 by owner ruling (held
    // deliberately, 2026-11-06), and the freed ~649 KB is headroom
    // for the bestiary conversion, which lands with its own
    // accounting exactly like this one.
    // V1 vista landing (2026-11-07): the 28 zone paintings (JPG
    // stacks, 2,753,117 B) leave the bundle; the eight authored
    // vista sets (bands + ambient + camp props, 66,305 B) replace
    // them — a −2,686,812 B delta; manifest-sum total on this tree
    // after landing: 8,260,959 B. The ceiling stays 11,620,000 by
    // the same owner ruling.
    // V4 legendaries (2026-11-08): the 26 bespoke legendary weapon
    // PNGs (1,478,328 B) leave the bundle; each legendary is now a
    // hand-authored pxl piece set in legendaryAuthoredData.ts
    // (code-side data, outside this manifest sum) rendering through
    // the weapon compositors. Manifest-sum total after V4:
    // 6,782,631 B. The ceiling stays 11,620,000 by the same owner
    // ruling — held, not lowered.
    // Top-Choice INT-3 hero (2026-11-11): the 42 adopted Wave 8
    // painterly masters replace the pxl hero sprites. The 37 rig
    // parts ship AT their design frames — partsCompositor's
    // placePartExact copies part sources 1:1 at rotation 0 ("a
    // direct copy, not a resample"), so source px == design px is
    // the rig's placement law; the paintings are downscaled onto
    // the exact grid the game composes on (premultiplied LANCZOS;
    // ship alpha split at the keying threshold >127 so coverage is
    // visible coverage, not the darkness ramp's pale wash).
    // The 5 gear-* mounted portraits are scaled-display art
    // (gearMounts declares display widths) and keep a hi-def ship
    // form, like weapon rasters. Hero family 59,346 B -> 249,625 B
    // (per-part accounting in scripts/top-choice-hero-swap.py and
    // the INT-3 PR body). Dread Head has no master (two pipeline
    // refusals; owner ruling: leave) and its sprite is unchanged;
    // the hood is untouched.
    // Top-Choice INT-1 weapons (2026-11-11): the production
    // sprite layer for the adopted weapon paintings lands — 26
    // legendaries (legendary-painting-*, 2,903,472 B) + 36 bases
    // (weapon-base-*, 2,422,978 B) registered behind their trims
    // (spriteProduction / weaponPaintingData), palette-256 with
    // true alpha via the Wave 15 key_white recipe at the 1440
    // card-width class. NO existing sprite file is modified and
    // the in-game weapon renderers are untouched — the compositors
    // still paint from authored data (V4); wiring the paintings
    // into PixelWeapon is the scoped renderer step recorded in
    // docs/top-choice-weapon-integration.md (needs the owner's
    // source-of-truth / variety / element rulings first).
    // INT-2 gear paintings (2026-11-11): the Top-Choice gear family
    // lands — 29 NEW manifest sprites carrying the adopted Wave
    // 3/4/5/6 masters (keyed, content-cropped, palette-256, native
    // master size; derived by scripts/wiki-gen/
    // derive-gear-paintings.py): shields 5 = 1,553,437 B, relics
    // 16 = 3,505,470 B, class mods 4 = 888,116 B, ordnance
    // 4 = 674,508 B — family total 6,621,531 B. The families REPLACE
    // nothing in the manifest (gear rendered 100% procedurally
    // before; the grammars stay as the fallback for identities with
    // no painting). Manifest total 6,721,903 → 13,343,434 B. Per
    // the slice instruction the ceiling literal is set to this
    // branch's measured total, so the check now pins drift exactly
    // at the INT-2 landing (the parent reconciles the pin across
    // the parallel INT slices at merge time).
    // Vistas plain-bg (2026-11-11, INT-6): the layered vista sets
    // (24 band strips 38,227 B + 8 texel backgrounds 17,957 B =
    // 56,184 B) leave the bundle; the 8 adopted master paintings
    // (Top-Choice Wave 9.75 raw masters at Scenario-S shape — JPEG
    // q88, 1440 wide; BlastForge carries its plain-bg re-roll)
    // arrive at 1,997,744 B — a +1,941,560 B delta. Ambient sprites
    // and camp props (10,318 B) are untouched.

    // INT-7 cache screen (2026-11-11): the Top-Choice cache family
    // lands — prop-cache-crate 8,140 → 257,414 B (the keyed-crop
    // palette-256 of the graded logo-identity closed master),
    // prop-buried-cache 7,915 → 558,552 B (the adopted buried render,
    // keyed with the wave's border-flood recipe), and the NEW
    // prop-cache-crate-open 288,747 B (the reveal's ignition frame).
    // Family before 16,055 B, after 1,104,713 B; manifest total
    // 6,721,903 → 7,810,561 B. Per the slice instruction the ceiling
    // literal is set to this branch's measured total, so the check
    // now pins drift exactly at the INT-7 landing.
    // Top-Choice INT-5 (2026-11-11): the vehicles + set-pieces slice
    // swaps 34 sprites to the adopted Top-Choice paintings (palette-256
    // with true alpha, keyed full-frame at native master dimensions
    // via scripts/top-choice-vehicles-setpieces-swap.py — INT-7's
    // shipped cache family is the form's precedent). Accounting:
    // vehicle bases 80,077 B → 3,516,186 B (+3,436,109; the seven
    // adopted Wave 7.5 colorway masters, 3,508,202 B palette-256
    // before keying — the shipped files carry the keyed alpha; the
    // utility rover is the masked v2 grade, 554,190 B, not the
    // rejected v1); vehicle overlays 71,777 B → 2,773,330 B
    // (+2,701,553; the Wave 7 navy masters keyed in their own right —
    // the colorway pass graded bases only, so the overlay artwork rides
    // unchanged while its shipping form becomes the program's);
    // set pieces 99,874 B → 7,916,016 B (+7,816,142; the 21 adopted
    // Wave 10 masters, 7,878,811 B palette-256 before keying).
    // Manifest total on the INT-5 base after landing: 20,675,707 B
    // (base 6,721,903 B + 13,953,804 B). Reconciled onto master
    // 0e33d530 at the merge drill (INT-7 cache family rides:
    // 308 entries), the measured total is 21,764,365 B and the
    // ceiling literal follows it; final reconciliation lands when
    // all slices merge. The former 11,620,000
    // ceiling is retired by this landing — the owner's Top-Choice
    // adoption (2026-11-11) rules the paintings ship at their shipping
    // shapes, and the Top-Choice Brief's floor 8 pins the ceiling per
    // slice with per-family accounting. Per the slice instruction the
    // ceiling literal is set to this branch's measured total, so the
    // check now pins drift exactly at the INT-5 landing.
    // Reconciliation (parent merge drill, 2026-11-11, FINAL):
    // manifest = master after the INT-6 vistas landing (423
    // entries, 29,582,984 B — the 24 band sprites deleted, the
    // 8 zone/camp bg records swapped to the plain paintings) +
    // this slice's 29 gear entries (+6,621,531 B) = 452
    // entries, measured 36,204,515 B on the reconciled tree,
    // every record asserted against its file; the ceiling
    // literal follows the unified total +1. All ten Top-Choice
    // integration slices have now landed — this pin is the
    // program's final manifest state.
    // SI torso slash fix (2026-11-11): part-si-torso re-derived
    // from the slash-painted-out Wave 8 master, 6,085 → 5,936 B
    // (−149 B); the ceiling literal follows the total +1.
    // Bulwark torso slash fix (2026-11-11): part-bulwark-torso
    // re-derived from the slash-painted-out Wave 8 master (the
    // framed chest diamond accent preserved pixel-exact), 6,596 →
    // 6,497 B (−99 B); the ceiling literal follows the total +1.
        // Stage-iteration pxl interiors (2026-11-12): the three set
    // pieces whose interiors shipped blank white are painted in.
    // INT-5 keyed the masters with the key_white border-flood
    // recipe, which cannot reach white enclosed by the frame —
    // and the masters were never painted there — so set-bay-lift,
    // set-vendor-stall, and set-calibration-rig carried white
    // holes (census, central 40%, near-white >= 250: 76.5 / 70.1
    // / 57.4% vs <= 2.4% for the other eighteen). Painted under
    // the pxl-craft standard in the INT-5 palette-256 form:
    // set-bay-lift 237,797 -> 247,645 B,
    // set-vendor-stall 353,077 -> 353,871 B,
    // set-calibration-rig 185,166 -> 190,750 B
    // (family +16,226 B; white compresses, paint does not).
    // Census after: single digits, in family. The ceiling
    // literal follows the total +1.
    // Cache Hunters slices (b) + (c) (2026-11-15): the four Cast B
    // hunter paintings land (owner ruling 2026-11-15, DESIGN.md
    // §12; paintings-only on stage — the stage figure is a whole
    // painting). All four register kind 'character' at their file
    // dimensions (384 tall, the pixel-key canonical height), the
    // enemy-painting class: hunter-vesper-cole 141,122 B,
    // hunter-silas-boone 134,741 B, hunter-josie-lode 121,478 B,
    // hunter-doc-sutter 106,110 B — family +503,451 B, inside the
    // shipped enemy range at the same height (77,696–188,398 B).
    // No existing sprite is modified or removed by the landing.
    // Manifest total 36,220,493 → 36,723,944 B; the ceiling
    // literal follows the total +1.
    // Rulings batch-3 pixel leg (2026-11-15): the crusher-jaw
    // wedge interior — flat unpainted white enclosed between
    // the jaw and the body — is painted in the sprite's own
    // steel-shadow family, palette-surgical in the shipped
    // palette-256 form: set-refinery-crusher 256,953 ->
    // 277,898 B (+20,945; white compresses, paint does not).
    // The siltstalker arena prop is re-authored as a deliberate
    // texel sprite under pxl-craft (the painterly downscale
    // read as noise at 64x46): arena-prop-skimmer-wreck
    // 6,375 -> 493 B (−5,882). Net +15,063 B on top of the
    // hunters' total: 36,723,944 → 36,739,007 B; the ceiling
    // literal follows the total +1.
    // Crafting-stage composition (2026-11-17): the anvil-free
    // bench painting lands — set-bench-forge-noanvil, 287,454 B,
    // the shipped set-bench-forge with the anvil painted out and
    // the tabletop extended across its footprint (same 1792×1344
    // file dimensions, anchors identical to set-bench-forge).
    // No existing sprite is modified or removed. Manifest total
    // 36,739,007 → 37,026,461 B; the ceiling literal follows the
    // total +1.
    // Extraction set repaint (2026-11-18): the three extraction
    // set pieces are repainted in the painterly timber / canvas /
    // rope handling of the bench family, replacing the neon-glass
    // originals at identical file dimensions (owner ruling
    // 2026-11-18, DESIGN.md §12): set-extract-rig 406,505 ->
    // 564,266 B, set-extract-crates 470,637 -> 564,207 B,
    // set-extract-stakes 466,403 -> 229,565 B — trio +14,493 B
    // net (+1.1% on the family). Manifest total 37,026,461 →
    // 37,040,954 B; the ceiling literal follows the total +1.
    // Glow set repaint (2026-11-18): the nine glow-clash set
    // pieces are replaced by the generation-led v3 set — each
    // piece generated for its own scene's light and judged
    // in-scene (owner ruling 2026-11-18, DESIGN.md §12; the v1
    // isolated generation and the v2 photometric grading pass
    // were both rejected on the way). Identical file dimensions,
    // art only: set-bench-lab 232,825 -> 319,645 B,
    // set-calibration-rig 190,750 -> 282,509 B,
    // set-dispatch-pad 417,377 -> 165,919 B,
    // set-dispatch-route 444,327 -> 189,317 B,
    // set-research-shelf 573,975 -> 433,794 B,
    // set-research-terminal 480,154 -> 376,828 B,
    // set-resurrection-pod 516,066 -> 214,327 B,
    // set-vendor-sign 528,943 -> 248,739 B,
    // set-war-room-table 499,465 -> 196,428 B — the nine
    // −1,456,376 B net (−37.5% on the family). Manifest total
    // 37,040,954 → 35,584,578 B; the ceiling literal follows
    // the total +1.
    // Icon skill tree (2026-11-18): the board's medallion icon
    // set lands — 88 NEW manifest sprites, one generated
    // 128×128 icon per skill node across all four trees (kind
    // skill-icon; owner ruling 2026-11-18, DESIGN.md §12):
    // Gunslinger 22, Demolition 22, Scavenger 22, Fixer 22 =
    // +2,621,575 B total. No existing sprite is modified or
    // removed. Manifest total 35,584,578 → 38,206,153 B; the
    // ceiling literal follows the total +1.
    // MWG performance PR D (2026-12-01): the lossless WebP pass.
    // The 246 manifest sprites whose consumers are all URL-based
    // (skill icons, items, materials, camp/vista ambient, wallet,
    // aprops, the loot crate) convert PNG -> lossless WebP behind
    // a byte-identical decode-compare gate
    // (scripts/convert-sprites-webp.ts; libwebp cwebp -exact
    // encodes, dwebp decodes back, and the repo's own pngCodec
    // verifies the round trip is RGBA-identical, including the RGB
    // stored under fully transparent pixels): converted family
    // total 3,183,548 -> 1,487,064 B. The remaining families stay
    // PNG by deliberate exclusion: their shipped bytes are decoded
    // by the node-side tooling (golden renderer, wiki generator,
    // painted-render tests — the belt props included: gearMounts'
    // raster proofs decode them through the gear keying) whose
    // only codec is pngCodec.ts, so converting them waits on a
    // node WebP decoder program; the zone/arena JPEGs stay
    // because wiki-gen byte-copies them into wiki plates.
    // Manifest total 38,206,153 -> 36,509,669 B; the ceiling
    // literal follows the total +1.
    expect(total).toBeLessThan(36_509_669 + 1);  });

});
