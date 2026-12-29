import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join} from 'node:path';
import {chapter} from './chapter-zero.mjs';
import {views} from './chapter-stage.mjs';

const base=process.env.BROOK_DISTRICT_ROOT||'../unpacked/data/data_3rd';
const db=join(process.env.BROOK_ASSETS||'build/readable-assets','battle-database.json');
test('episode zero main route includes both halves and stops at the garden',
 {skip:(!process.env.BROOK_DISTRICT_ROOT&&!fs.existsSync(base))||(!process.env.BROOK_ASSETS&&!fs.existsSync(db))},()=>{
 const rows=chapter(base,db);
 const group=type=>rows.filter(r=>r[3]===type);
 assert.deepEqual([...new Set(rows.map(r=>r[0]))],Array.from({length:27},(_,i)=>i+1));
 assert.deepEqual(group('fight').map(r=>r[5]),[117,118,119,120,121,122,116]);
 assert.deepEqual(group('fight').map(r=>Number(r[6])),[2658,3730,1896,2658,1896,3730,12800]);
 assert.equal(group('line').length,631);
 assert.equal(new Set(group('line').map(r=>r[7])).size,631);
 assert.equal(group('password')[0][5],1);
 assert.equal(group('search')[0][6].split('|').length,5);
 assert.equal(rows.at(-2)[7],'u7004:17');
 assert.equal(rows.at(-1)[3],'end');
 for(const [i,r] of rows.entries()){
   assert.ok(views[r[2]]);
   assert.ok(i===0||r[0]>=rows[i-1][0]);
   assert.equal(r.join('\t').split('\t').length,8);
   assert.doesNotMatch(r[6],/⟦|�|◆/);
 }
});
