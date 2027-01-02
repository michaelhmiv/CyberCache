// Run after VITE_BACKEND_MODE=mock npm run build. Uses a fresh offline browser.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
try {
  for (const width of [320, 360, 412, 1024]) {
    const page = await browser.newPage({
      viewport: { width, height: width === 412 ? 915 : 800 },
      isMobile: width < 1024, hasTouch: true, deviceScaleFactor: 2,
      reducedMotion: width === 360 ? 'reduce' : 'no-preference',
    });
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    await page.route(/^https?:/, route => route.abort());
    page.setDefaultTimeout(12000);
    await page.goto(pathToFileURL(resolve('dist/index.html')).href);
    await page.waitForSelector('#stage-canvas');
    await page.evaluate(() => document.fonts.ready);
    const plates = page.locator('.nav-btn, .seg-btn[data-view-mode]');
    assert.equal(await plates.count(), 9);
    const failures = await plates.evaluateAll(buttons => buttons.flatMap(b => {
      const svg = b.querySelector('svg.ink-glyph');
      const box = b.getBoundingClientRect();
      const face = getComputedStyle(b);
      const issue = svg?.querySelectorAll('path').length !== 3 ||
        !face.fontFamily.includes('Barlow Condensed') ||
        !document.fonts.check('italic 900 17px "Barlow Condensed"') ||
        box.height < 44 || box.width < 44 || b.scrollWidth > b.clientWidth + 1 ||
        b.scrollHeight > b.clientHeight + 1 || !b.innerText.trim();
      return issue ? [b.outerHTML.slice(0, 120)] : [];
    }));
    assert.deepEqual(failures, [], 'Check glyphs and button bounds at ' + width);
    for (const id of ['gear', 'market', 'hunter', 'home']) {
      const selector = '#bottom-nav [data-go-tab="' + id + '"]';
      await page.locator(selector).tap();
      await page.waitForSelector(selector + '.active[aria-current="page"]');
      assert.equal(await page.locator('#top-bar .veh-chip').count(), id === 'home' ? 1 : 0);
      assert.equal(await page.locator('#top-bar .xp-mini-track, #top-bar .xp-home-track').count(), 1);
    }
    await page.waitForSelector('#stage-canvas');
    const wallet = page.locator('#top-bar .res-row');
    assert.equal(await wallet.locator('.res-chip').count(), 5);
    assert.equal(await page.locator('#bottom-nav [aria-current=page]').count(), 1);
    // Force a long wallet at every size and ensure re-rendering keeps the scroll offset.
    await page.addStyleTag({ content: '#top-bar .res-row .res-chip { min-width: 230px; }' });
    const left = await page.evaluate(() => {
      const current = document.querySelector('#top-bar .res-row');
      current.scrollLeft = 55;
      return current.scrollLeft;
    });
    assert.equal(left, 55);
    const mute = page.locator('#top-bar [data-toggle-mute]');
    const original = await mute.getAttribute('aria-label');
    await mute.tap();
    await page.waitForFunction(label =>
      document.querySelector('#top-bar [data-toggle-mute]').getAttribute('aria-label') !== label, original);
    assert.equal(await page.evaluate(() => document.querySelector('#top-bar .res-row').scrollLeft), left);
    await mute.tap();
    for (const name of ['settings', 'milestones', 'offlineRecap']) {
      await page.locator('#top-bar [data-open-modal="' + name + '"]').first().tap();
      await page.waitForSelector('#modal-backdrop.open');
      assert.equal(await page.locator('#bottom-nav[inert]').count(), 1);
      const body = page.locator('#modal-sheet .modal-body');
      await body.evaluate(el => el.scrollTop = el.scrollHeight);
      const close = page.locator('#modal-sheet .modal-head [data-close-modal]');
      await page.waitForFunction(() => {
        const box = document.querySelector("#modal-sheet .modal-head [data-close-modal]")?.getBoundingClientRect();
        return box && box.width > 0 && box.top >= 0 && box.right <= window.innerWidth;
      });
      await close.tap();
      await page.waitForSelector('#modal-backdrop.open', {state: 'hidden'});
      assert.equal(await page.locator('#bottom-nav[inert]').count(), 0);
    }
    const fits = await page.evaluate(() => {
      const drop = document.querySelector('#legendary-drop-host');
      const host = document.querySelector('#toast-host');
      const card = document.createElement('div');
      card.style.height = '150px';
      drop.append(card);
      const toast = document.createElement('div');
      toast.className = 'toast';
      toast.textContent = 'Layout test';
      host.append(toast);
      const rail = document.querySelector('#bottom-nav').getBoundingClientRect();
      const rect = drop.getBoundingClientRect();
      return toast.getBoundingClientRect().bottom <= rect.top &&
        (rect.bottom <= rail.top || rect.left >= rail.right);
    });
    assert.ok(fits, 'Notices must clear one another and the navigation rail');
    assert.deepEqual(errors, []);
    console.log(width, 'px passed');
    await page.close();
  }
} finally {
  await browser.close();
}
