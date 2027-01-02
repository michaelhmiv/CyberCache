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
    await tap('[data-open-modal=crackCache]');
    await page.waitForSelector('#cache-unlock-canvas');
    await tap('#crack-btn-key');
    const skipBtn = page.locator('button[data-skip-cache-anim]').first();
    if (await skipBtn.waitFor({ state: 'visible', timeout: 2000 }).then(() => true, () => false)) {
      await skipBtn.tap();
    }
    await page.waitForSelector('.prize-name');
    await tap('.cache-hero-pop [data-inspect]');
    await page.waitForSelector('.inspect-head');
    await tap('[data-close-modal]');
    await page.waitForSelector('.prize-name');
    await tap('[data-close-modal]');
    await tap('#top-bar [data-open-modal=settings]');
    await tap('[data-open-modal=dailyStreak]');
    await page.waitForSelector('.streak-day');
    assert.deepEqual(errors,[]);
    console.log('Rewards passed', width);
    await page.close();
  }
} finally { await browser.close(); }
