import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import {join} from 'node:path';
import {zeiss} from './zeiss.mjs';

const root=join(process.env.BROOK_ASSETS||'build/readable-assets','test-scene/t3100');
test('Zeiss preview preserves source, corrects axes and links the six residents and plaque',
 {skip:!process.env.BROOK_ASSETS&&!fs.existsSync(root)},t=>{
 const out=fs.mkdtempSync(join(os.tmpdir(),'brook-zeiss-'));
 t.after(()=>fs.rmSync(out,{recursive:true,force:true}));
 const original=fs.readFileSync(join(root,'map/t3100_visual.glb'));
 zeiss(root,out);
 const model=fs.readFileSync(join(out,'ridge.glb'));
 assert.deepEqual(fs.readFileSync(join(root,'map/t3100_visual.glb')),original);
 const end=20+model.readUInt32LE(12);
 assert.deepEqual(model.subarray(end),original.subarray(end));
 assert.equal(JSON.parse(model.subarray(20,end)).nodes[0].matrix,undefined);
 const rows=file=>fs.readFileSync(join(out,file),'utf8').trim().split('\n');
 const map=rows('ridge.map'),story=rows('ridge.story'),lines=rows('ridge.txt');
 for(const [kind,count] of Object.entries({floor:308,wall:703,resident:6,inspect:1,route:18,gate:2,prop:25}))
   assert.equal(map.filter(x=>x.startsWith(kind+' ')).length,count);
 for(const row of map.filter(x=>/^(resident|inspect) /.test(x)))
   assert.ok(story.includes(':'+row.split(' ')[5]));
 assert.equal(lines.length,61);
 for(const row of map.filter(x=>/^(gate|route) /.test(x)))assert.ok(story.includes(':'+row.split(' ').at(-1)));
 assert.equal(rows('props.list').length,17);
 for(const file of rows('props.list')){
   const b=fs.readFileSync(join(out,file));
   assert.equal(JSON.parse(b.subarray(20,20+b.readUInt32LE(12))).nodes[0].matrix,undefined);
 }
 assert.deepEqual(map.filter(x=>x.startsWith('prop t31esc00')).map(x=>x.split(' ').at(-1)),['1','-1']);
 assert.equal(story.filter(x=>x==='set 9 1').length,2);
 assert.deepEqual(story.filter(x=>x.startsWith('say ')),lines.map((_,i)=>'say '+(i+8)));
 const atlas=rows('atlas.plan');
 assert.equal(atlas.length,70);
 for(const row of atlas)assert.ok(fs.statSync(join(out,'frames',row.split(' ')[0])).size>0);
});
