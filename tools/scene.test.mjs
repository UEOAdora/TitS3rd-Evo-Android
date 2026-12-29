import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {scene} from './scene.mjs';

function fixture(){
  const b=Buffer.alloc(226);
  b.write('demo');b.write('测试',10);b.fill(255,32,64);
  [168,0,169,0,170,1,202,0,202,0,202,0,208,202,0,204,4]
    .forEach((v,i)=>b.writeUInt16LE(v,66+2*i));
  b.writeInt32LE(-50,100);b.writeInt32LE(250,178);
  b.writeUInt16LE(202,204);b.writeUInt16LE(203,206);
  b.write('@FileName\0Actor\0',208);
  return b;
}
test('scene tables, signed coordinates and two function ranges',()=>{
  const s=scene(fixture());
  assert.equal(s.map,'测试');
  assert.deepEqual(s.coordinates.entries,[[-50,0,0]]);
  assert.deepEqual(s.coordinates.npcs,[[0,0,250]]);
  assert.deepEqual(s.functions,[{start:202,end:203},{start:203,end:204}]);
});
test('reject overlapping tables, invalid entry and function pointers, truncated marker',()=>{
  for(const [k,v] of [[78,180],[66,150],[204,201],[206,205],[98,3],[90,216]]){
    const b=fixture(); b.writeUInt16LE(v,k); assert.throws(()=>scene(b));
  }
});
test('loose PC and Evo filenames match compressed PSARC output',t=>{
  fs.mkdirSync('build',{recursive:true});const root=fs.mkdtempSync('build/scene-');
  const dir=join(root,'scenario','2');
  fs.mkdirSync(dir,{recursive:true});
  const pc=join(root,'a._sn'), evo=join(dir,'b.bin'), arc=join(root,'demo.psarc');
  t.after(()=>{
    for(const f of [pc,evo,arc])if(fs.existsSync(f))fs.unlinkSync(f);
    for(const d of [dir,join(root,'scenario'),root])fs.rmdirSync(d);
  });
  const b=fixture(), name=Buffer.from('data_3rd/scenario/2/b.bin'), data=deflateSync(b);
  fs.writeFileSync(pc,b);fs.writeFileSync(evo,b);
  const h=Buffer.alloc(96);
  [0x50534152,65540,0x7a6c6962,96,30,2,65536,0].forEach((n,i)=>h.writeUInt32BE(n,4*i));
  h.writeUIntBE(name.length,52,5);h.writeUIntBE(96,57,5);
  createHash('md5').update(name).digest().copy(h,62);
  h.writeUInt32BE(1,78);h.writeUIntBE(b.length,82,5);h.writeUIntBE(96+name.length,87,5);
  h.writeUInt16BE(name.length,92);h.writeUInt16BE(data.length,94);
  fs.writeFileSync(arc,Buffer.concat([h,name,data]));
  const r=spawnSync(process.execPath,['tools/scene.mjs',root,arc],{encoding:'utf8'});
  assert.equal(r.status,0,r.stderr);
  const rows=r.stdout.trim().split('\n').map(l=>JSON.parse(l));
  assert.deepEqual(rows.filter(x=>x.candidates).map(x=>x.candidates),[2,1]);
  assert.deepEqual(rows.filter(x=>x.map).map(({source,...s})=>s),Array(3).fill(scene(b)));
});

