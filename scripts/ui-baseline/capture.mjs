// Audit only. No production bootstrap, authentication, network or persisted state.
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { readFileSync as read, writeFileSync as write, mkdirSync, mkdtempSync, rmSync, cpSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';

const out = resolve(process.argv[2] || 'ui-evidence');
mkdirSync(out, {recursive:true});
const temp = mkdtempSync(join(tmpdir(),'cc-audit-'));
cpSync('wl/assets',join(temp,'assets'),{recursive:true});
cpSync('wl/index.html',join(temp,'index.html'));
const entry = read('wl/src/main.ts','utf8');
if (!entry.trimEnd().endsWith('void app.boot();')) throw Error('Check WL entry before instrumenting');
const probe = `
import { MockGameService as Fixture } from './api/mockService';
import { RESEARCH_COURSES as courses, CRAFT_RECIPES as recipes } from './data/catalog';
app.api = new Fixture();
app.isHydrating = false;
app.paused = true;
const state = app.api.getState();
const base = structuredClone({state,home:app.homeUi,gear:app.gearUi,market:app.marketUi,hunter:app.hunterUi});
app.bindEvents();
window.paint = ({tab,mode,ui,run,sheet,title,extra})=>{
 const reset=structuredClone(base);
 Object.assign(state,reset.state);
 state.account.started = !title;
 for (const t of ['home','gear','market','hunter']) app[t+'Ui']=reset[t];
 app.activeTab=tab||'home';
 Object.assign(app[app.activeTab+'Ui'],ui);
 Object.assign(state.run,run);
 if(mode) state.run.viewMode=mode;
 app.modalStack=[];
 app.tourStep=null;
 app.renderAll();
 app.renderTitleOverlay();
 if(sheet){
   const ids = {itemId:state.inventory[0].id,slot:'primary',stackId:state.stacks[0].id,
    listingId:state.market.listings[0]?.id,recipeId:recipes[0].id,courseId:courses[0].id,
    role:'pre',makerId:'ironwood',hunterId:'doc',proofIdx:0,handle:'@RustViper',logId:'log_2',
    focusStat:'dps',reason:'Fixture: account required',result:{opponentHandle:'@RustViper',won:true,rounds:6,
    creditPot:100,playerHpLeft:90,opponentHpLeft:0,log:['Fixture duel']}};
   app.pushModal({type:sheet,...ids,...extra});
 }
 for(const n of document.querySelectorAll('#main-content,.modal-body,.inv-scroll-viewport'))n.scrollTop=0;
};
app.lastRaf=performance.now();
requestAnimationFrame(t=>app.loop(t));
`;
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--disable-gpu']});
const errors=[], records=[], taps=[];
const words=s=>s.split(' ');
try {
 for(const backend of ['live','mock']){
  const bundle=await build({stdin:{contents:entry.replace('void app.boot();',()=>probe),resolveDir:resolve('wl/src'),loader:'ts'},bundle:true,write:false,target:'es2022',
   define:{__WL_BACKEND_MODE__:JSON.stringify(backend),__WL_CRAZYGAMES_BUILD__:'false',__WL_CRAZYGAMES_PHASE__:'"basic"'}});
  write(join(temp,'bundle.js'),bundle.outputFiles[0].contents);
  const p=await browser.newPage({viewport:{width:412,height:915},deviceScaleFactor:2,isMobile:true,hasTouch:true});
  p.on('pageerror',e=>errors.push(e.message));
  await p.route(/^https?:/,r=>r.abort());
  await p.addInitScript(()=>{let seed=3207;Math.random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);});
  await p.goto(pathToFileURL(join(temp,'index.html')).href);
  await p.waitForFunction(()=>window.paint!==undefined,null,{timeout:5000});
  const grab=async(id,cfg,selector)=>{
   try{
    await p.evaluate(c=>window.paint(c),cfg);
    await p.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())))});
    const root=cfg.sheet?'#modal-backdrop.open .modal-body':cfg.title?'#title-overlay:not(.hidden)':'#main-content';
    if(!await p.locator(selector||root).first().isVisible())throw Error('Missing '+(selector||root));
    const meta=await p.evaluate(root=>{
     const node=document.querySelector(root);
     if(!node||(!node.innerText.trim()&&!node.querySelector('input,textarea,select')))throw Error('No content');
     const container=root==='#main-content'?document.querySelector('#app-shell'):node.closest('#modal-sheet')||node;
     const controls=[...container.querySelectorAll('button,select,input,textarea,[role=button],[data-inspect],[data-open-modal],[data-open-stat],[data-inspect-listing],[data-open-slot-picker]')].filter(el=>el.getClientRects().length).map(el=>{
       const r=el.getBoundingClientRect();
       return {tag:el.localName,label:(el.getAttribute('aria-label')||el.title||el.placeholder||el.innerText||'').trim().slice(0,120),
        keys:Object.keys(el.dataset),disabled:el.matches(':disabled'),box:[r.x,r.y,r.width,r.height].map(Math.round)};
     });
     return {text:container.innerText,controls};
    },root);
    const file=backend+'-'+id+'.png';
    await p.screenshot({path:join(out,file),timeout:10000});
    records.push({file,backend,id,cfg,...meta});
    if(records.length%10===0)console.log(records.length,file);
   }catch(e){console.error(id,e.message);errors.push(id+' '+e.message)}
  };
  if(backend==='live'){
   await grab('entry',{title:true});
   for(const mode of words('roam boss endless extract craft')){
    for(const running of [false,true])await grab(mode+(running?'-active':'-idle'),{mode,run:{activeMode:mode,running,bossFightActive:running&&mode==="boss"}},'.seg-btn.active[data-view-mode='+mode+']');
   }
   await grab('roam-down',{run:{deathOverlaySec:15}});
   await grab('roam-log',{ui:{tickLogExpanded:true}});
   await grab('deep',{mode:'extract',run:{extractMethod:'deep'}});
   for(const craftCategory of words('Consumables Vehicle Refining Frames Relics Batch Standing Cosmetics Tint'))await grab('craft-'+craftCategory,{mode:'craft',ui:{craftCategory}});
   for(const [tab,group,attr,views] of [['gear','subView','gear-sub','loadout inventory garage belt'],['hunter','subView','hunter-sub','roster skills research rank standings collections wardrobe account'],['market','lane','market-lane','buy sell vendor repair shield rep']]){
    for(const k of words(views))await grab(tab+'-'+k,{tab,ui:{[group]:k}},'.seg-btn.active[data-'+attr+'='+k+']');
   }
   for(const [name,ui] of Object.entries({grid:{gridMode:true},compare:{compareMode:true},empty:{search:'no fixture match'}}))await grab('bag-'+name,{tab:'gear',ui:{subView:'inventory',...ui}});
   for(const [name,ui] of Object.entries({planner:{subView:'skills',plannerMode:true},races:{subView:'standings',standingsSub:'races'},proofs:{subView:'collections',collectionsSub:'proofs'}}))await grab(name,{tab:'hunter',ui});
   for(const sellKind of words('stack scrap core skin'))await grab('sell-'+sellKind,{tab:'market',ui:{lane:'sell',sellKind}});
   for(const sellSub of words('mine history'))await grab('sell-'+sellSub,{tab:'market',ui:{lane:'sell',sellSub}});
   await grab('market-error',{tab:'market',ui:{buyError:'Fixture offline'}});
   for(const kind of words('streak pinnedGoal buffs nextAction worldPulse secondaryWeapon sectorIntel idleCue'))await grab('info-'+kind,{sheet:'infoPill',extra:{kind}});
   for(const subView of ['pnl','forensics'])await grab('log-'+subView,{sheet:'activityLog',extra:{subView}});
  }else{
   for(const buySub of words('auctions wtb bundles'))await grab(buySub,{tab:'market',ui:{buySub}});
   await grab('bounties',{tab:'hunter',ui:{subView:'standings',standingsSub:'bounties'}});
   await grab('glitch',{tab:'hunter',ui:{subView:'collections',collectionsSub:'glitch'}});
  }
  const types=read('wl/src/ui/modals.ts','utf8').split('export type ModalSpec =')[1].split('export interface ModalHelpers')[0];
  for(const [,sheet] of types.matchAll(/type: '([\w]+)'/g)){
   if(sheet==='infoPill'||(['crew','arenaDuel','inspectExternal'].includes(sheet)!==(backend==='mock')))continue;
   await grab('sheet-'+sheet,{sheet});
  }
  if(backend==='live'){
   await p.evaluate(()=>window.paint({}));
   const tap=async(selector)=>{
    await p.locator(selector).first().tap({timeout:3000});
    await p.locator(selector+'.active').first().waitFor({timeout:2000});
    taps.push(selector);
   };
   for(const tab of ['gear','hunter','market','home']){
    try{
     await tap('#bottom-nav [data-go-tab='+tab+']');
     const attr=tab==='market'?'market-lane':tab+'-sub';
     for(const {cfg} of records.filter(r=>r.id.startsWith(tab+'-')&&r.id!=='market-error')){
      await tap('.seg-btn[data-'+attr+'='+(cfg.ui.subView||cfg.ui.lane)+']');
     }
    }catch(e){errors.push(tab+' tap '+e.message.slice(0,220));}
   }
  }
  await p.close();
 }
}finally{
 await browser.close();rmSync(temp,{recursive:true,force:true});
 write(join(out,'screens.json'),JSON.stringify({records,errors,taps},null,2));
 console.log(records.length,'frames',errors.length,'exceptions',errors.slice(0,8));
 if(errors.length)process.exitCode=1;
}
