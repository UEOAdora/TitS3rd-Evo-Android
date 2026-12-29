import {test} from 'node:test';
import assert from 'node:assert/strict';
import {lantern,scenario} from './build-fixture.mjs';
import {inspectMeshes} from './it3-obj.mjs';
import {bake,script,timing} from './bridge.mjs';

test('hierarchy affects world vertices, material partitions preserved',()=>{
  const mesh=inspectMeshes(lantern()),result=bake(mesh);
  assert.equal(result.triangles,64);
  assert.ok(Math.abs(result.bounds.max[1]-2.87)<.00001);
  assert.equal(result.obj.match(/^usemtl /gm).length,5);
  mesh.scene.nodes[1].children.push('Foot');
  assert.throws(()=>bake(mesh),/cycle/);
});
test('function boundaries and explicit translation of supported operations',()=>{
  const f=script(scenario()).functions;
  assert.deepEqual(f.map(timing),['wait 0.18\nfade 1 0.38','fade 0 0.4']);
  for(const [byte,reason] of [[91,'dialogue layout unverified'],[109,'truncated'],[255,'unknown']]){
    const b=scenario();b[100]=byte;
    const [first,last]=script(b).functions;
    assert.equal(first.stop.reason,reason);
    assert.throws(()=>timing(first));
    assert.equal(timing(last),'fade 0 0.4');
  }
});
test('unresolved jumps remain in report',()=>{
  const b=scenario();b[100]=3;b.writeUInt16LE(101,101);
  assert.equal(script(b).functions[0].unresolved.length,1);
});
import {names} from './name-table.mjs';
test('two name lists, terminators, custom glyphs and invalid pointers',()=>{
  const data=Buffer.alloc(150);data.writeUInt16LE(6);
  [1,999,1001,2999].forEach((id,i)=>{
    const pos=10+34*i;
    data.writeUInt16LE(pos,2+i*2);data.writeUInt16LE(id,pos);data.writeUInt16LE(146,pos+32);
  });
  data[146]=129;data[147]=64;
  assert.deepEqual(names(data,{256:'中'}).map(r=>[r.id,r.candidate]),[[1,'中'],[1001,'中']]);
  data[2]=0;assert.throws(()=>names(data),/bad name/);
});
