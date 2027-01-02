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
    const view = async name => {
      await tap('.gear-tabs [data-gear-sub='+name+']');
      await page.waitForSelector('.gear-tabs [data-gear-sub='+name+'].active');
    };
    await view('inventory');
    await tap('[data-bag-tools]');
    await page.waitForSelector('.bag-options');
    await tap('[data-bag-tools]');
    await page.fill('[data-inv-search]', 'no matching fixture');
    await tap('#inv-scroll-viewport [data-reset-inv-filters]');
    await page.waitForSelector('.bag-window .item-row');
    await tap('[data-toggle-grid]');
    await page.waitForSelector('.bag-window .grid-2');
    await tap('[data-toggle-grid]');
    const spare = '.bag-window .item-row:not(:has(.tag.green))';
    for (const [action, before, after] of [['lock','Lock','Unlock'],['junk','Tag Junk','Unmark Junk']]) {
      const attr = 'data-'+action+'-item';
      const id = await page.locator(spare+':has([title="Lock"])'+' ['+attr+'][title="'+before+'"]').first().getAttribute(attr);
      const button = '['+attr+'="'+id+'"]';
      await tap(button);
      await page.waitForSelector(button+'[title="'+after+'"]');
      await tap(button);
      await page.waitForSelector(button+'[title="'+before+'"]');
    }
    await tap('.bag-window [data-quick-compare]');
    await page.waitForSelector('.bag-comparison');
    await tap('.bag-comparison [data-toggle-compare]');
    await view('garage');
    await page.waitForSelector('.garage');
    await view('belt');
    assert.equal(await page.locator('.belt-loadout button').count(),3);
    assert.deepEqual(errors,[]);
    console.log('Gear passed', width);
    await page.close();
  }
} finally { await browser.close(); }
