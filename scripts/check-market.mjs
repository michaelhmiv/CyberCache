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
    await tap('#bottom-nav [data-go-tab=market]');
    const switchTo = async (key,value) => {
      const selector = '.seg-btn[data-'+key+'='+value+']';
      await tap(selector);
      await page.waitForSelector(selector+'.active');
    };
    for (const sub of ['auctions','wtb','bundles','all']) await switchTo('buy-sub',sub);
    await switchTo('market-lane','sell');
    for (const sub of ['mine','history','list']) await switchTo('sell-sub',sub);
    await switchTo('market-lane','vendor');
    await page.waitForSelector('.shop-sign');
    await page.waitForSelector('.trading-post .supply-art');
    for (const lane of ['repair','shield','rep','buy']) await switchTo('market-lane',lane);
    assert.deepEqual(errors,[]);
    console.log('Market passed', width);
    await page.close();
  }
} finally { await browser.close(); }
