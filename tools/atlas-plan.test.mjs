import {test} from 'node:test';
import assert from 'node:assert/strict';
import {plan} from './atlas-plan.mjs';
const manifest={frames:[{index:48,file:'frame_048.png',width:48,height:56,offset:[-3,4],scale:[1.25,1.5]},
 {index:2,file:'frame_002.png',width:32,height:32}]};
const clips=Object.fromEntries(['idle','walk','run'].map(k=>[k,Array.from({length:8},()=>[{index:2,ms:110},{index:48,ms:75,anchor:[.4,.75]}])]));
test('sparse ITC indices, frame timings, anchors and offsets survive atlas layout',()=>{
 const {layout,timing}=plan(manifest,clips);
 assert.match(layout,/frame_048.png 0 0 1 1 48 56/);
 assert.match(timing,/2 7 48 75 1 1 48 56 -3 4 1.25 1.5 0.4 0.75/);
 assert.equal(timing.trim().split('\n').length,48);
});
test('bad frame references and over-budget sprites fail before packaging',()=>{
 assert.throws(()=>plan({frames:[manifest.frames[0]]},clips),/clip frame/);
 assert.throws(()=>plan({frames:[{...manifest.frames[0],width:1025}]},clips),/frame bounds/);
 assert.throws(()=>plan({frames:[{...manifest.frames[0],file:'../out.png'}]},clips),/frame ID/);
});
