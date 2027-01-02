// Uses a disposable offline WL build. Does not access game accounts.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({executablePath: process.env.CHROME_PATH || undefined});
try {
  for (const width of [412, 320, 360, 1024]) {
    const page = await browser.newPage({
      viewport: {width, height: 915}, isMobile: width < 1024, hasTouch: true,
      reducedMotion: width === 360 ? 'reduce' : 'no-preference',
    });
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route(/^https?:/, request => request.abort());
    await page.goto(pathToFileURL(resolve('dist/index.html')).href);
    await page.waitForSelector('.activity-roam');
    await page.evaluate(() => document.fonts.ready);
    const tap = selector => page.locator(selector).first().tap();
    await tap('#top-bar [data-open-modal=settings]');
    const motion = '[data-toggle-reduced-motion]';
    const initial = await page.getAttribute(motion,'aria-pressed');
    await tap(motion);
    await page.waitForSelector(motion+'[aria-pressed="'+(initial==='false')+'"]');
    await tap(motion);
    await page.waitForSelector(motion+'[aria-pressed="'+initial+'"]');
    await tap('[data-open-modal=fieldManual]');
    await tap('[data-manual-step="1"]');
    await page.waitForSelector('[data-manual-step="2"]');
    await tap('[data-close-modal]');
    await page.waitForSelector('[data-sheet=settings]');
    await tap('[data-toggle-support]');
    await page.waitForSelector('[data-delete-account]');
    await tap('[data-close-modal]');
    assert.deepEqual(errors,[]);
    console.log('Secondary passed', width);
    await page.close();
  }
} finally { await browser.close(); }
