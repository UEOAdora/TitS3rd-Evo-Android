import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join} from 'node:path';
import {directory,pair} from './dirdat.mjs';

function index(){
  const b=Buffer.alloc(88);
  b.write('LB DIR\x1a\0');b.writeBigUInt64LE(2n,8);
  b.write('/_______.___',16);b.write('ROOM    ._SN',52);
  b.writeUInt32LE(5,68);b.writeUInt32LE(16,76);b.writeUInt32LE(3,84);
  return b;
}
test('placeholder preserves ID, offsets use stored size, not reserved size',()=>{
  const rows=directory(index(),8);
  assert.equal(rows.length,1);
  const {id,name,size,offset,reserved}=rows[0];
  assert.deepEqual([id,name,size,offset,reserved],[1,'ROOM._SN',5,3,16]);
});
test('reject bad magic, truncated DIR, invalid count, out of range DAT',()=>{
  const b=index();
  assert.throws(()=>directory(b,7));assert.throws(()=>directory(b.subarray(0,87),8));
  b.writeBigUInt64LE(2n**63n,8);assert.throws(()=>directory(b,8));
  b[0]=0;assert.throws(()=>directory(b,8),/LB DIR/);
});
test('pair matching, missing DAT, actual data slice',t=>{
  const folder=fs.mkdtempSync('build/lb-'),dir=join(folder,'ED6_DT21.dir'),dat=join(folder,'ED6_DT21.DAT');
  t.after(()=>{for(const f of [dir,dat])if(fs.existsSync(f))fs.unlinkSync(f);fs.rmdirSync(folder);});
  fs.writeFileSync(dir,index());assert.throws(()=>pair(dir),/DAT/);
  fs.writeFileSync(dat,'---hello');
  const {rows}=pair(dir);
  assert.equal(fs.readFileSync(dat).toString('utf8',rows[0].offset,rows[0].offset+rows[0].size),'hello');
});
