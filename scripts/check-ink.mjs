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
    page.setDefaultTimeout(5000);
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
      await page.waitForSelector(selector + '.active');
    }
    await page.waitForSelector('#stage-canvas');
    assert.deepEqual(errors, []);
    console.log(width, 'px passed');
    await page.close();
  }
} finally {
  await browser.close();
}
