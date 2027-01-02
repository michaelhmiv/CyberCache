// Compare the Phase 0 capture format. Only the documented bag disclosures
// may move behind the toolbar. check-capacity verifies those controls live.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const [before,after] = process.argv.slice(2);
assert(before && after, 'Pass the original and candidate screens.json files');
const index = path => {
  const {records,errors,taps} = JSON.parse(readFileSync(path,'utf8'));
  assert.deepEqual(errors,[]);
  const views = new Map(records.map(r => [r.backend+'/'+r.id,
    new Set(r.controls.flatMap(control=>control.keys))]));
  assert.equal(views.size,records.length,'Duplicate screenshot ID');
  return {views,taps};
};
const old = index(before);
const current = index(after);
assert(old.views.size>=112 && old.taps.length>=22,'Incomplete reference capture');
const moved = new Set(['invRarity','invSlot','invElement','invMaker','invLock','saveInvPreset',
  'applyInvPreset','delInvPreset','salvageJunk','sellJunk','bulkRarity','bulkSalvage']);
const bags = new Set(['live/gear-inventory','live/bag-grid','live/bag-compare','live/bag-empty']);
for (const selector of old.taps) assert(current.taps.includes(selector),'Missing tap '+selector);
const missing = [];
for (const [id,keys] of old.views) {
  const candidate = current.views.get(id);
  assert(candidate,'Missing view '+id);
  for (const key of keys) {
    if (candidate.has(key)) continue;
    if (bags.has(id) && candidate.has('bagTools') && moved.has(key)) continue;
    missing.push(id+' '+key);
  }
}
assert.deepEqual(missing,[]);
console.log(old.views.size,'views compared. Run check-capacity.mjs to verify expanded tools.');
