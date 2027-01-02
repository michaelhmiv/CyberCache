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
    const view = async mode => {
      await tap('.seg-btn[data-view-mode="' + mode + '"]');
      await page.waitForSelector('.activity-' + mode);
      const overflow = await page.evaluate(() => {
        const root = document.querySelector('.activity');
        const limit = root.getBoundingClientRect().right;
        return [...root.querySelectorAll('button, input')].filter(button =>
          !button.closest('.ico-strip, [data-scroll-key="home-craft-cats"]') &&
          (button.getBoundingClientRect().right > limit + 1 || button.scrollWidth > button.clientWidth + 2)
        ).map(button => button.outerHTML.slice(0, 105));
      });
      assert.deepEqual(overflow, [], mode + ' at ' + width);
    };
    const sheet = async selector => {
      await tap(selector);
      await page.waitForSelector('#modal-backdrop.open .modal-title');
      await tap('.modal-head [data-close-modal]');
      await page.waitForSelector('#modal-backdrop.open', {state:'hidden'});
    };
    await sheet('.sector [data-open-modal="areaPicker"]');
    await view('boss');
    await sheet('.activity [data-open-modal="bossSelector"]');
    await tap('.boss-intel summary');
    await tap('[data-set-risk="Greedy"]');
    await page.waitForSelector('[data-set-risk="Greedy"][aria-pressed="true"]');
    await page.waitForSelector('.boss-intel[open] .collapse-body');
    await view('endless');
    await page.waitForSelector('[data-set-risk="Greedy"][aria-pressed="true"]');
    await tap('[data-set-risk="Balanced"]');
    assert.equal(await page.locator('.escrow-outcomes .payout').count(), 2);
    await view('extract');
    const other = await page.locator('.site-choice[aria-pressed=false]').first().getAttribute('data-extract-site');
    await tap('[data-extract-site="' + other + '"]');
    await page.waitForSelector('[data-extract-site="' + other + '"][aria-pressed=true]');
    await tap('[data-extract-method=deep]');
    await page.waitForSelector('#toast-host .red');
    await page.waitForSelector('[data-extract-method=surface][aria-pressed=true]');
    await view('craft');
    const recipes = page.locator('.craft-recipe-card');
    const firstPage = await recipes.count();
    await tap('[data-expand-recipes]');
    await page.waitForFunction(n => document.querySelectorAll('.craft-recipe-card').length > n, firstPage);
    const total = await recipes.count();
    await tap('[data-craft-qty="3"]');
    await page.waitForSelector('[data-craft-qty="3"][aria-pressed=true]');
    await tap('.seg-btn[data-craft-cat=Consumables]');
    await page.waitForSelector('.seg-btn.active[data-craft-cat=Consumables]');
    await sheet('button[data-inspect-recipe].btn');
    await tap('[data-craft-only]');
    await page.locator('[data-craft-search]').fill('no such blueprint');
    await tap('[data-reset-filters]');
    await page.waitForFunction(n => document.querySelectorAll('.craft-recipe-card').length === n, total);
    assert.equal(await page.locator('[data-craft-search]').inputValue(), '');
    assert.equal(await page.locator('[data-craft-only]').isChecked(), false);
    assert.deepEqual(errors, []);
    console.log(width, 'px passed.', firstPage, 'to', total, 'blueprints.');
    await page.close();
  }
} finally {
  await browser.close();
}
