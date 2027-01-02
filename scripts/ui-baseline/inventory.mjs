// Run from the repository root. Only --write updates the reviewed index.
import ts from 'typescript';
import {readFileSync,writeFileSync,mkdirSync,readdirSync} from 'node:fs';
import {join,basename} from 'node:path';
const [mode,out='ui-evidence']=process.argv.slice(2);
if(!['--check','--write'].includes(mode))throw Error('Use --check or --write [output directory]');
const read=p=>readFileSync(p,'utf8').replaceAll('\r\n','\n');
const main=read('wl/src/main.ts');
const keys=new Map();
function key(k){
 if(!keys.has(k))keys.set(k,{click:false,sites:new Set(),handlers:new Set()});
 return keys.get(k);
}
const actions=main.match(/const ACTION_DATASET_KEYS = new Set\(\[([\s\S]+?)\]\)/)[1];
for(const [,k] of actions.matchAll(/'([\w]+)'/g))key(k).click=true;
const rows=[['file','line','scope','kind','key','expression or source']];
const files=['wl/index.html','wl/src/main.ts','wl/src/data/featureFlags.ts',...readdirSync('wl/src/ui',{recursive:true}).filter(f=>f.endsWith('.ts')).sort().map(f=>'wl/src/ui/'+f.replaceAll('\\','/'))];
for(const file of files){
 const src=read(file), lines=src.split('\n');
 const tree=ts.createSourceFile(file,src,ts.ScriptTarget.Latest,true);
 const pos=n=>tree.getLineAndCharacterOfPosition(n.getStart(tree)).line+1;
 const scopes=new Map();
 function visit(n,scope){
  if(ts.isFunctionLike(n)||ts.isClassDeclaration(n))scope=n.name?.getText(tree)||scope;
  if(ts.isVariableDeclaration(n)&&n.initializer&&ts.isArrowFunction(n.initializer))scope=n.name.getText(tree);
  if(ts.isCaseClause(n))scope+=' / '+n.expression.getText(tree);
  const line=pos(n);
  scopes.set(line,scope);
  const add=(kind,k,expr)=>rows.push([file,line,scope,kind,k,expr.getText(tree).slice(0,450)]);
  if(ts.isIfStatement(n)||ts.isConditionalExpression(n)){
   add('condition','',ts.isIfStatement(n)?n.expression:n.condition);
   if(ts.isIfStatement(n)&&file==='wl/src/main.ts'){
    for(const [,k] of n.expression.getText(tree).matchAll(/\bd\.(\w+)/g)){
     key(k).handlers.add(line);
     add('branch',k,n.thenStatement);
    }
   }
  }
  if(ts.isTemplateSpan(n))add('render expression','',n.expression);
  if(ts.isCallExpression(n)&&/addEventListener|requestAnimationFrame|this\.api\.|pushModal|\.animate$/.test(n.expression.getText(tree)))add('call',n.expression.getText(tree),n);
  if(ts.isPropertyAccessExpression(n)&&!ts.isPropertyAccessExpression(n.parent)&&/^(state|stats|run|ui|item|FEATURE_FLAGS|this\.\w+Ui)\b/.test(n.getText(tree)))add('read',n.getText(tree).split('.')[0],n);
  ts.forEachChild(n,c=>visit(c,scope));
 }
 if(file.endsWith('.ts'))visit(tree,'module');
 lines.forEach((s,i)=>{
  for(const [,raw] of s.matchAll(/\bdata-([a-z][\w-]*)=/g)){
   const k=raw.replace(/-([a-z])/g,(_,x)=>x.toUpperCase());
   key(k).sites.add(basename(file).split('.')[0]+':'+(i+1));
   rows.push([file,i+1,scopes.get(i+1)||'', 'attribute',k,s.trim()]);
  }
  if(/@keyframes|animation:|transition:/.test(s))rows.push([file,i+1,'','motion','',s.trim()]);
 });
}
mkdirSync(out,{recursive:true});
const tsv=rows.map(row=>row.map(v=>String(v).replace(/\s+/g,' ').replace(/^[=+@-]/,"'$&")).join('\t')).join('\n')+'\n';
writeFileSync(join(out,'source.tsv'),tsv);
const doc=['# WL control index','','Generated from WL source. Each row is a review item. All redesign and behavior checks start pending. Numbers refer to source lines at the audited revision.','',
'Click means registered for delegated clicks. Sites include selectors and metadata. Branches are conditions reading d in main.ts and may also read companion values. A dash calls for manual classification, including input events, gestures, dynamic keys and direct listeners. See source.tsv for context.','',
'| Dataset key | Click | Sites | Branches |','|---|---|---|---|'];
for(const k of [...keys.keys()].sort()){
 const {click,sites,handlers}=keys.get(k);
 doc.push('| '+[k,click?'yes':'—',[...sites].join(', ')||'—',[...handlers].join(', ')||'—'].join(' | ')+' |');
}
const path='docs/ui-baseline/controls.md',next=doc.join('\n')+'\n';
if(mode==='--write')writeFileSync(path,next);
else if(next!==read(path))throw Error('Control index drift. Review changed sites and branches before refreshing.');
console.log(keys.size,'dataset keys,',rows.length-1,'source references');
