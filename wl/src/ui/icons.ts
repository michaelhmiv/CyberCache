// Crisp inline SVG industrial / pixel-styled icons (zero standard emojis).
import type { ElementType, GearSlot, ManufacturerId, Rarity } from '../types';
import { renderGearThumbHtml, renderWeaponThumbHtml } from './weaponRenderer';

// Wasteland Ink navigation. Each plate has a silhouette, a lit face and an accent.
// Keep these drawing colors independent of rarity and resource semantics.
type Plate = readonly [string, string, string];
const plates = new Map<string, Plate>([
  ['roam', [
    '<path fill="#a24530" d="M0 15 6 4H9L10 8 13 1H16L20 15Z"/>',
    '<path fill="#fca63d" d="M1 14 7 5 6 10 9 9 8 14M10 12 14 2 13 7 16 6 14 11Z"/>',
    '<path fill="#ffe895" d="M0 14H20V16H0ZM1 2H4V5H1Z"/>',
  ]],
  ['boss', [
    '<path fill="#9c615d" d="M0 1 4 5 7 2H13L16 5 20 1 19 7 17 8V12H14V16H6V12H3V8L1 7Z"/>',
    '<path fill="#ffe6ac" d="M4 6 8 3H12L16 6V10L13 12V14H7V12L4 10Z"/>',
    '<path fill="#3a1f36" d="M5 7 9 8 8 10H5ZM15 7 11 8 12 10H15ZM9 12 10 10 11 12ZM8 13H9V16H8ZM11 13H12V16H11Z"/>',
  ]],
  ['endless', [
    '<path fill="#1472bb" d="M0 5 3 2H7L15 10 17 8V6L15 5 13 7 11 5 14 2H17L20 5V11L17 14H13L5 6 3 8V10L5 11 7 9 9 11 6 14H3L0 11Z"/>',
    '<path fill="#60fff3" d="M1 5 4 3H6L15 12H17L16 13H14L5 4ZM12 5 15 3H17L15 4 13 6Z"/>',
    '<path fill="#e0ffff" d="M6 10 8 8 10 10 8 12ZM10 6 12 4 14 6 12 8Z"/>',
  ]],
  ['extract', [
    '<path fill="#3279be" d="M0 6 3 2 8 0H12L17 2 20 6H17L14 11H6L3 6ZM5 10H15V16H5Z"/>',
    '<path fill="#ffc259" d="M1 5 4 2 8 1 6 5ZM9 1H11L13 5H7ZM6 11H14V13H6Z"/>',
    '<path fill="#102048" d="M4 6H9V10H7ZM11 6H16L13 10H11ZM9 10H11V16H9Z"/>',
  ]],
  ['craft', [
    '<path fill="#8894cb" d="M1 0 5 3 7 1 9 3 8 6 18 14 16 16 5 8 2 7 0 4ZM1 14 13 3 16 5 4 16Z"/>',
    '<path fill="#f37d42" d="M9 3 12 0H16L20 4 17 7 13 4 12 6ZM1 14 8 8 10 10 4 16Z"/>',
    '<path fill="#ffe9ad" d="M2 14 8 9 9 10 3 15ZM12 1H16L18 3H16Z"/>',
  ]],
  ['home', [
    '<path fill="#4179bb" d="M1 6 10 0 19 6V8H17V16H3V8H1Z"/>',
    '<path fill="#ffbe30" d="M0 6 10 0 20 6V8L10 3 0 8ZM4 9H16V15H4Z"/>',
    '<path fill="#243262" d="M8 10H12V16H8ZM14 1H17V5H14Z"/>',
  ]],
  ['gear', [
    '<path fill="#337aaa" d="M1 3 6 0H8V3H12V0H14L19 3V9H16V16H4V9H1Z"/>',
    '<path fill="#66e7f1" d="M2 3 6 1V5H14V1L18 3V7H15V10H5V7H2ZM6 12H14V14H6Z"/>',
    '<path fill="#fffec5" d="M8 6H12V8H8ZM3 3H5V5H3Z"/>',
  ]],
  ['market', [
    '<path fill="#a26845" d="M1 5 4 0H16L19 5V8H17V16H3V8H1Z"/>',
    '<path fill="#ee5251" d="M1 5 4 0H16L19 5V7H1ZM4 13H16V15H4Z"/>',
    '<path fill="#fff2c4" d="M6 0H9L8 7H4ZM11 0H14L16 7H12ZM5 8H15V12H5Z"/>',
  ]],
  ['hunter', [
    '<path fill="#40518e" d="M3 6 6 1H14L17 5V12L13 16H7L3 12Z"/>',
    '<path fill="#8b99cf" d="M4 6 7 2H13L16 5H9L6 7ZM5 10H8L9 14 5 12ZM11 14 12 10H15V12Z"/>',
    '<path fill="#4bffff" d="M7 6H17V8L12 10H9ZM2 7H5V11H2Z"/>',
  ]],
]);

export function icon(name: string, size = 14, color = 'currentColor'): string {
  const plate = plates.get(name);
  if (plate) {
    return `<svg class="ink-glyph" aria-hidden="true" focusable="false" width="${size}" height="${Math.round(size * 0.8)}" viewBox="0 0 20 16" shape-rendering="crispEdges">${plate.join('')}</svg>`;
  }
  const s = `width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="${color}" stroke-width="1.6" stroke-linecap="square" stroke-linejoin="miter" style="display:inline-block;vertical-align:middle;flex-shrink:0"`;
  switch (name) {
    case 'credits':
      return `<svg ${s}><circle cx="8" cy="8" r="5.5"/><path d="M6.5 6.2H9.8M6.5 9.8H9.8M8 4.8V11.2"/></svg>`;
    case 'scrap':
      return `<svg ${s}><path d="M4 3L12 11M12 3L4 11"/><rect x="6" y="6" width="4" height="4" fill="${color}"/></svg>`;
    case 'key':
      return `<svg ${s}><circle cx="5.2" cy="8" r="2.8"/><path d="M8 8H14M11.5 8V10.5M13.5 8V10"/></svg>`;
    case 'core':
      return `<svg ${s}><polygon points="8,1.8 13.5,5.5 11.5,13.5 4.5,13.5 2.5,5.5"/><circle cx="8" cy="8" r="1.6" fill="${color}"/></svg>`;
    case 'settings':
      return `<svg ${s}><circle cx="8" cy="8" r="2.4"/><path d="M8 1.8V3.5M8 12.5V14.2M1.8 8H3.5M12.5 8H14.2M3.5 3.5L4.8 4.8M11.2 11.2L12.5 12.5M12.5 3.5L11.2 4.8M4.8 11.2L3.5 12.5"/></svg>`;
    case 'vehicle':
      return `<svg ${s}><path d="M2 10V7.5L4.5 5H10.5L13 7.5H14.5V10H13"/><circle cx="4.8" cy="11.2" r="1.7"/><circle cx="11.4" cy="11.2" r="1.7"/><path d="M6.5 11H9.7"/></svg>`;
    case 'weapon':
      return `<svg ${s}><path d="M2 9.5L5 6.5H13.5V8.8H8L6.5 11.5H4L5 9.5H2Z"/></svg>`;
    case 'shield':
      return `<svg ${s}><path d="M8 2L13 4V8.2C13 11.2 10.8 13 8 14.2C5.2 13 3 11.2 3 8.2V4L8 2Z"/></svg>`;
    case 'wrench':
      return `<svg ${s}><path d="M10.8 2.4C9.2 2.4 8 3.6 8 5.2C8 5.6 8.1 6 8.2 6.3L3 11.5L4.5 13L9.7 7.8C10 7.9 10.4 8 10.8 8C12.4 8 13.6 6.8 13.6 5.2L11.6 6.2L9.8 4.4L10.8 2.4Z"/></svg>`;
    case 'bolt':
      return `<svg ${s}><polygon points="9,1.5 3.5,8.8 7.6,8.8 6.8,14.5 12.5,7.2 8.4,7.2" fill="${color}" stroke="none"/></svg>`;
    case 'skull':
      return `<svg ${s}><path d="M4 7.5C4 4.5 5.8 2.8 8 2.8C10.2 2.8 12 4.5 12 7.5C12 9.2 11 10.2 10.5 10.8V12.8H5.5V10.8C5 10.2 4 9.2 4 7.5Z"/><circle cx="6.5" cy="7.2" r="0.8" fill="${color}"/><circle cx="9.5" cy="7.2" r="0.8" fill="${color}"/></svg>`;
    case 'lock':
      return `<svg ${s}><rect x="3.5" y="7" width="9" height="6.5" rx="1"/><path d="M5.5 7V5C5.5 3.5 6.6 2.5 8 2.5C9.4 2.5 10.5 3.5 10.5 5V7"/></svg>`;
    case 'unlock':
      return `<svg ${s}><rect x="3.5" y="7" width="9" height="6.5" rx="1"/><path d="M5.5 7V5C5.5 3.5 6.6 2.5 8 2.5C9.1 2.5 10 3.1 10.3 4"/></svg>`;
    case 'check':
      return `<svg ${s}><path d="M3 8.5L6.5 12L13 4.5"/></svg>`;
    case 'alert':
      return `<svg ${s}><polygon points="8,2 14.2,13 1.8,13"/><path d="M8 6.2V9.4M8 11.2V11.6"/></svg>`;
    case 'book':
      return `<svg ${s}><path d="M3 3H12.5V13H3V3Z"/><path d="M5.5 3V13M8 6H10.5M8 8.5H10.5"/></svg>`;
    case 'trophy':
      return `<svg ${s}><path d="M4.5 3H11.5V6.8C11.5 8.8 10 10.2 8 10.2C6 10.2 4.5 8.8 4.5 6.8V3Z"/><path d="M8 10.2V13M5.5 13H10.5M4.5 4.2H2.5V6.5C2.5 7.5 3.4 8.2 4.5 8.2M11.5 4.2H13.5V6.5C13.5 7.5 12.6 8.2 11.5 8.2"/></svg>`;
    case 'close':
      return `<svg ${s}><path d="M3.5 3.5L12.5 12.5M12.5 3.5L3.5 12.5"/></svg>`;
    case 'crate':
      return `<svg ${s}><rect x="2.5" y="3.5" width="11" height="9.5"/><path d="M2.5 7.5H13.5M7 7.5V10H9V7.5"/></svg>`;
    case 'compare':
      return `<svg ${s}><path d="M3 5.5H13M10.5 3L13 5.5L10.5 8"/><path d="M13 10.5H3M5.5 8L3 10.5L5.5 13"/></svg>`;
    case 'bell':
      return `<svg ${s}><path d="M4.5 10.5V7A3.5 3.5 0 0 1 11.5 7V10.5L13 12H3L4.5 10.5Z"/><path d="M6.8 13.5H9.2"/></svg>`;
    case 'edit':
      return `<svg ${s}><path d="M3 13H6L13 6L10 3L3 10V13Z"/></svg>`;
    case 'trash':
      return `<svg ${s}><path d="M3 4.5H13M6 4.5V3H10V4.5M4.5 4.5V13H11.5V4.5"/></svg>`;
    case 'ordnance':
      return `<svg ${s}><circle cx="8" cy="9" r="4"/><path d="M8 5V2.5M10 3.5L12 2.5"/></svg>`;
    case 'classMod':
      return `<svg ${s}><rect x="3" y="3" width="10" height="10"/><path d="M5.5 8H10.5M8 5.5V10.5"/></svg>`;
    case 'relic':
      return `<svg ${s}><polygon points="8,2 13,8 8,14 3,8"/><circle cx="8" cy="8" r="1.5" fill="${color}"/></svg>`;
    case 'advance':
      return `<svg ${s} aria-hidden="true"><path d="M1 2h4l5 6-5 6H1l5-6zm6 0h4l5 6-5 6H7l5-6z" stroke="none" fill="${color}"/></svg>`;
    case 'disclosure':
      return `<svg ${s} aria-hidden="true"><path d="M4 2h3l6 6-6 6H4z" stroke="none" fill="${color}"/></svg>`;
    case 'stop':
      return `<svg ${s}><rect x="4" y="4" width="8" height="8" fill="${color}" stroke="none"/></svg>`;
    case 'flame':
      return `<svg ${s}><path d="M8.5 1.8C9.2 4.2 12 5.4 12 9A4 4 0 1 1 4 9C4 7 5.2 5.4 6.2 4.4C6.2 5.8 7 6.5 7.5 6.8C7 5.1 7.6 3.2 8.5 1.8Z" fill="${color}" stroke="none"/></svg>`;
    case 'soundOn':
      return `<svg ${s}><path d="M2.5 6H5.5L9.5 3V13L5.5 10H2.5Z"/><path d="M11.5 5.5C12.8 6.8 12.8 9.2 11.5 10.5M13.2 3.8C15.2 6 15.2 10 13.2 12.2"/></svg>`;
    case 'soundOff':
      return `<svg ${s}><path d="M2.5 6H5.5L9.5 3V13L5.5 10H2.5Z"/><path d="M11.5 6L14.5 10M14.5 6L11.5 10"/></svg>`;
    case 'video':
      return `<svg ${s}><rect x="2.5" y="4" width="11" height="8"/><polygon points="6.5,6.2 10.5,8 6.5,9.8" fill="${color}" stroke="none"/></svg>`;
    case 'crosshair':
      return `<svg ${s}><circle cx="8" cy="8" r="4.5"/><path d="M8 1.5V4.5M8 11.5V14.5M1.5 8H4.5M11.5 8H14.5"/><circle cx="8" cy="8" r="1" fill="${color}" stroke="none"/></svg>`;
    case 'crown':
      return `<svg ${s}><path d="M2 12L3.5 5L6.5 8L8 3.5L9.5 8L12.5 5L14 12H2Z"/><path d="M2.5 13.8H13.5"/></svg>`;
    case 'star':
      return `<svg ${s}><polygon points="8,1.8 9.8,6 14.3,6.4 10.9,9.4 11.9,13.8 8,11.5 4.1,13.8 5.1,9.4 1.7,6.4 6.2,6" fill="${color}" stroke="none"/></svg>`;
    case 'clock':
      return `<svg ${s}><circle cx="8" cy="8" r="5.8"/><path d="M8 4.5V8.2L10.8 10"/></svg>`;
    case 'magnet':
      return `<svg ${s}><path d="M4 3V8.5A4 4 0 0 0 12 8.5V3"/><path d="M2.5 3H5.5M10.5 3H13.5"/></svg>`;
    case 'diamond':
      return `<svg ${s}><polygon points="8,1.5 14,8 8,14.5 2,8"/><polygon points="8,4.8 11,8 8,11.2 5,8" fill="${color}" stroke="none"/></svg>`;
    case 'spark':
      return `<svg ${s}><path d="M8 1.5V14.5M1.5 8H14.5M3.8 3.8L12.2 12.2M12.2 3.8L3.8 12.2"/><circle cx="8" cy="8" r="2" fill="${color}" stroke="none"/></svg>`;
    case 'target':
      return `<svg ${s}><circle cx="8" cy="8" r="5.5"/><circle cx="8" cy="8" r="2.6"/><circle cx="8" cy="8" r="0.9" fill="${color}" stroke="none"/></svg>`;
    case 'pulse':
      return `<svg ${s}><circle cx="8" cy="8" r="1.4" fill="${color}" stroke="none"/><path d="M4.8 4.8A4.6 4.6 0 0 0 4.8 11.2M11.2 4.8A4.6 4.6 0 0 1 11.2 11.2"/><path d="M2.6 2.8A7.6 7.6 0 0 0 2.6 13.2M13.4 2.8A7.6 7.6 0 0 1 13.4 13.2"/></svg>`;
    case 'gauge':
      return `<svg ${s}><path d="M2.5 11.5A6 6 0 1 1 13.5 11.5"/><path d="M8 9L11.2 5.8"/><circle cx="8" cy="9.5" r="1.1" fill="${color}" stroke="none"/></svg>`;
    case 'truck':
      return `<svg ${s}><rect x="1.8" y="4.5" width="8.2" height="6.2"/><path d="M10 6.5H13L14.5 8.5V10.7H10"/><circle cx="4.5" cy="11.8" r="1.4"/><circle cx="11.8" cy="11.8" r="1.4"/></svg>`;
    case 'users':
      return `<svg ${s}><circle cx="6" cy="5.5" r="2.2"/><path d="M2 13C2.4 10.4 4 9.2 6 9.2C8 9.2 9.6 10.4 10 13"/><circle cx="11.2" cy="6.2" r="1.7"/><path d="M10.8 9.5C12.3 9.7 13.5 10.7 14 13"/></svg>`;
    case 'info':
      return `<svg ${s}><circle cx="8" cy="8" r="5.8"/><path d="M8 7.2V11.2"/><circle cx="8" cy="4.9" r="0.8" fill="${color}" stroke="none"/></svg>`;
    case 'layers':
      return `<svg ${s}><polygon points="8,2.2 14,5.5 8,8.8 2,5.5"/><path d="M2 8.8L8 12.1L14 8.8"/><path d="M2 11.6L8 14.6L14 11.6"/></svg>`;
    case 'bag':
      return `<svg ${s}><path d="M3 5.5H13L12.2 13.5H3.8L3 5.5Z"/><path d="M5.5 5.5V4A2.5 2.5 0 0 1 10.5 4V5.5"/></svg>`;
    default:
      return `<svg ${s}><rect x="3" y="3" width="10" height="10"/></svg>`;
  }
}

const _RARITY_BG: Record<Rarity, string> = {
  common: '#2b2015',
  uncommon: '#172b15',
  rare: '#142636',
  epic: '#2d1633',
  legendary: '#36270c',
};

const _EL_COLOR: Record<ElementType, string> = {
  kinetic: '#d8ccb8',
  fire: '#ff7733',
  shock: '#4fd8ff',
  corrosive: '#7ee342',
  cryo: '#9ce6ff',
  void: '#b975ff',
};

const _RARITY_BORDER: Record<Rarity, string> = {
  common: '#9a8a6e',
  uncommon: '#57d93d',
  rare: '#57b6ff',
  epic: '#f07df2',
  legendary: '#ffd21f',
};

const _MAKER_TRIM: Record<string, string> = {
  redline: '#ff5544',
  ironwood: '#ffa01f',
  blastforge: '#ff7733',
  prismatek: '#3fd6e8',
  throwtech: '#7ee342',
  helixworks: '#b975ff',
};

export function gearArt(
  slot: GearSlot,
  element: ElementType,
  rarity: Rarity,
  size = 28,
  _shieldBehavior?: string,
  manufacturer?: string,
  width?: number,
): string {
  if (slot === 'shield' || slot === 'ordnance' || slot === 'classMod' || slot === 'relic') {
    return renderGearThumbHtml(
      slot,
      element,
      rarity,
      width ?? size,
      size,
      manufacturer as ManufacturerId | undefined,
    );
  }
  const fallbackWeaponType = slot === 'heavy' ? 'Launcher' : slot === 'secondary' ? 'Pistol' : 'Shotgun';
  return renderWeaponThumbHtml(
    {
      id: `fallback_${slot}_${element}_${rarity}`,
      name: fallbackWeaponType,
      slot,
      weaponType: fallbackWeaponType,
      manufacturer: (manufacturer as ManufacturerId) ?? 'ironwood',
      rarity,
      element,
      level: 1,
      stats: { power: 1 },
      affixes: [],
      rollQuality: 50,
      valueCr: 0,
      salvageScrap: 0,
      locked: false,
      junk: false,
      createdAt: 0,
    },
    width ?? Math.round(size * 1.55),
    size,
  );
}

export function proofArt(category: string, unlocked: boolean, size = 16): string {
  const col = unlocked ? '#ffd21f' : '#665845';
  const ic =
    category === 'Weapons'
      ? 'weapon'
      : category === 'Bosses'
        ? 'skull'
        : category === 'Zones'
          ? 'vehicle'
          : category === 'Foundry'
            ? 'wrench'
            : 'relic';
  return icon(ic, size, col);
}

// The Strip uses solid pixel silhouettes at small sizes. The caller owns state tints.
const stripGlyphs = new Map<string, [string, string]>([
  ['credits', ['M4 1H12V3H14V5H15V11H14V13H12V15H4V13H2V11H1V5H2V3H4Z', 'M5 4H11V6H7V10H11V12H5Z']],
  ['scrap', ['M1 2H4L7 5V7L14 12V15H11L5 8H3L1 6ZM11 1H14L11 4L13 6L16 3V7L13 9H10L4 15H1V12L8 6V4Z', 'M2 3H4L6 5V6H5Z']],
  ['key', ['M1 4H3V2H8V4H10V7H16V12H14V10H12V13H10V10H8V12H3V10H1Z', 'M4 5H7V9H4Z']],
  ['core', ['M5 1H11V3H14V6H16V10H14V13H11V15H5V13H2V10H0V6H2V3H5Z', 'M5 4H11V6H12V10H11V12H5V10H4V6H5ZM7 6V10H9V6Z']],
  ['bag', ['M5 1H11V3H13V5H15V15H1V5H3V3H5Z', 'M6 3H10V5H6ZM3 8H13V10H3ZM7 10H9V12H7Z']],
  ['target', ['M6 0H10V2H13V4H15V7H16V9H15V12H13V14H10V16H6V14H3V12H1V9H0V7H1V4H3V2H6Z', 'M5 4H11V6H13V10H11V12H5V10H3V6H5ZM6 6V10H10V6Z']],
  ['settings', ['M6 0H10V3H12V2H15V5H13V7H16V10H13V12H15V14H12V13H10V16H6V13H4V14H1V11H3V10H0V6H3V4H1V2H4V3H6Z', 'M6 5H10V6H11V10H10V11H6V10H5V6H6Z']],
  ['bell', ['M7 1H9V3H12V5H13V10H15V13H1V10H3V5H4V3H7ZM6 14H10V16H6Z', 'M5 5H7V10H5Z']],
  ['soundOn', ['M1 6H4L9 2V14L4 10H1ZM11 5H13V11H11ZM13 2H15V5H16V11H15V14H13V12H14V4H13Z', '']],
  ['soundOff', ['M1 6H4L9 2V14L4 10H1ZM10 5H12L13 7L14 5H16L14 8L16 11H14L13 9L12 11H10L12 8Z', '']],
]);

export function shellIcon(name: string, size: number, color = 'currentColor'): string {
  const glyph = stripGlyphs.get(name);
  if (!glyph) return icon(name, size, color);
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 16 16" shape-rendering="crispEdges"><path fill="${color}" d="${glyph[0]}"/>${glyph[1] ? `<path fill="#211510" fill-rule="evenodd" d="${glyph[1]}"/>` : ''}</svg>`;
}
