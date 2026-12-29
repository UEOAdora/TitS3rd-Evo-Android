import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodeVpa,inspectMeshes,objLines} from './it3-obj.mjs';
function u(...values){
  const b=Buffer.alloc(values.length*4);
  values.forEach((n,i)=>b.writeUInt32LE(n,i*4));
  return b;
}
const cat=(...a)=>Buffer.concat(a);
function stream(d,literal=false){
  const data=literal?cat(Buffer.from([0,d.length]),d):d;
  return cat(u(0x80000001,1,data.length+12,0,d.length,data.length+4,d.length,literal?8:0),data);
}
function part(kind,last=2){
  const h=Buffer.alloc(116),v=Buffer.alloc(120),i=Buffer.from([0,0,1,0,last,0]);
  const shift=kind==='VPA8'?0:4;
  h.writeUInt32LE(3,0);h.writeUInt32LE(5,20+shift);h.writeUInt32LE(3,28+shift);
  v.writeFloatLE(1,40);v.writeFloatLE(1,52);v.writeFloatLE(2,84);v.writeFloatLE(.25,96);
  return shift?cat(u(1,120),h,stream(v),u(12,3),stream(i)):
    cat(u(1,120,12),stream(h),stream(v,true),stream(u(0,3,0)),stream(i));
}
const chunk=(k,d)=>cat(Buffer.from(k),u(d.length),d);
test('IT3 local OBJ across two nodes, UV flip and index base',()=>{
  const node=(name,k)=>chunk('INFO',cat(Buffer.from(name),Buffer.alloc(140-name.length)));
  const {groups}=inspectMeshes(cat(node('one'),chunk('VPA7',part('VPA7')),node('two'),chunk('VPA8',part('VPA8'))));
  assert.deepEqual(groups.map(g=>[g.node,g.material]),[[0,5],[1,5]]);
  const text=[...objLines(groups)].join('');
  assert.match(text,/v 0 2 0\nvt 0 0.75\nf 1\/1 2\/2 3\/3/);
  assert.match(text,/f 4\/4 5\/5 6\/6/);
});
for(const k of ['VPA7','VPA8'])test(k+' rejects invalid geometry',()=>{
  assert.throws(()=>decodeVpa(k,part(k,3)),/index out of range/);
  assert.throws(()=>decodeVpa(k,part(k).subarray(0,-1)));
  assert.throws(()=>decodeVpa(k,cat(part(k),u(0))),/trailing/);
});
