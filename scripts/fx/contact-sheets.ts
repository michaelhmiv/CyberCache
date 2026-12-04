/**
 * Contact-sheet driver for the pixelfx adoption (CI fx:check job).
 *
 *   npx tsx scripts/fx/contact-sheets.ts --tree <pixelfx checkout> --out <dir>
 *
 * The tree is a checkout of patch-gg/pixelfx at the pinned commit
 * with this repo's vendored files overlaid onto it (see the fx-check
 * job in .github/workflows/ci.yml), so the sheets render the exact
 * files the game ships — with CyberCache game palettes and the light
 * buffer OFF (`light: 0`), matching the shipped configuration. One
 * contact sheet per adopted effect lands in --out, plus a
 * manifest.json recording the palette each sheet was rendered with.
 * The sheets are the renderings gate artifact: the owner rules on
 * them before the adoption PR merges.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PIXELFX_ADOPTED_IDS, pixelfxContactPalette } from '../../src/lib/pixel/pixelfx';

function arg(name: string): string {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0 || !process.argv[i + 1]) throw new Error(`missing --${name}`);
  return resolve(process.argv[i + 1]);
}

async function main(): Promise<void> {
  const tree = arg('tree');
  const out = arg('out');
  mkdirSync(out, { recursive: true });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fxlib: any = await import(pathToFileURL(join(tree, 'tools/lib/fxlib.mjs')).href);

  const manifest: Record<string, { palette: string[]; light: 0; seed: number }> = {};
  for (const id of PIXELFX_ADOPTED_IDS) {
    const palette = pixelfxContactPalette(id);
    const fx = await fxlib.loadEffect(id);
    const frames = fxlib.renderFrames(fx, {
      seed: 7,
      bg: 'none',
      options: { palette, light: 0 },
    });
    const sheet = fxlib.contactSheet(fx, frames, {
      title: `${id} — game palette, light: 0, seed 7`,
    });
    const file = `${id.replace('/', '__')}.png`;
    fxlib.save(join(out, file), sheet);
    manifest[id] = { palette, light: 0, seed: 7 };
    console.log(`sheet ${file}`);
  }
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`${PIXELFX_ADOPTED_IDS.length} contact sheets in ${out}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
