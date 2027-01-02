import { readFileSync as read,writeFileSync as write,existsSync } from 'node:fs';
import { join } from 'node:path';
const out=process.argv[2]||'ui-evidence';
const {records,errors,taps}=JSON.parse(read(join(out,'screens.json'),'utf8'));
if(errors.length||taps.length!==22)throw Error('Capture or navigation incomplete');
const types=read('wl/src/ui/modals.ts','utf8').split('export type ModalSpec =')[1].split('export interface ModalHelpers')[0];
for(const [,name] of types.matchAll(/type: '([\w]+)'/g)){
 if(!records.some(r=>r.cfg.sheet===name))throw Error('Uncovered sheet '+name);
}
const index=read('docs/ui-baseline/controls.md','utf8');
const rows=['# Phone baseline','','Every row was rendered directly at 412 × 915 using local data. The flag column indicates build configuration only. Tapped means the matching navigation selection also passed independently. Redesign and end-to-end verification are pending for every row.','','| Capture ID | Flags | Selection | Redesign | Verified |','|---|---|---|---|---|'];
for(const r of records){
 if(!existsSync(join(out,r.file)))throw Error(r.file);
 for(const k of new Set(r.controls.flatMap(c=>c.keys)))if(!index.includes('| '+k+' |'))throw Error('Unindexed control '+k);
 const selected=taps.some(t=>t.startsWith('.seg-btn')&&r.id===t.match(/data-(\w+)-/)[1]+'-'+t.split('=')[1].split(']')[0]);
 rows.push('| '+r.id+' | '+r.backend+' | '+(selected?'Tapped':'Fixture')+' | Pending | Pending |');
}
const path='docs/ui-baseline/screens.md';
if(process.argv.includes('--init')&&!existsSync(path))write(path,rows.join('\n')+'\n');
const ids=read(path,'utf8').split('\n').filter(l=>/^\| .* \| (live|mock) \|/.test(l)).map(l=>l.split(' | ').slice(0,2).join(' | '));
if(JSON.stringify(ids)!==JSON.stringify(rows.slice(6).map(l=>l.split(' | ').slice(0,2).join(' | '))))throw Error('Screen inventory changed. Review the checklist.');
write(join(out,'index.html'),`<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width, initial-scale=1">
<title>CyberCache • UI inventory</title><style>
*{box-sizing:border-box}body{margin:auto;background:#161614;color:#f4ebdb;font:16px system-ui;max-width:1480px;padding:2vw}
header{position:sticky;top:0;background:#161614;padding:10px 0;border-bottom:1px solid #696452}
input,select{background:#292824;border:1px solid #857f70;color:inherit;padding:10px;max-width:100%;font:inherit}
main{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(290px,100%),1fr));gap:20px}
img{width:100%;height:auto}h2,a,summary,b{color:#ffc657}h2{font-size:17px}summary{cursor:pointer}pre{white-space:pre-wrap;overflow-wrap:anywhere}article{min-width:0}
</style><h1>CyberCache / Phase 0</h1>
<p>Local data • 412 × 915 • 2× • First viewport only. Flags describe the build. Direct renders include states players may never reach. Select a screenshot to enlarge it.</p>
<a href="source.tsv">Source references</a> · <a href="screens.json">Control bounds and tap log</a>
<header><input type=search placeholder="Find a view, stat or control" aria-label="Search inventory"> <select aria-label="Build flags"><option value="">All flags</option><option>live</option><option>mock</option></select> <b></b></header><main></main>
<script>
const data=${JSON.stringify(records).replaceAll('<','\\u003c')};
const el=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
const q=document.querySelector('input'),f=document.querySelector('select'),grid=document.querySelector('main');
function update(){
 grid.replaceChildren();
 for(const r of data){
  if(f.value&&f.value!==r.backend)continue;
  const body=r.text+'\\n\\n'+r.controls.map(c=>[c.disabled?'Disabled':'',c.label,c.keys.join(' ')].join(' ')).join('\\n');
  if(!(r.id+' '+body).toLowerCase().includes(q.value.toLowerCase()))continue;
  const card=el('article',''),link=el('a',''),details=el('details','');
  link.href=r.file;
  link.append(Object.assign(new Image(),{src:r.file,alt:r.id,loading:'lazy',width:824,height:1830}));
  details.append(el('summary','Text and controls'),el('pre',body));
  card.append(el('h2',r.id+' / '+r.backend),link,details);grid.append(card);
 }
 document.querySelector('b').textContent=grid.childElementCount+' views';
}
q.oninput=f.onchange=update;update();
</script>`);
