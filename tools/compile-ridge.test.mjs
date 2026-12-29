import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {compile} from './compile-ridge.mjs';
const example=()=>JSON.parse(fs.readFileSync(new URL('../native/assets/game/ridge.json',import.meta.url),'utf8'));
test('scenario function IDs, branches and linked lines',()=>{
 const {story,messages}=compile(example());
 assert.match(story,/if 5 0 evo0_120/);
 assert.match(story,/call evo1/);
 assert.match(story,/wait 0.18/);
 assert.match(messages,/小满\t海风/);
});
test('reject unsupported opcode, missing module, invalid label and stale dialogue',()=>{
 for(const mutate of [
   lines=>lines[0].name='Missing',
   lines=>lines[4].args=[258],
   lines=>lines[0].args[1].label=106,
   lines=>lines[1].args=[55],
   lines=>lines[5].args=[0],
 ]){
   const data=example();mutate(data.functions[0].instructions);
   assert.throws(()=>compile(data),/function 0 @/);
 }
});
test('cross-module calls and parallel camera tasks retain the wait barrier',()=>{
 const data=example(),{story}=compile(data);
 assert.match(story,/call mod1fn0/);
 assert.match(story,/eval 6 3 v6 n1 \+/);
 assert.match(story,/unless mod1fn0_80 3 v6 n1 ==/);
 assert.match(story,/fork 128 mod1fn1[\s\S]+fork 129 mod1fn2[\s\S]+join 128[\s\S]+join 129/);
 data.modules[0].functions[1].instructions[0].name='TextTalk';
 assert.throws(()=>compile(data),/unsupported worker/);
});
test('invalid postfix expression fails before packaging',()=>{
 const data=example();
 data.modules[0].functions[0].instructions[1].args[0]=[{op:'bin',sym:'+'}];
 assert.throws(()=>compile(data),/function 0 @20 If/);
});
test('scenario state reads compile with distinct namespaces and bounded IDs',()=>{
 const data=example(),args=data.functions[0].instructions[0].args;
 args[0]=[{op:'attr',id:66},{op:'const',value:26},{op:'bin',sym:'=='}];
 assert.match(compile(data).story,/unless evo0_120 3 a66 n26 ==/);
 args[0]=[{op:'charAttr',charId:65535,attr:255},{op:'global',id:255},{op:'bin',sym:'!='}];
 assert.match(compile(data).story,/unless evo0_120 3 c16777215 g255 !=/);
 for(const atom of [{op:'attr',id:-1},{op:'global',id:256},{op:'charAttr',charId:65536,attr:0},{op:'charAttr',charId:4,attr:256},{op:'charAttr',charId:1.5,attr:0}]){
   args[0]=[atom];
   assert.throws(()=>compile(data),/function 0 @/);
 }
});
