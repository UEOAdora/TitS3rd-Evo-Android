import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import {join} from 'node:path';
import validator from 'gltf-validator';
import {zeiss} from './zeiss.mjs';
import {codes,district} from './district.mjs';

const root=join(process.env.BROOK_ASSETS||'build/readable-assets','test-scene/t3100');
const base=process.env.BROOK_DISTRICT_ROOT||'../unpacked/data/data_3rd';
test('Zeiss district links 18 paired doors and 23 residents across seven models',
 {skip:(!process.env.BROOK_ASSETS&&!fs.existsSync(root))||(!process.env.BROOK_DISTRICT_ROOT&&!fs.existsSync(base))},async t=>{
 const out=fs.mkdtempSync(join(os.tmpdir(),'brook-district-'));
 t.after(()=>fs.rmSync(out,{recursive:true,force:true}));
 zeiss(root,out,district(base));
 const rows=file=>fs.readFileSync(join(out,file),'utf8').trim().split('\n');
 const city=rows('ridge.story'),lines=rows('ridge.txt');
 assert.equal(rows('scenes.cfg').length,8);
 const doors=new Set(),actors=new Set();
 for(const [i,code] of codes.entries()){
   const map=rows(code+'.map'),story=rows(code+'.story');
   const {issues}=await validator.validateBytes(fs.readFileSync(join(out,code+'.glb')));
   assert.equal(issues.numErrors,0,code+' '+JSON.stringify(issues.messages.slice(0,2)));
   assert.ok(map.some(row=>row.startsWith('floor ')));
   for(const row of map){
     if(row.startsWith('route ')){
       const id=row.split(' ')[4].slice(4);
       assert.ok(!doors.has(id));
       doors.add(id);
       const start=city.indexOf(':route'+id);
       assert.ok(start>=0&&city[start+2].startsWith('land '+(i+3)+' '));
       for(const kind of ['back','home']){
         const j=story.indexOf(':'+kind+id);
         assert.ok(j>=0&&story[j+2].startsWith('land 2 '));
       }
     }
     if(row.startsWith('resident ')){
       const name=row.split(' ')[5];
       assert.ok(story.includes(':'+name));
       actors.add(name);
     }
   }
   for(const row of story)if(row.startsWith('say '))assert.ok(lines[Number(row.slice(4))-8]);
 }
 assert.equal(doors.size,18);
 assert.equal(actors.size,23);
});
