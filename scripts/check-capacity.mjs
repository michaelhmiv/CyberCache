// Exercise the real WL rendering path without booting a session or writing a fixture into dist.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, cpSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';

const entry = readFileSync('wl/src/main.ts','utf8');
assert(entry.trimEnd().endsWith('void app.boot();'));
const fixture = `
import { MockGameService as Fixture } from './api/mockService';
app.api = new Fixture();
app.paused = true;
app.isHydrating = false;
const state = app.api.getState();
state.account.started = true;
const item = state.inventory[0];
state.inventory = Array.from({length:2000}, (_,i) => ({
  ...item, id:'it'+i, name:'Test gun '+i, stats:{...item.stats,power:2000-i}
}));
app.activeTab = 'gear';
app.bindEvents();
window.paint = (gridMode, toolsOpen) => {
  Object.assign(app.gearUi, {
    subView:'inventory', gridMode, toolsOpen, sortBy:'power', invScrollTop:0,
    compareMode:toolsOpen, compareIds:toolsOpen ? ['it0','it1'] : []
  });
  app.renderAll();
};
`;
const browser = await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
const dir = mkdtempSync(join(tmpdir(),'wl-capacity-'));
try {
  cpSync('wl/assets',join(dir,'assets'),{recursive:true});
  cpSync('wl/index.html',join(dir,'index.html'));
  for (const backend of ['live','mock']) {
    const bundle = await build({
      stdin:{contents:entry.replace(/void app\.boot\(\);\s*$/,()=>fixture),resolveDir:resolve('wl/src'),loader:'ts'},
      bundle:true,write:false,target:'es2022',
      define:{__WL_BACKEND_MODE__:JSON.stringify(backend),__WL_CRAZYGAMES_BUILD__:'false',__WL_CRAZYGAMES_PHASE__:'"basic"'}
    });
    writeFileSync(join(dir,'bundle.js'),bundle.outputFiles[0].contents);
    const page = await browser.newPage({isMobile:true,hasTouch:true});
    const errors = [];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route(/^https?:/,r=>r.abort());
    await page.goto(pathToFileURL(join(dir,'index.html')).href);
    for (const width of [320,412]) {
      await page.setViewportSize({width,height:width===320?640:915});
      for (const grid of [true,false]) {
        for (const tools of [true,false]) {
          await page.evaluate(([grid,tools])=>window.paint(grid,tools),[grid,tools]);
          if (tools) {
            for (const key of ['inv-rarity','inv-slot','inv-element','inv-maker','inv-lock','save-inv-preset',
              'apply-inv-preset','del-inv-preset','salvage-junk','sell-junk','bulk-rarity','bulk-salvage']) {
              assert(await page.locator('.bag-options [data-'+key+']').first().isVisible(), key);
            }
          }
          const viewport = await page.locator('#inv-scroll-viewport').elementHandle();
          for (const [end,id] of [[true,'it1999'],[false,'it0']]) {
            await viewport.evaluate((v,end)=>{v.scrollTop=end?v.scrollHeight:0},end);
            await page.waitForSelector('[data-swipe-item="'+id+'"]',{timeout:5000});
            assert(await viewport.evaluate(v=>v.isConnected && v.clientHeight>=135));
            assert(await page.locator('.bag-window .item-row').count()<50);
          }
        }
      }
    }
    assert.deepEqual(errors,[]);
    console.log(backend,'capacity passed');
    await page.close();
  }
} finally {
  await browser.close();
  rmSync(dir,{recursive:true,force:true});
}
