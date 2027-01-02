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
    await tap('#bottom-nav [data-go-tab=hunter]');
    const view = async name => {
      const selector = '.seg-btn[data-hunter-sub='+name+']';
      await tap(selector);
      await page.waitForSelector(selector+'.active');
    };
    await view('roster');
    await tap('.hunter-pick-card [data-hunter-sub=skills]');
    await page.waitForSelector('.selected-detail');
    await page.locator('[data-select-skill-node]').nth(1).tap();
    assert.equal(await page.locator('.selected-detail').count(),1);
    await tap('[data-toggle-planner]');
    await page.waitForSelector('[data-reset-planner]');
    await tap('[data-toggle-planner]');
    for (const name of ['research','rank','standings','collections','wardrobe','account']) await view(name);
    assert.deepEqual(errors,[]);
    console.log('Hunter passed', width);
    await page.close();
  }
} finally { await browser.close(); }
