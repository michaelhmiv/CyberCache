/**
 * LoAF measurement run — MWG performance program PR A ("Measure").
 *
 * Drives the PRODUCTION build (served by the real Chef server, the
 * scripts/e2e fixture pattern) in Chromium with the long-frame
 * probe switched on (`?loafProbe=1`), plays a scripted session as a
 * guest — boot, roam play across claim ticks, first Gear open, a
 * round of tab switches, more play — marking a probe phase at each
 * scenario boundary, then dumps the probe's ranked summary.
 *
 * This is a MEASUREMENT, not a gate: it asserts only that the probe
 * surface exists and the session played. The numbers are the
 * product; they land in PERF_OUT as loaf-summary.md (the ranked
 * tables) + loaf-raw.json (every recorded row).
 *
 * Honest-method notes: the browser is desktop Chromium on a CI
 * runner with SwiftShader WebGL and a 4x CPU throttle (the e2e
 * lane's conditions) — absolute durations are NOT a phone's. The
 * ranking (which scripts/phases own the long frames) is the signal
 * PR E and the slicing work consume. iOS/WKWebView has no LoAF API;
 * this run measures the Chromium path, whose findings the audit
 * expects to transfer.
 *
 * Usage:
 *   node scripts/perf/loaf-run.mjs
 * Env:
 *   PERF_BASE   server origin (default: E2E_BASE or http://127.0.0.1:3000)
 *   PERF_OUT    artifact dir (default: E2E_OUT or ./perf-out)
 *   CHROME_PATH Chromium executable (else: Playwright cache lookup)
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let chromium;
for (const candidate of [process.env.PLAYWRIGHT_CORE, 'playwright-core']) {
  if (!candidate) continue;
  try {
    ({ chromium } = await import(candidate));
    if (chromium) break;
  } catch { /* next candidate */ }
}
if (!chromium) throw new Error('playwright-core not resolvable (set PLAYWRIGHT_CORE)');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASE = process.env.PERF_BASE ?? process.env.E2E_BASE ?? 'http://127.0.0.1:3000';
const OUT = process.env.PERF_OUT ?? process.env.E2E_OUT ?? path.resolve(HERE, '..', '..', 'perf-out');
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const found = spawnSync('bash', ['-lc', 'find ~/.cache/ms-playwright -name chrome -type f 2>/dev/null | head -1'], {
    encoding: 'utf8',
  });
  const p = (found.stdout ?? '').trim();
  return p || undefined;
}

// Content markers per tab (same probes the e2e lane asserts on).
const MARKERS = {
  HOME: `!!document.querySelector('[data-testid="roam-pixi-stage"], [data-testid="pixel-diorama-stage"]')`,
  GEAR: `!!document.querySelector('[data-testid="action-loadout"]')`,
  MARKET: `/Vendor/.test(document.body.innerText) && /Filters/.test(document.body.innerText)`,
  HUNTER: `!!document.querySelector('[data-testid="hunter-section-hub"]')`,
};

async function waitMarker(page, marker, timeoutMs = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const hit = await page.evaluate((m) => eval(m), MARKERS[marker]).catch(() => false);
    if (hit) return Date.now() - t0;
    await sleep(100);
  }
  return null;
}

async function clickTab(page, tab) {
  const btn = page.locator('button').filter({ hasText: new RegExp(`^\\s*${tab}\\s*$`, 'i') }).last();
  await btn.click({ timeout: 15000, force: true });
}

const probeEval = (page, fn, arg) => page.evaluate(fn, arg);

async function markPhase(page, label) {
  await probeEval(page, (l) => window.__cybercacheLoafProbe?.mark(l), label).catch(() => {});
  console.log(`  [phase] ${label}`);
}

async function main() {
  const browser = await chromium.launch({
    executablePath: chromePath(),
    args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
  });
  const context = await browser.newContext({
    viewport: { width: 412, height: 915 },
    deviceScaleFactor: 2,
    reducedMotion: 'no-preference',
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36',
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 200)));

  const phases = [];
  try {
    // ── Boot + guest sign-in (phase: boot) ──────────────────────
    await page.goto(`${BASE}/?loafProbe=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__cybercacheLoafProbe, null, { timeout: 30000 });
    const mode = await probeEval(page, () => window.__cybercacheLoafProbe.mode);
    console.log(`probe surface present, mode=${mode}`);
    if (mode !== 'loaf') throw new Error(`expected LoAF mode in Chromium, got ${mode}`);

    await page.getByText('Continue as Guest', { exact: false }).first().click({ timeout: 30000 });
    await page.waitForFunction(
      () => /GEAR/.test(document.body.innerText) && /HUNTER/.test(document.body.innerText),
      null,
      { timeout: 30000 },
    );
    await page
      .getByRole('button', { name: /^Collect$/ })
      .first()
      .click({ timeout: 8000 })
      .catch(() => {});
    for (let i = 0; i < 20; i++) {
      const up = await page.evaluate(() => !!document.querySelector('[data-testid="hunter-pick-sheet"]')).catch(() => false);
      if (up) {
        await page.locator('[data-testid="hunter-pick-not-now"]').first().click({ timeout: 8000 }).catch(() => {});
        break;
      }
      await sleep(500);
    }
    const homeMs = await waitMarker(page, 'HOME');
    console.log(`home marker after ${homeMs}ms`);
    phases.push('boot');

    // ── Roam play: ~7 claim ticks at 3 s ────────────────────────
    await markPhase(page, 'play');
    await sleep(21000);
    phases.push('play');

    // ── First Gear open (the documented startup-storm surface) ──
    await markPhase(page, 'gear-first-open');
    await clickTab(page, 'GEAR');
    const gearMs = await waitMarker(page, 'GEAR');
    console.log(`gear marker after ${gearMs}ms`);
    await sleep(5000);
    phases.push('gear-first-open');

    // ── Warm tab switches ───────────────────────────────────────
    await markPhase(page, 'tab-switches');
    for (const tab of ['MARKET', 'HUNTER', 'GEAR', 'HOME']) {
      await clickTab(page, tab);
      const ms = await waitMarker(page, tab, 15000);
      console.log(`switch to ${tab}: marker after ${ms}ms`);
      await sleep(2000);
    }
    phases.push('tab-switches');

    // ── More play on Home ───────────────────────────────────────
    await markPhase(page, 'play-2');
    await sleep(10000);
    phases.push('play-2');

    // ── Dump ────────────────────────────────────────────────────
    const summary = await probeEval(page, () => window.__cybercacheLoafProbe.summary());
    const rows = await probeEval(page, () => window.__cybercacheLoafProbe.dump());
    fs.writeFileSync(path.join(OUT, 'loaf-raw.json'), JSON.stringify({ mode, phases, summary, rows }, null, 2));

    const shortSource = (url) => (url ? url.split('/').pop() : '(unattributed)');
    const lines = [];
    lines.push('# LoAF measurement — scripted guest session');
    lines.push('');
    lines.push(
      `Production build served by the real Chef (e2e fixture), desktop Chromium + SwiftShader, ` +
        `412×915 @2x, 4x CPU throttle. Absolute durations are a throttled CI runner's, not a phone's — ` +
        `the RANKING is the signal. Probe mode: ${mode}. Phases: ${phases.join(' → ')}.`,
    );
    lines.push('');
    lines.push(
      `**${summary.frameCount} long frames** (>50 ms) · **${summary.totalDuration} ms** total long-frame time · worst frame **${summary.maxDuration} ms**.`,
    );
    lines.push('');
    lines.push('## By phase');
    lines.push('');
    lines.push('| Phase | Frames | Total ms | Worst ms |');
    lines.push('|---|---:|---:|---:|');
    for (const p of summary.byPhase) lines.push(`| ${p.phase} | ${p.frames} | ${p.totalDuration} | ${p.maxDuration} |`);
    lines.push('');
    lines.push('## By script (total ms across all frames, worst first)');
    lines.push('');
    lines.push('| Script | Invoker | Frames | Total ms | Worst ms | Forced style+layout ms |');
    lines.push('|---|---|---:|---:|---:|---:|');
    for (const s of summary.byScript.slice(0, 20)) {
      const name = s.sourceFunctionName ? `${s.sourceFunctionName} (${shortSource(s.sourceUrl)})` : shortSource(s.sourceUrl);
      lines.push(`| ${name} | ${s.invokerType || '—'} | ${s.count} | ${s.totalDuration} | ${s.maxDuration} | ${s.totalForcedStyleAndLayoutDuration} |`);
    }
    lines.push('');
    lines.push('## By source file / chunk (total script ms, worst first)');
    lines.push('');
    lines.push('| Source | Frames | Total ms | Worst ms |');
    lines.push('|---|---:|---:|---:|');
    for (const s of summary.bySource.slice(0, 15)) lines.push(`| ${shortSource(s.sourceUrl)} | ${s.count} | ${s.totalDuration} | ${s.maxDuration} |`);
    lines.push('');
    lines.push('## Top individual frames');
    lines.push('');
    lines.push('| At (ms) | Phase | Duration | Blocking | Top script |');
    lines.push('|---:|---|---:|---:|---|');
    for (const f of summary.topFrames) {
      const top = f.topScript ? f.topScript.split('@').map((part, i) => (i === 1 ? shortSource(part) : part)).join('@') : '—';
      lines.push(`| ${f.t} | ${f.phase} | ${f.duration} | ${f.blockingDuration} | ${top} |`);
    }
    lines.push('');
    if (pageErrors.length) {
      lines.push(`Page errors during the run: ${pageErrors.length} (first: ${pageErrors[0]})`);
      lines.push('');
    }
    const md = lines.join('\n');
    fs.writeFileSync(path.join(OUT, 'loaf-summary.md'), md);
    console.log(md);
    console.log(`wrote ${path.join(OUT, 'loaf-summary.md')} + loaf-raw.json`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
