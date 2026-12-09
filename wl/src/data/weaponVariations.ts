// "Billions of Weapon Variations" procedural catalog & generators for CyberCache.
// - 6 modular weapon part slots x 12 cross-manufacturer parts per slot (72 parts)
// - 45 endgame Weapon Quirks / Anointments (independent of Legendary Effects)
// - 28 distinct tiered affixes (T1-T5 roll tiers) + dynamic Prefix/Suffix naming
// - 30 Dual-Elemental Matrix synergies + 4 Glitch-Forged behaviors

import type {
  AffixRoll,
  AffixTier,
  ElementType,
  GearSlot,
  GlitchBehaviorId,
  ManufacturerId,
  Rarity,
  WeaponPartRoll,
  WeaponPartSlot,
  WeaponQuirkRoll,
  WeaponType,
} from '../types';

export interface ExpandedPartTemplate {
  manufacturer: ManufacturerId;
  name: string;
  visualStyle: string;
  statSummary: string;
  mods: WeaponPartRoll['mods'];
}

// ============================================================================
// 1. 6-SLOT MODULAR WEAPON PART CATALOG (12 CROSS-MANUFACTURER PARTS / SLOT)
// ============================================================================

export const EXPANDED_WEAPON_PART_CATALOG: Record<WeaponPartSlot, ExpandedPartTemplate[]> = {
  barrel: [
    { manufacturer: 'redline', name: 'Vented Spin-Bore', visualStyle: 'vented', statSummary: '+14% ROF, -6% Recoil', mods: { fireRatePct: 14, recoilPct: -6 } },
    { manufacturer: 'redline', name: 'Twin-Spool Rotator', visualStyle: 'rotary', statSummary: '+18% ROF, +8% Mag', mods: { fireRatePct: 18, magSizePct: 8, recoilPct: 6 } },
    { manufacturer: 'ironwood', name: 'Twin Pneumatic Choke', visualStyle: 'heavy', statSummary: '+12% DMG, +1 Pellet', mods: { damagePct: 12, pelletBonus: 1, recoilPct: 8 } },
    { manufacturer: 'ironwood', name: 'Fluted Tungsten Bore', visualStyle: 'fluted', statSummary: '+15% DMG, +10% Crit Mult', mods: { damagePct: 15, critMultPct: 10 } },
    { manufacturer: 'blastforge', name: 'Flared Mortar Shroud', visualStyle: 'flared', statSummary: '+15% DMG, +6% Status', mods: { damagePct: 15, statusChance: 6, fireRatePct: -5 } },
    { manufacturer: 'blastforge', name: 'Slag-Lined Howitzer Tube', visualStyle: 'howitzer', statSummary: '+18% DMG, +1 Pellet', mods: { damagePct: 18, pelletBonus: 1, fireRatePct: -8 } },
    { manufacturer: 'prismatek', name: 'Coherent Prism Tube', visualStyle: 'coil', statSummary: '+10% Status, -10% Recoil', mods: { statusChance: 10, recoilPct: -10, damagePct: 5 } },
    { manufacturer: 'prismatek', name: 'Cryo-Jacketed Emitter', visualStyle: 'jacketed', statSummary: '+14% Status, +8% ROF', mods: { statusChance: 14, fireRatePct: 8 } },
    { manufacturer: 'throwtech', name: 'Quick-Dump Snub', visualStyle: 'stub', statSummary: '+12% Reload, +8% ROF', mods: { reloadPct: 12, fireRatePct: 8 } },
    { manufacturer: 'throwtech', name: 'Salvage Scrap-Pipe', visualStyle: 'scrap', statSummary: '+10% DMG, +14% Reload', mods: { damagePct: 10, reloadPct: 14 } },
    { manufacturer: 'helixworks', name: 'Rifled Ricochet Rail', visualStyle: 'rail', statSummary: '+4% Crit, +10% Crit Mult', mods: { critChance: 4, critMultPct: 10, damagePct: 6 } },
    { manufacturer: 'helixworks', name: 'Phase-Gap Accelerator', visualStyle: 'phase_rail', statSummary: '+6% Crit, +12% DMG', mods: { critChance: 6, damagePct: 12, recoilPct: -6 } },
  ],
  receiver: [
    { manufacturer: 'redline', name: 'Overpressure Cycling Block', visualStyle: 'sleek', statSummary: '+12% ROF, +10% Mag', mods: { fireRatePct: 12, magSizePct: 10 } },
    { manufacturer: 'redline', name: 'Hair-Trigger Cam Box', visualStyle: 'cam', statSummary: '+15% ROF, +3% Crit', mods: { fireRatePct: 15, critChance: 3 } },
    { manufacturer: 'ironwood', name: 'Riveted Foundry Breech', visualStyle: 'boxy', statSummary: '+14% DMG, +12% Crit Mult', mods: { damagePct: 14, critMultPct: 12 } },
    { manufacturer: 'ironwood', name: 'Cast-Iron Piston Frame', visualStyle: 'piston', statSummary: '+16% DMG, -8% Recoil', mods: { damagePct: 16, recoilPct: -8 } },
    { manufacturer: 'blastforge', name: 'Slag-Chamber Housing', visualStyle: 'bulky', statSummary: '+16% DMG, -8% Reload', mods: { damagePct: 16, reloadPct: -8 } },
    { manufacturer: 'blastforge', name: 'Kiln-Core Pressure Hull', visualStyle: 'kiln', statSummary: '+14% DMG, +10% Status', mods: { damagePct: 14, statusChance: 10 } },
    { manufacturer: 'prismatek', name: 'Arc-Coupled Chassis', visualStyle: 'angular', statSummary: '+12% Status, +6% DMG', mods: { statusChance: 12, damagePct: 6 } },
    { manufacturer: 'prismatek', name: 'Resonant Flux Core', visualStyle: 'flux', statSummary: '+14% Status, +12% Mag', mods: { statusChance: 14, magSizePct: 12 } },
    { manufacturer: 'throwtech', name: 'Modular Toss-Frame', visualStyle: 'compact', statSummary: '+16% Reload, +8% ROF', mods: { reloadPct: 16, fireRatePct: 8 } },
    { manufacturer: 'throwtech', name: 'Quick-Latch Alloy Body', visualStyle: 'latch', statSummary: '+18% Reload, +6% DMG', mods: { reloadPct: 18, damagePct: 6 } },
    { manufacturer: 'helixworks', name: 'Harmonic Phase Receiver', visualStyle: 'slotted', statSummary: '+5% Crit, +8% Status', mods: { critChance: 5, statusChance: 8 } },
    { manufacturer: 'helixworks', name: 'Null-Field Singularity Box', visualStyle: 'void_box', statSummary: '+6% Crit, +14% Crit Mult', mods: { critChance: 6, critMultPct: 14 } },
  ],
  grip: [
    { manufacturer: 'redline', name: 'Counterweight Pistol Grip', visualStyle: 'angled', statSummary: '-14% Recoil, +6% ROF', mods: { recoilPct: -14, fireRatePct: 6 } },
    { manufacturer: 'redline', name: 'Speed-Tape Sport Stock', visualStyle: 'sport', statSummary: '+10% ROF, +10% Reload', mods: { fireRatePct: 10, reloadPct: 10 } },
    { manufacturer: 'ironwood', name: 'Bolted Hardwood Stock', visualStyle: 'fullstock', statSummary: '-12% Recoil, +8% DMG', mods: { recoilPct: -12, damagePct: 8 } },
    { manufacturer: 'ironwood', name: 'Padded Foundry Buttstock', visualStyle: 'padded', statSummary: '-18% Recoil, +8% Crit Mult', mods: { recoilPct: -18, critMultPct: 8 } },
    { manufacturer: 'blastforge', name: 'Shock-Absorb Brace', visualStyle: 'heavybrace', statSummary: '-10% Recoil, +10% Mag', mods: { recoilPct: -10, magSizePct: 10 } },
    { manufacturer: 'blastforge', name: 'Hydraulic Recoil Strut', visualStyle: 'hydraulic', statSummary: '-16% Recoil, +10% DMG', mods: { recoilPct: -16, damagePct: 10 } },
    { manufacturer: 'prismatek', name: 'Capacitor Palm-Link', visualStyle: 'ergo', statSummary: '+8% Status, +10% Reload', mods: { statusChance: 8, reloadPct: 10 } },
    { manufacturer: 'prismatek', name: 'Arc-Grounded Foregrip', visualStyle: 'grounded', statSummary: '+12% Status, -10% Recoil', mods: { statusChance: 12, recoilPct: -10 } },
    { manufacturer: 'throwtech', name: 'Skeletal Quick-Grip', visualStyle: 'wire', statSummary: '+15% Reload, -6% Recoil', mods: { reloadPct: 15, recoilPct: -6 } },
    { manufacturer: 'throwtech', name: 'Spring-Release Pommel', visualStyle: 'spring', statSummary: '+20% Reload, +5% ROF', mods: { reloadPct: 20, fireRatePct: 5 } },
    { manufacturer: 'helixworks', name: 'Gyro-Stabilized Grip', visualStyle: 'gyro', statSummary: '+4% Crit, -12% Recoil', mods: { critChance: 4, recoilPct: -12 } },
    { manufacturer: 'helixworks', name: 'Phase-Counterbalance Stock', visualStyle: 'phase_stock', statSummary: '+5% Crit, +10% Crit Mult', mods: { critChance: 5, critMultPct: 10 } },
  ],
  sight: [
    { manufacturer: 'redline', name: 'Redline Reflex Holo', visualStyle: 'holo', statSummary: '+5% Crit, +6% ROF', mods: { critChance: 5, fireRatePct: 6 } },
    { manufacturer: 'redline', name: 'Snap-Dot CQB Reticle', visualStyle: 'dot', statSummary: '+4% Crit, +10% ROF', mods: { critChance: 4, fireRatePct: 10 } },
    { manufacturer: 'ironwood', name: 'Iron Peep Ring', visualStyle: 'iron', statSummary: '+14% Crit Mult, +5% DMG', mods: { critMultPct: 14, damagePct: 5 } },
    { manufacturer: 'ironwood', name: 'Brass Vernier Tang', visualStyle: 'vernier', statSummary: '+18% Crit Mult, -8% Recoil', mods: { critMultPct: 18, recoilPct: -8 } },
    { manufacturer: 'blastforge', name: 'Rangefinder Arc-Sight', visualStyle: 'range', statSummary: '+8% DMG, +6% Status', mods: { damagePct: 8, statusChance: 6 } },
    { manufacturer: 'blastforge', name: 'Ballistic Mortar Hood', visualStyle: 'hood', statSummary: '+12% DMG, +4% Status', mods: { damagePct: 12, statusChance: 4 } },
    { manufacturer: 'prismatek', name: 'Prism Thermal Optic', visualStyle: 'prism', statSummary: '+10% Status, +3% Crit', mods: { statusChance: 10, critChance: 3 } },
    { manufacturer: 'prismatek', name: 'Spectrum Lens Array', visualStyle: 'spectrum', statSummary: '+14% Status, +6% DMG', mods: { statusChance: 14, damagePct: 6 } },
    { manufacturer: 'throwtech', name: 'Target-Tag Laser', visualStyle: 'laser', statSummary: '+10% Reload, +4% Crit', mods: { reloadPct: 10, critChance: 4 } },
    { manufacturer: 'throwtech', name: 'Scrap-Beacon Finder', visualStyle: 'beacon', statSummary: '+12% Reload, +8% Status', mods: { reloadPct: 12, statusChance: 8 } },
    { manufacturer: 'helixworks', name: 'Void-Zero Long Scope', visualStyle: 'scope', statSummary: '+6% Crit, +14% Crit Mult', mods: { critChance: 6, critMultPct: 14 } },
    { manufacturer: 'helixworks', name: 'Singularity Threat-Glass', visualStyle: 'threat', statSummary: '+7% Crit, +8% DMG', mods: { critChance: 7, damagePct: 8 } },
  ],
  magazine: [
    { manufacturer: 'redline', name: 'High-Cap Drum Feed', visualStyle: 'drum', statSummary: '+30% Mag, +6% ROF', mods: { magSizePct: 30, fireRatePct: 6 } },
    { manufacturer: 'redline', name: 'Dual-Stack Belt Box', visualStyle: 'belt', statSummary: '+35% Mag, +8% ROF', mods: { magSizePct: 35, fireRatePct: 8, reloadPct: -6 } },
    { manufacturer: 'ironwood', name: 'Tungsten Slug Tube', visualStyle: 'tube', statSummary: '+10% DMG, +1 Pellet', mods: { damagePct: 10, pelletBonus: 1 } },
    { manufacturer: 'ironwood', name: 'Rivet-Core Drum', visualStyle: 'rivet_drum', statSummary: '+12% DMG, +18% Mag', mods: { damagePct: 12, magSizePct: 18 } },
    { manufacturer: 'blastforge', name: 'Pressurized Shell Pack', visualStyle: 'canister', statSummary: '+12% DMG, +15% Mag', mods: { damagePct: 12, magSizePct: 15 } },
    { manufacturer: 'blastforge', name: 'Thermite Charge Canister', visualStyle: 'thermite', statSummary: '+14% DMG, +8% Status', mods: { damagePct: 14, statusChance: 8 } },
    { manufacturer: 'prismatek', name: 'Cryo-Flux Battery', visualStyle: 'cell', statSummary: '+12% Status, +18% Mag', mods: { statusChance: 12, magSizePct: 18 } },
    { manufacturer: 'prismatek', name: 'Overclocked Capacitor Cell', visualStyle: 'cap_cell', statSummary: '+15% Status, +10% ROF', mods: { statusChance: 15, fireRatePct: 10 } },
    { manufacturer: 'throwtech', name: 'Volatile Eject-Mag', visualStyle: 'eject', statSummary: '+20% Reload, +8% DMG', mods: { reloadPct: 20, damagePct: 8 } },
    { manufacturer: 'throwtech', name: 'Quick-Drop Cassettes', visualStyle: 'cassette', statSummary: '+24% Reload, +10% Mag', mods: { reloadPct: 24, magSizePct: 10 } },
    { manufacturer: 'helixworks', name: 'Phase-Linked Clip', visualStyle: 'phase', statSummary: '+15% Mag, +4% Crit', mods: { magSizePct: 15, critChance: 4 } },
    { manufacturer: 'helixworks', name: 'Void-Siphon Core', visualStyle: 'void_mag', statSummary: '+6% Crit, +10% Crit Mult', mods: { critChance: 6, critMultPct: 10 } },
  ],
  muzzle: [
    { manufacturer: 'redline', name: 'Ported Muzzle Brake', visualStyle: 'brake', statSummary: '-16% Recoil, +8% ROF', mods: { recoilPct: -16, fireRatePct: 8 } },
    { manufacturer: 'redline', name: 'Flash-Vent Compensator', visualStyle: 'vent', statSummary: '+12% ROF, +3% Crit', mods: { fireRatePct: 12, critChance: 3 } },
    { manufacturer: 'ironwood', name: 'Pneumatic Impact Spike', visualStyle: 'bayonet', statSummary: '+12% DMG, +10% Crit Mult', mods: { damagePct: 12, critMultPct: 10 } },
    { manufacturer: 'ironwood', name: 'Heavy Baffled Suppressor', visualStyle: 'suppressor', statSummary: '+10% DMG, -18% Recoil', mods: { damagePct: 10, recoilPct: -18 } },
    { manufacturer: 'blastforge', name: 'Flak Blast Diverter', visualStyle: 'diverter', statSummary: '+14% DMG, +1 Pellet', mods: { damagePct: 14, pelletBonus: 1, recoilPct: 6 } },
    { manufacturer: 'blastforge', name: 'Cinder Cone Booster', visualStyle: 'cone', statSummary: '+12% DMG, +10% Status', mods: { damagePct: 12, statusChance: 10 } },
    { manufacturer: 'prismatek', name: 'Twin-Prong Arc Capacitor', visualStyle: 'capacitor', statSummary: '+14% Status, +6% DMG', mods: { statusChance: 14, damagePct: 6 } },
    { manufacturer: 'prismatek', name: 'Refraction Beam Splitter', visualStyle: 'splitter', statSummary: '+1 Pellet, +10% Status', mods: { pelletBonus: 1, statusChance: 10 } },
    { manufacturer: 'throwtech', name: 'Quick-Vent Choke Ring', visualStyle: 'choke', statSummary: '+14% Reload, -10% Recoil', mods: { reloadPct: 14, recoilPct: -10 } },
    { manufacturer: 'throwtech', name: 'Magnetic Scrap-Funnel', visualStyle: 'funnel', statSummary: '+12% Reload, +8% DMG', mods: { reloadPct: 12, damagePct: 8 } },
    { manufacturer: 'helixworks', name: 'Harmonic Rail Prongs', visualStyle: 'accelerator', statSummary: '+5% Crit, +12% Crit Mult', mods: { critChance: 5, critMultPct: 12 } },
    { manufacturer: 'helixworks', name: 'Void-Focus Singularity Tip', visualStyle: 'coil', statSummary: '+6% Crit, +12% Status', mods: { critChance: 6, statusChance: 12 } },
  ],
};

// ============================================================================
// 2. 45 ENDGAME WEAPON QUIRKS / ANOINTMENTS (INDEPENDENT OF LEGENDARY EFFECTS)
// ============================================================================

export const WEAPON_QUIRKS: WeaponQuirkRoll[] = [
  // Action Skill Triggers (1-9)
  { id: 'qrk_as_rof', name: 'Overclocked Trigger', shortLabel: 'AS: +40% ROF', desc: 'On Action Skill: +40% Fire Rate while active.', trigger: 'action_skill', fireRatePct: 40, dpsPct: 18, condition: 'action_skill' },
  { id: 'qrk_as_dmg', name: 'Catalyst Bore', shortLabel: 'AS: +35% DMG', desc: 'On Action Skill: +35% Weapon Damage while active.', trigger: 'action_skill', dpsPct: 35, condition: 'action_skill' },
  { id: 'qrk_as_crit', name: 'Deadeye Conduit', shortLabel: 'AS: +20% Crit', desc: 'On Action Skill: +20% Crit Chance & +25% Crit Mult.', trigger: 'action_skill', critChance: 20, critMultPct: 25, condition: 'action_skill' },
  { id: 'qrk_as_shock', name: 'Surge Discharge', shortLabel: 'AS: +28% Shock', desc: 'On Action Skill: Shots deal +28% bonus Shock arc damage.', trigger: 'action_skill', dpsPct: 28, procElement: 'shock', condition: 'action_skill' },
  { id: 'qrk_as_fire', name: 'Kiln Ignition', shortLabel: 'AS: +28% Fire', desc: 'On Action Skill: Shots ignite targets for +28% Fire burn.', trigger: 'action_skill', dpsPct: 28, procElement: 'fire', condition: 'action_skill' },
  { id: 'qrk_as_void', name: 'Rift Tapped', shortLabel: 'AS: +30% Void', desc: 'On Action Skill: Infuses volley with +30% Void damage.', trigger: 'action_skill', dpsPct: 30, procElement: 'void', condition: 'action_skill' },
  { id: 'qrk_as_mit', name: 'Aegis Sync', shortLabel: 'AS: +12% Mit', desc: 'On Action Skill: +12% Damage Mitigation & +15% DPS.', trigger: 'action_skill', mitigationPct: 12, dpsPct: 15, condition: 'action_skill' },
  { id: 'qrk_as_boss', name: 'Execution Relay', shortLabel: 'AS: +35% Boss', desc: 'On Action Skill: +35% Boss & Named target damage.', trigger: 'action_skill', bossPct: 35, condition: 'action_skill' },
  { id: 'qrk_as_charge', name: 'Feedback Loop', shortLabel: '+18% AS Charge', desc: 'Hits generate +18% faster Action Skill charge & +8% DPS.', trigger: 'action_skill', dpsPct: 8 },

  // Periodic / Shot-Counter Procs (10-18)
  { id: 'qrk_per_shock', name: '4th-Shot Arc', shortLabel: '4th: Arc Shock', desc: 'Every 4th shot arcs Shock for +45% bonus damage.', trigger: 'periodic', procBurstPct: 45, procEveryNTicks: 4, procElement: 'shock', dpsPct: 11 },
  { id: 'qrk_per_fire', name: '3rd-Shot Cinder', shortLabel: '3rd: Fire Blast', desc: 'Every 3rd shot triggers a +38% Fire thermite blast.', trigger: 'periodic', procBurstPct: 38, procEveryNTicks: 3, procElement: 'fire', dpsPct: 12 },
  { id: 'qrk_per_corr', name: '3rd-Shot Acid', shortLabel: '3rd: Acid Melt', desc: 'Every 3rd shot sprays Corrosive acid (+36% armor melt).', trigger: 'periodic', procBurstPct: 36, procEveryNTicks: 3, procElement: 'corrosive', dpsPct: 12 },
  { id: 'qrk_per_cryo', name: '4th-Shot Nova', shortLabel: '4th: Cryo Spike', desc: 'Every 4th shot fires a +48% Cryo shatter spike.', trigger: 'periodic', procBurstPct: 48, procEveryNTicks: 4, procElement: 'cryo', dpsPct: 12 },
  { id: 'qrk_per_void', name: '5th-Shot Singularity', shortLabel: '5th: Void Burst', desc: 'Every 5th shot collapses a +65% Void singularity.', trigger: 'periodic', procBurstPct: 65, procEveryNTicks: 5, procElement: 'void', dpsPct: 13 },
  { id: 'qrk_per_slug', name: 'Double-Tap Piston', shortLabel: '2nd: +22% Slug', desc: 'Every 2nd shot chambers a +22% pressurized tungsten slug.', trigger: 'periodic', procBurstPct: 22, procEveryNTicks: 2, procElement: 'kinetic', dpsPct: 11 },
  { id: 'qrk_per_shrap', name: 'Shrapnel Cadence', shortLabel: '3rd: +32% Splash', desc: 'Every 3rd shot fragments for +32% explosive splash.', trigger: 'periodic', procBurstPct: 32, procEveryNTicks: 3, dpsPct: 11 },
  { id: 'qrk_per_shield', name: 'Pulse Siphon', shortLabel: '3rd: +4% Shield', desc: 'Every 3rd shot siphons +4% Max Shield & +10% DPS.', trigger: 'periodic', dpsPct: 10, shieldPct: 6 },
  { id: 'qrk_per_crit', name: 'Clockwork Sight', shortLabel: '4th: Auto-Crit', desc: 'Every 4th shot locks weakpoints (+10% Crit & +18% Crit Mult).', trigger: 'periodic', critChance: 10, critMultPct: 18 },

  // Shield & HP Threshold Triggers (19-26)
  { id: 'qrk_lowsh_crit', name: 'Adrenaline Optics', shortLabel: '<50% SH: +25% CritD', desc: 'Below 50% Shield: +25% Crit Damage & +8% Crit Chance.', trigger: 'low_shield', critChance: 8, critMultPct: 25, condition: 'below_50_shield' },
  { id: 'qrk_lowsh_dmg', name: 'Desperation Valve', shortLabel: '<50% SH: +24% DMG', desc: 'Below 50% Shield: +24% Weapon Damage.', trigger: 'low_shield', dpsPct: 24, condition: 'below_50_shield' },
  { id: 'qrk_lowsh_mit', name: 'Emergency Bulkhead', shortLabel: '<50% SH: +10% Mit', desc: 'Below 50% Shield: +10% Damage Mitigation & +12% DPS.', trigger: 'low_shield', mitigationPct: 10, dpsPct: 12, condition: 'below_50_shield' },
  { id: 'qrk_fullsh_dmg', name: 'Capacitor Amp', shortLabel: 'Full SH: +22% DMG', desc: 'At 100% Shield: +22% Weapon Damage.', trigger: 'full_shield', dpsPct: 22, condition: 'full_shield' },
  { id: 'qrk_fullsh_crit', name: 'Pristine Lenses', shortLabel: 'Full SH: +12% Crit', desc: 'At 100% Shield: +12% Crit Chance & +20% Crit Mult.', trigger: 'full_shield', critChance: 12, critMultPct: 20, condition: 'full_shield' },
  { id: 'qrk_fullsh_rof', name: 'Harmonic Feed', shortLabel: 'Full SH: +20% ROF', desc: 'At 100% Shield: +20% Fire Rate.', trigger: 'full_shield', fireRatePct: 20, dpsPct: 14, condition: 'full_shield' },
  { id: 'qrk_lowhp_fury', name: 'Last-Stand Rivet', shortLabel: '<50% HP: +32% DMG', desc: 'Below 50% HP: +32% Weapon Damage & +8% Mitigation.', trigger: 'low_shield', dpsPct: 32, mitigationPct: 8, condition: 'below_50_hp' },
  { id: 'qrk_hull_link', name: 'Reinforced Frame', shortLabel: '+12% Max HP & +8% DMG', desc: 'Bolstered chassis grants +12% Max Hull HP & +8% DPS.', trigger: 'passive', hpPct: 12, dpsPct: 8 },

  // Kill & Reload Triggers (27-33)
  { id: 'qrk_kill_rel', name: 'Hot-Swap Latch', shortLabel: 'Kill: +15% Reload', desc: 'On Kill: +15% Reload Speed & +12% DPS for 6s.', trigger: 'on_kill', dpsPct: 12 },
  { id: 'qrk_kill_rof', name: 'Momentum Spool', shortLabel: 'Kill: +18% ROF', desc: 'On Kill: +18% Fire Rate for 6s (stacks refresh).', trigger: 'on_kill', fireRatePct: 18, dpsPct: 13 },
  { id: 'qrk_kill_crit', name: 'Trophy Sights', shortLabel: 'Kill: +10% Crit', desc: 'On Kill: +10% Crit Chance & +15% Crit Mult for 6s.', trigger: 'on_kill', critChance: 10, critMultPct: 15 },
  { id: 'qrk_kill_luck', name: 'Magnetized Bore', shortLabel: 'Kill: +16% Luck', desc: 'On Kill: +16% Loot Luck & +8% Scrap yield.', trigger: 'on_kill', lootLuck: 16, dpsPct: 6 },
  { id: 'qrk_kill_heal', name: 'Siphon Chamber', shortLabel: 'Kill: +6% HP/SH', desc: 'On Kill: Restores 6% HP & Shield (+8% DPS).', trigger: 'on_kill', dpsPct: 8, shieldPct: 5 },
  { id: 'qrk_rel_nova', name: 'Ejector Spark', shortLabel: 'Reload: +28% Burst', desc: 'Reloading vents an elemental burst (+14% avg DPS).', trigger: 'reload', dpsPct: 14, statusChance: 10 },
  { id: 'qrk_rel_amp', name: 'Fresh-Mag Overdrive', shortLabel: 'Reload: +16% DMG', desc: 'First half of each magazine deals +16% bonus damage.', trigger: 'reload', dpsPct: 13 },

  // Crit & Elemental Triggers (34-40)
  { id: 'qrk_crit_shred', name: 'Armor-Piercing Slugs', shortLabel: 'Crit: +22% CritD', desc: 'Crits ignore 20% armor plating (+22% Crit Mult).', trigger: 'crit', critMultPct: 22, dpsPct: 8 },
  { id: 'qrk_crit_arc', name: 'Static Crit-Arc', shortLabel: 'Crit: Arc +25%', desc: 'Critical hits arc +25% bonus Shock damage.', trigger: 'crit', critChance: 5, dpsPct: 12, procElement: 'shock' },
  { id: 'qrk_crit_burn', name: 'Thermite Weakpoint', shortLabel: 'Crit: +24% Burn', desc: 'Critical hits ignite armor for +24% Fire damage.', trigger: 'crit', critChance: 5, dpsPct: 12, procElement: 'fire' },
  { id: 'qrk_crit_refund', name: 'Zero-Waste Rifling', shortLabel: 'Crit: +8% Crit/ROF', desc: 'Crits refund ammo into the mag (+8% Crit & +10% ROF).', trigger: 'crit', critChance: 8, fireRatePct: 10, dpsPct: 10 },
  { id: 'qrk_el_amp', name: 'Prismatic Catalyst', shortLabel: '+18% Elem & Status', desc: '+18% Status Chance and +14% Elemental Damage.', trigger: 'elemental', statusChance: 18, dpsPct: 14 },
  { id: 'qrk_el_weak', name: 'Weakness Exploiter', shortLabel: '+15% vs Weak', desc: 'Matching enemy weakness deals an extra +15% damage.', trigger: 'elemental', dpsPct: 12, statusChance: 10 },
  { id: 'qrk_el_melt', name: 'Corrosive Etcher', shortLabel: '+15% Status/Pen', desc: 'Elemental procs strip target defense (+15% Status, +11% DPS).', trigger: 'elemental', statusChance: 15, dpsPct: 11 },

  // Boss, Endless & Passive Endgame Quirks (41-45)
  { id: 'qrk_boss_slayer', name: 'Foundry Titan-Bane', shortLabel: 'Boss: +26% DMG', desc: 'Against Foundry Bosses: +26% Weapon Damage.', trigger: 'boss', bossPct: 26, condition: 'boss_mode' },
  { id: 'qrk_boss_guard', name: 'Boss Bulwark', shortLabel: 'Boss: +10% Mit', desc: 'Against Foundry Bosses: +10% Mitigation & +14% Boss DMG.', trigger: 'boss', mitigationPct: 10, bossPct: 14, condition: 'boss_mode' },
  { id: 'qrk_endless_ramp', name: 'Chaos Escalator', shortLabel: 'Endless: +24% DMG', desc: 'In Endless Chaos: +24% DPS & +8% Shield Cap.', trigger: 'boss', dpsPct: 24, shieldPct: 8, condition: 'endless_mode' },
  { id: 'qrk_pass_omega', name: 'Calibrated Blueprint', shortLabel: '+12% All Weapon', desc: 'Precision tolerances grant +12% DPS & +6% Crit Chance.', trigger: 'passive', dpsPct: 12, critChance: 6 },
  { id: 'qrk_pass_greed', name: 'Vault-Seeker Optics', shortLabel: '+20% Luck & +10% DPS', desc: 'Optic scanner grants +20% Loot Luck & +10% Weapon DPS.', trigger: 'passive', lootLuck: 20, dpsPct: 10 },
];

export function rollWeaponQuirk(rng: () => number, rarity: Rarity, force = false): WeaponQuirkRoll | undefined {
  const chance =
    force ? 1.0 :
    rarity === 'legendary' ? 1.0 :
    rarity === 'epic' ? 0.78 :
    rarity === 'rare' ? 0.48 :
    0;
  if (chance <= 0 || rng() >= chance) return undefined;
  const picked = WEAPON_QUIRKS[Math.floor(rng() * WEAPON_QUIRKS.length) % WEAPON_QUIRKS.length];
  return { ...picked };
}

// ============================================================================
// 3. 28-STAT TIERED AFFIX POOL (T1-T5) & DYNAMIC PREFIX / SUFFIX NAMING
// ============================================================================

export interface TieredAffixDef {
  id: string;
  statKey: string;
  template: string; // e.g. '+{v}% Crit Damage'
  tiers: [number, number, number, number, number]; // [T1, T2, T3, T4, T5] max values
  suffixPool: string[];
  slots?: GearSlot[]; // undefined = any slot
}

export const TIERED_AFFIX_POOL: TieredAffixDef[] = [
  { id: 'afx_crit_dmg', statKey: 'critDamage', template: '+{v}% Crit Damage', tiers: [8, 12, 17, 23, 30], suffixPool: ['of Ruin', 'of Precision'] },
  { id: 'afx_crit_ch', statKey: 'critChance', template: '+{v}% Crit Chance', tiers: [3, 5, 7, 10, 14], suffixPool: ['of Deadeye', 'of the Hawk'] },
  { id: 'afx_fire_rate', statKey: 'fireRate', template: '+{v}% Fire Rate', tiers: [5, 8, 12, 16, 22], suffixPool: ['of Overdrive', 'of Haste'] },
  { id: 'afx_wep_dmg', statKey: 'weaponDamage', template: '+{v}% Weapon Damage', tiers: [5, 9, 13, 18, 24], suffixPool: ['of Brutality', 'of Impact'] },
  { id: 'afx_reload', statKey: 'reloadSpeed', template: '+{v}% Reload Speed', tiers: [7, 11, 16, 22, 28], suffixPool: ['of Quickdraw', 'of Readiness'] },
  { id: 'afx_mag', statKey: 'magSize', template: '+{v}% Mag Capacity', tiers: [8, 14, 20, 28, 36], suffixPool: ['of Reserves', 'of Endurance'] },
  { id: 'afx_recoil', statKey: 'recoilReduction', template: '-{v}% Recoil', tiers: [6, 10, 15, 20, 26], suffixPool: ['of Stability', 'of Balance'] },
  { id: 'afx_armor_pen', statKey: 'armorPen', template: '+{v}% Armor Penetration', tiers: [5, 8, 12, 16, 22], suffixPool: ['of Sundering', 'of Piercing'] },
  { id: 'afx_boss_dmg', statKey: 'bossDamage', template: '+{v}% Boss Damage', tiers: [6, 10, 15, 20, 26], suffixPool: ['of Titan-Slaying', 'of the Hunt'] },
  { id: 'afx_wave_dmg', statKey: 'waveDamage', template: '+{v}% Endless Wave DMG', tiers: [6, 10, 14, 19, 25], suffixPool: ['of Chaos', 'of Attrition'] },
  { id: 'afx_splash', statKey: 'splashDamage', template: '+{v}% Splash Damage', tiers: [6, 10, 14, 19, 25], suffixPool: ['of Shrapnel', 'of Detonation'] },
  { id: 'afx_status', statKey: 'statusChance', template: '+{v}% Elemental Proc', tiers: [6, 10, 14, 19, 25], suffixPool: ['of Catalysts', 'of Surge'] },
  { id: 'afx_elem_dmg', statKey: 'elementalDamage', template: '+{v}% Elemental DMG', tiers: [5, 9, 13, 18, 24], suffixPool: ['of the Prism', 'of Resonance'] },
  { id: 'afx_fire_dmg', statKey: 'fireDamage', template: '+{v}% Fire Damage', tiers: [7, 11, 16, 21, 28], suffixPool: ['of Cinders', 'of the Kiln'] },
  { id: 'afx_shock_dmg', statKey: 'shockDamage', template: '+{v}% Shock Damage', tiers: [7, 11, 16, 21, 28], suffixPool: ['of the Voltaic', 'of Arc-Burn'] },
  { id: 'afx_corr_dmg', statKey: 'corrosiveDamage', template: '+{v}% Corrosive DMG', tiers: [7, 11, 16, 21, 28], suffixPool: ['of Corrosion', 'of Slag-Melt'] },
  { id: 'afx_cryo_dmg', statKey: 'cryoDamage', template: '+{v}% Cryo Damage', tiers: [7, 11, 16, 21, 28], suffixPool: ['of Permafrost', 'of Stasis'] },
  { id: 'afx_void_dmg', statKey: 'voidDamage', template: '+{v}% Void Damage', tiers: [7, 11, 16, 21, 28], suffixPool: ['of the Void', 'of Null-Zero'] },
  { id: 'afx_skill_chg', statKey: 'skillCharge', template: '+{v}% Skill Charge', tiers: [7, 11, 16, 22, 28], suffixPool: ['of Echoes', 'of Conduit'] },
  { id: 'afx_skill_pwr', statKey: 'skillPower', template: '+{v}% Skill Power', tiers: [6, 10, 15, 20, 26], suffixPool: ['of Mastery', 'of Overclock'] },
  { id: 'afx_sh_cap', statKey: 'shieldCap', template: '+{v}% Shield Capacity', tiers: [5, 9, 13, 18, 24], suffixPool: ['of the Aegis', 'of Barriers'] },
  { id: 'afx_sh_rech', statKey: 'shieldRecharge', template: '+{v}% Shield Recharge', tiers: [7, 12, 17, 23, 30], suffixPool: ['of Capacitors', 'of Recovery'] },
  { id: 'afx_mit', statKey: 'mitigation', template: '+{v}% Mitigation', tiers: [2, 4, 6, 8, 11], suffixPool: ['of the Bulwark', 'of Plating'] },
  { id: 'afx_max_hp', statKey: 'maxHp', template: '+{v}% Max Hull HP', tiers: [4, 7, 11, 15, 20], suffixPool: ['of Iron', 'of the Foundry'] },
  { id: 'afx_leech', statKey: 'critLeech', template: '+{v}% Crit Life Leech', tiers: [2, 3, 5, 7, 9], suffixPool: ['of Siphoning', 'of Hunger'] },
  { id: 'afx_luck', statKey: 'lootLuck', template: '+{v}% Loot Luck', tiers: [5, 9, 13, 18, 24], suffixPool: ['of Fortune', 'of the Vault'] },
  { id: 'afx_scrap', statKey: 'scrapYield', template: '+{v}% Scrap Yield', tiers: [6, 10, 15, 21, 28], suffixPool: ['of Salvage', 'of Stripping'] },
  { id: 'afx_credits', statKey: 'creditYield', template: '+{v}% Credit Yield', tiers: [6, 10, 15, 21, 28], suffixPool: ['of Greed', 'of Bounties'] },
  { id: 'afx_overkill', statKey: 'overkillSpillover', template: '+{v}% Overkill Spillover', tiers: [15, 25, 38, 52, 70], suffixPool: ['of Cleaving', 'of Momentum'], slots: ['relic', 'primary', 'heavy'] },
  { id: 'afx_execute', statKey: 'executeThreshold', template: '+{v}% Execute HP', tiers: [3, 5, 8, 11, 15], suffixPool: ['of Execution', 'of the Guillotine'], slots: ['relic', 'primary', 'secondary'] },
  { id: 'afx_ambush', statKey: 'ambushChance', template: '+{v}% Ambush Chance', tiers: [4, 7, 11, 16, 22], suffixPool: ['of Pursuit', 'of Haste'], slots: ['relic', 'classMod'] },
];

export function rollTieredAffixes(
  rng: () => number,
  rarity: Rarity,
  count: number,
  rollQuality: number,
  slot?: GearSlot,
): AffixRoll[] {
  const rIdx = ['common', 'uncommon', 'rare', 'epic', 'legendary'].indexOf(rarity);
  const picked: AffixRoll[] = [];
  const usedIds = new Set<string>();
  const eligiblePool = slot
    ? TIERED_AFFIX_POOL.filter((d) => !d.slots || d.slots.includes(slot))
    : TIERED_AFFIX_POOL;
  const speedPool = eligiblePool.filter(
    (d) => d.statKey === 'overkillSpillover' || d.statKey === 'executeThreshold' || d.statKey === 'ambushChance',
  );
  let guard = 0;

  while (picked.length < count && guard < 48) {
    guard += 1;
    // Relics strongly favor rolling at least one Encounter Speed affix on slot 0
    const useSpeedPool = slot === 'relic' && picked.length === 0 && speedPool.length > 0 && rng() < 0.72;
    const sourcePool = useSpeedPool ? speedPool : eligiblePool;
    const def = sourcePool[Math.floor(rng() * sourcePool.length) % sourcePool.length];
    if (usedIds.has(def.id)) continue;
    usedIds.add(def.id);

    // Tier scales with rarity + rollQuality + variance
    const minTier = Math.max(1, Math.min(4, rIdx === 4 ? 3 : rIdx === 3 ? 2 : 1));
    const maxTier = Math.min(5, Math.max(2, rIdx + 2));
    const qualityBias = rollQuality >= 88 ? 0.32 : rollQuality >= 70 ? 0.14 : 0;
    const rawT = minTier + Math.floor(Math.min(0.999, rng() + qualityBias) * (maxTier - minTier + 1));
    const tier = Math.max(1, Math.min(5, rawT)) as AffixTier;

    const maxVal = def.tiers[tier - 1];
    const prevMax = tier > 1 ? def.tiers[tier - 2] : Math.max(1, Math.floor(maxVal * 0.6));
    const frac = 0.25 + rng() * 0.75;
    const value = Math.max(1, Math.round(prevMax + (maxVal - prevMax) * frac));
    const topPossible = def.tiers[4];
    const rollPct = Math.max(28, Math.min(100, Math.round((value / topPossible) * 100)));

    picked.push({
      id: def.id,
      statKey: def.statKey,
      value,
      tier,
      rollPct,
      label: def.template.replace('{v}', String(value)),
    });
  }
  return picked;
}

export function hydrateLegacyAffixRolls(affixes: string[], rollQuality: number, seed: number): AffixRoll[] {
  return affixes.map((txt, idx) => {
    const m = txt.match(/([+-]?)(\d+)/);
    const val = m ? parseInt(m[2], 10) : 10;
    const lower = txt.toLowerCase();
    const def =
      TIERED_AFFIX_POOL.find((d) => lower.includes(d.template.replace('{v}% ', '').replace('+', '').replace('-', '').toLowerCase().slice(0, 8))) ??
      TIERED_AFFIX_POOL[(seed + idx) % TIERED_AFFIX_POOL.length];
    const h = Math.imul(seed ^ ((idx + 1) * 0x45d9f3b), 0x27d4eb2d) >>> 0;
    const rollPct = Math.max(38, Math.min(100, Math.round(rollQuality + ((h % 19) - 9))));
    const tier: AffixTier = rollPct >= 92 ? 5 : rollPct >= 78 ? 4 : rollPct >= 64 ? 3 : rollPct >= 50 ? 2 : 1;
    return {
      id: def.id,
      statKey: def.statKey,
      value: val,
      tier,
      rollPct,
      label: txt,
    };
  });
}

// ============================================================================
// 4. 30 DUAL-ELEMENTAL MATRIX & 4 GLITCH-FORGED BEHAVIORS
// ============================================================================

export interface DualElementComboDef {
  key: string;
  name: string;
  bonusDesc: string;
  dpsPct: number;
  statusBonus: number;
}

const DUAL_MATRIX_ENTRIES: Array<[ElementType, ElementType, string, string, number, number]> = [
  // Primary: kinetic (5)
  ['kinetic', 'fire', 'Incendiary Slug', '+10% Impact Burn', 10, 8],
  ['kinetic', 'shock', 'Rail-Arc Round', '+10% Shield Shred', 10, 8],
  ['kinetic', 'corrosive', 'Acid-Etch Slug', '+11% Armor Bore', 11, 8],
  ['kinetic', 'cryo', 'Frost-Core Rivet', '+10% Shatter Impact', 10, 8],
  ['kinetic', 'void', 'Null-Tipped Slug', '+12% Void Pierce', 12, 10],
  // Primary: fire (5)
  ['fire', 'kinetic', 'Slag-Hammer', '+10% Heavy Burn', 10, 8],
  ['fire', 'shock', 'Plasma Storm', '+13% Arc Ignition', 13, 12],
  ['fire', 'corrosive', 'Slag Meltdown', '+12% Armor Liquefy', 12, 10],
  ['fire', 'cryo', 'Thermal Shock', '+14% Shatter Burst', 14, 12],
  ['fire', 'void', 'Cinder Rift', '+13% Boss Burn', 13, 12],
  // Primary: shock (5)
  ['shock', 'kinetic', 'Gauss Jolt', '+10% Kinetic Arc', 10, 8],
  ['shock', 'fire', 'Ion Torch', '+13% Overheat Surge', 13, 12],
  ['shock', 'corrosive', 'Electro-Acid', '+12% Circuit Melt', 12, 10],
  ['shock', 'cryo', 'Superconductor', '+13% Cryo-Arc ROF', 13, 12],
  ['shock', 'void', 'Rift Lightning', '+14% Chain Void', 14, 14],
  // Primary: corrosive (5)
  ['corrosive', 'kinetic', 'Shrapnel Bile', '+10% Bleed Etch', 10, 8],
  ['corrosive', 'fire', 'Napalm Slag', '+12% Caustic Burn', 12, 10],
  ['corrosive', 'shock', 'Battery Acid', '+12% Shield Corrosion', 12, 10],
  ['corrosive', 'cryo', 'Brittle Rust', '+13% Armor Fracture', 13, 12],
  ['corrosive', 'void', 'Entropy Rot', '+14% Resist Strip', 14, 14],
  // Primary: cryo (5)
  ['cryo', 'kinetic', 'Shatter Rivet', '+11% Brittle Crit', 11, 8],
  ['cryo', 'fire', 'Flash-Boil', '+14% Steam Detonation', 14, 12],
  ['cryo', 'shock', 'Zero-Kelvin Arc', '+13% Cryo-Volt', 13, 12],
  ['cryo', 'corrosive', 'Glacial Etch', '+12% Frost Melt', 12, 10],
  ['cryo', 'void', 'Absolute Null', '+14% Stasis Rift', 14, 14],
  // Primary: void (5)
  ['void', 'kinetic', 'Gravity Slug', '+12% Singularity Impact', 12, 10],
  ['void', 'fire', 'Darkflare', '+13% Abyssal Burn', 13, 12],
  ['void', 'shock', 'Phase Tempest', '+14% Void-Arc Surge', 14, 14],
  ['void', 'corrosive', 'Blight Singularity', '+13% Armor Collapse', 13, 12],
  ['void', 'cryo', 'Event Horizon', '+14% Deep Freeze Rift', 14, 14],
];

export const DUAL_ELEMENT_MATRIX: Record<string, DualElementComboDef> = Object.fromEntries(
  DUAL_MATRIX_ENTRIES.map(([p, s, name, bonusDesc, dpsPct, statusBonus]) => [
    `${p}:${s}`,
    { key: `${p}:${s}`, name, bonusDesc, dpsPct, statusBonus },
  ]),
);

export function getDualElementCombo(primary: ElementType, secondary?: ElementType): DualElementComboDef | null {
  if (!secondary || primary === secondary) return null;
  return DUAL_ELEMENT_MATRIX[`${primary}:${secondary}`] ?? null;
}

export interface GlitchBehaviorDef {
  id: GlitchBehaviorId;
  name: string;
  shortTag: string;
  desc: string;
  color: string;
  pelletBonus?: number;
  dpsPct?: number;
  fireRatePct?: number;
  reloadPct?: number;
  ricochetChance?: number;
  ricochetMult?: number;
  overchargeEveryN?: number;
  overchargePct?: number;
}

export const GLITCH_BEHAVIORS: Record<GlitchBehaviorId, GlitchBehaviorDef> = {
  split_shot: {
    id: 'split_shot',
    name: 'Split-Shot',
    shortTag: 'SPLIT',
    desc: 'Glitch-fractures every volley: +2 extra projectiles & +18% spread damage.',
    color: '#ff7733',
    pelletBonus: 2,
    dpsPct: 18,
  },
  ammo_regen: {
    id: 'ammo_regen',
    name: 'Ammo-Regen',
    shortTag: 'REGEN',
    desc: 'Phase-regenerates shells on hit: +16% Fire Rate & +25% Reload Speed.',
    color: '#5fd95f',
    fireRatePct: 16,
    reloadPct: 25,
    dpsPct: 14,
  },
  ricochet: {
    id: 'ricochet',
    name: 'Ricochet',
    shortTag: 'RICO',
    desc: 'Chromatic rounds bounce twice: 35% chance for +50% ricochet strike.',
    color: '#f07df2',
    ricochetChance: 0.35,
    ricochetMult: 0.5,
    dpsPct: 17,
  },
  overcharge: {
    id: 'overcharge',
    name: 'Overcharge',
    shortTag: 'OVRCHG',
    desc: 'Every 3rd tick discharges a +45% Dual-Element overcharge surge.',
    color: '#3fd6e8',
    overchargeEveryN: 3,
    overchargePct: 45,
    dpsPct: 15,
  },
};

export const GLITCH_BEHAVIOR_IDS: GlitchBehaviorId[] = ['split_shot', 'ammo_regen', 'ricochet', 'overcharge'];

export function rollGlitchBehavior(rng: () => number): GlitchBehaviorId {
  return GLITCH_BEHAVIOR_IDS[Math.floor(rng() * GLITCH_BEHAVIOR_IDS.length) % GLITCH_BEHAVIOR_IDS.length];
}

// ============================================================================
// 5. DYNAMIC PREFIX / SUFFIX WEAPON NAMING
// ============================================================================

const ELEMENT_PREFIXES: Record<ElementType, string[]> = {
  kinetic: ['Tungsten', 'Pneumatic', 'Hardened', 'Riveted', 'High-Impact'],
  fire: ['Searing', 'Kiln-Forged', 'Thermite', 'Incendiary', 'Cinder'],
  shock: ['Voltaic', 'Arc-Charged', 'Galvanic', 'Storm-Wired', 'Static'],
  corrosive: ['Caustic', 'Slag-Etched', 'Venomous', 'Acid-Bore', 'Rust-Bite'],
  cryo: ['Sub-Zero', 'Cryo-Cooled', 'Glacial', 'Rime-Lock', 'Frostbite'],
  void: ['Null-Phase', 'Singularity', 'Rift-Tuned', 'Abyssal', 'Entropy'],
};

const RARITY_PREFIXES: Record<Rarity, string[]> = {
  common: ['Worn', 'Field', 'Scrapyard', 'Standard', 'Salvaged'],
  uncommon: ['Reinforced', 'Tuned', 'Bolted', 'Calibrated', 'Pressurized'],
  rare: ['Overclocked', 'Double-Penetrating', 'Precision', 'Tempered', 'Supercharged'],
  epic: ['Prototype', 'Apex', 'Foundry-Grade', 'High-Torque', 'Masterwork'],
  legendary: ['Sovereign', 'Relic-Grade', 'Scrap-Lord', 'Omega-Forged', 'Mythic'],
};

const WEAPON_TYPE_NOUNS: Record<WeaponType, string[]> = {
  Shotgun: ['Rivet Shotgun', 'Scattergun', 'Pneumatic Breacher', 'Flak Repeater', 'Trench Sweeper'],
  Pistol: ['Rapid Sidearm', 'Rail Pistol', 'Rivet Revolver', 'Bolt Handcannon', 'Spark Repeater'],
  SMG: ['Spool SMG', 'Scrap-Shredder', 'Pulse Carbine', 'Rotary Subgun', 'Burst Sprayer'],
  Sniper: ['Longarm Rifle', 'Rail-Sniper', 'Bore Marksman', 'Deadeye Lance', 'Foundry Railgun'],
  Launcher: ['Slag Mortar', 'Blast Cannon', 'Bore Launcher', 'Siege Howitzer', 'Flak Tube'],
  Beam: ['Arc Emitter', 'Prism Lance', 'Focus Beam', 'Flux Cutter', 'Coherent Ray'],
};

export function buildProceduralWeaponName(opts: {
  rng: () => number;
  rarity: Rarity;
  slot: GearSlot;
  weaponType?: WeaponType;
  element: ElementType;
  secondaryElement?: ElementType;
  glitchForged?: boolean;
  glitchBehavior?: GlitchBehaviorId;
  affixRolls: AffixRoll[];
  fallbackNouns: readonly string[];
}): string {
  const { rng, rarity, weaponType, element, secondaryElement, glitchForged, glitchBehavior, affixRolls, fallbackNouns } = opts;
  const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rng() * arr.length) % arr.length];

  // Prefix: blend rarity, element, or glitch behavior
  let prefix: string;
  if (glitchForged && glitchBehavior) {
    const gMap: Record<GlitchBehaviorId, string[]> = {
      split_shot: ['Bifurcated', 'Twin-Glitch', 'Fractured'],
      ammo_regen: ['Perpetual', 'Self-Feeding', 'Loop-Glitch'],
      ricochet: ['Vector-Glitch', 'Rebounding', 'Prism-Bounce'],
      overcharge: ['Overcharged', 'Surge-Glitch', 'Hyper-Phase'],
    };
    prefix = pick(gMap[glitchBehavior]);
  } else if (element !== 'kinetic' && rng() < 0.55) {
    prefix = pick(ELEMENT_PREFIXES[element]);
  } else {
    prefix = pick(RARITY_PREFIXES[rarity]);
  }

  const baseNoun = weaponType ? pick(WEAPON_TYPE_NOUNS[weaponType]) : pick(fallbackNouns);

  // Suffix on Rare+ (or 45% on Uncommon), driven by highest-tier affix or dual-element combo
  const rIdx = ['common', 'uncommon', 'rare', 'epic', 'legendary'].indexOf(rarity);
  let suffix = '';
  if (rIdx >= 2 || (rIdx === 1 && rng() < 0.45)) {
    const dualCombo = getDualElementCombo(element, secondaryElement);
    if (dualCombo && rng() < 0.5) {
      suffix = ` of ${dualCombo.name}`;
    } else if (affixRolls.length > 0) {
      const topAffix = [...affixRolls].sort((a, b) => b.tier - a.tier || b.rollPct - a.rollPct)[0];
      const def = TIERED_AFFIX_POOL.find((d) => d.id === topAffix.id);
      if (def && def.suffixPool.length > 0) {
        suffix = ` ${pick(def.suffixPool)}`;
      }
    }
  }

  return `${prefix} ${baseNoun}${suffix}`;
}
