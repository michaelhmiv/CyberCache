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
    await tap('#bottom-nav [data-go-tab=gear]');
    await tap('.featured-gun');
    await page.waitForSelector('.inspect-stats');
    await tap('.inspect-head [data-showcase-fire]');
    await page.waitForSelector('.weapon-showcase-canvas');
    await tap('[data-close-modal]');
    await tap('#bottom-nav [data-go-tab=market]');
    await tap('[data-inspect-listing]');
    await page.waitForSelector('#modal-backdrop.open');
    await tap('[data-close-modal]');
    assert.deepEqual(errors, []);
    console.log('Inspection passed',width);
    await page.close();
  }
} finally { await browser.close(); }
