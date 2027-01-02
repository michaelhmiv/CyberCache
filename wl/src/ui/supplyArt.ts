import { PX_ICONS, PX_ICON_TONE_FILLS, type PxRect, type PxIconName } from '../../../src/lib/pixel/icons';

const symbols: Record<string, [PxIconName, string]> = {
  MedKit: ['cross', '#ff6c59'], ShieldCell: ['shield', '#52dcff'],
  AmmoPack: ['crate', '#ffc449'], OrdnanceCharge: ['frag', '#f6773d'],
  BossScanner: ['target', '#ee889e'], InsuranceToken: ['badge', '#7cf4d4'],
  LuckBooster: ['star', '#ffd360'], PatchKit: ['wrench', '#d4d0c3'],
  GenericFuelCell: ['drop', '#90dc68'], AdrenalineShot: ['vial', '#fd739a'],
  NanoSwarm: ['nodes', '#9cafff'], MedKitRefined: ['heart', '#eb7960'],
};
export function supplyArt(key: string): string {
  const [name, ink] = symbols[key] ?? (key.includes('Cryo') ? ['snow', '#8feefa']
    : key.includes('Ammo') ? ['gun', '#ffc044'] : key.includes('Shock') ? ['bolt','#b29dff']
    : key.includes('Gel') ? ['flask','#83e99b'] : ['pack','#f5b86a']);
  const rects: readonly PxRect[] = PX_ICONS[name];
  return `<svg class="supply-art" aria-hidden="true" viewBox="0 0 16 16" shape-rendering="crispEdges" fill="${ink}">${rects.map(([x,y,w,h,tone]) => {
    const shade = tone && PX_ICON_TONE_FILLS[tone];
    return `<rect x="${x}" y="${y}" width="${w}" height="${h}"${shade ? ` fill="${shade.fill}" opacity="${shade.opacity}"` : ''}/>`;
  }).join('')}</svg>`;
}
