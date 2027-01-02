// Run on a local VITE_BACKEND_MODE=mock build only. No injected game state.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
try {
  for (const width of [412, 320, 360, 1024]) {
    const page = await browser.newPage({
      viewport: {width, height: width === 412 ? 915 : 800},
      isMobile: width < 1024, hasTouch: true, reducedMotion: width === 360 ? 'reduce' : 'no-preference',
    });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route(/^https?:/, r => r.abort());
    page.setDefaultTimeout(12000);
    await page.goto(pathToFileURL(resolve('dist/index.html')).href);
    await page.waitForSelector('#stage-canvas');
    await page.evaluate(() => document.fonts.ready);
    const tap = selector => page.locator(selector).first().tap();
    const checkSheet = async selector => {
      await tap(selector);
      await page.waitForSelector('#modal-backdrop.open .modal-title');
      await tap('.modal-head [data-close-modal]');
      await page.waitForSelector('#modal-backdrop.open', { state: 'hidden' });
    };
    const checkLayout = async () => {
      const failures = await page.evaluate(() => {
        const problems = [];
        const canvas = document.querySelector('#stage-canvas');
        if (!canvas?.width || !canvas.height || document.querySelectorAll('#stage-canvas').length !== 1)
          problems.push('canvas');
        for (const node of document.querySelectorAll('.ink-home .stat-cell, #home-belt-row button, .standby-actions button, .stage-stop-btn')) {
          if (node.scrollWidth > node.clientWidth + 1) problems.push(node.innerText);
        }
        const main = document.querySelector('#main-content');
        if (main.scrollWidth > main.clientWidth + 1) problems.push('horizontal overflow');
        return problems;
      });
      assert.deepEqual(failures, [], 'Home layout at ' + width);
    };
    await checkLayout();
    assert.equal(await page.locator('.desktop-col-primary .stat-btn').count(), 8);
    assert.equal(await page.locator('#home-belt-row button').count(), 3);
    await tap('[data-stop-mode]');
    await page.waitForSelector('.standby-actions [data-start-mode="roam"]');
    await checkLayout();
    await tap('[data-toggle-tick-log]');
    await page.waitForSelector('[data-toggle-tick-log][aria-expanded="true"]');
    await tap('[data-toggle-tick-log]');
    await checkSheet('[data-open-stat="dps"]');
    await checkSheet('[data-open-belt-ledger="pre"]');
    await checkSheet('.loot-feed [data-inspect]');
    await tap('.standby-actions [data-start-mode="roam"]');
    await page.waitForSelector('[data-stop-mode]');
    for (const mode of ['boss', 'endless', 'extract', 'craft']) {
      await tap('.seg-btn[data-view-mode="' + mode + '"]');
      await page.waitForSelector('.seg-btn.active[aria-pressed="true"][data-view-mode="' + mode + '"]');
      await checkLayout();
    }
    await checkSheet('.seg-btn[data-view-mode="roam"]');
    await page.waitForSelector('.seg-btn.active[aria-pressed="true"][data-view-mode="roam"]');
    assert.deepEqual(errors, []);
    console.log(width, 'px passed');
    await page.close();
  }
} finally {
  await browser.close();
}
