import {test} from 'node:test';
import assert from 'node:assert/strict';
import {shape,reference,convert} from './dialogue.mjs';
import {parseMbin} from './mbin.mjs';
import {parseFnt} from './fnt.mjs';

test('candidate is not substituted for verified glyph, speaker, item, tag, newline retained',()=>{
  const data=Buffer.alloc(0x104+258*4+256);
  data.write('VFNT');data.writeUInt32LE(32,4);data.writeUInt32LE(2,8);
  data.writeUInt32LE(256,12);data.writeUInt32LE(32,16);data.writeUInt32LE(257,64);
  data.writeUInt32LE(32<<24,0x104+256*4);data.writeUInt32LE(256,0x104+257*4);
  const ref=Buffer.alloc(4+1028);ref.write('REF1');ref.writeUInt32BE(0x4e2d,4);
  for(let x=0;x<32;x++)for(let y=0;y<32;y++){
    if(!(x===16||(y>=7&&y<=22&&(x===4||x===27))||((y===7||y===22)&&x>=4&&x<=27)))continue;
    ref[8+y*32+x]=255;
    const off=data.length-256+8*x+(y>=16?4:0);
    data.writeUInt32LE((data.readUInt32LE(off)|(3<<(30-2*(y%16))))>>>0,off);
  }
  const f=parseFnt(data);
  const m=parseMbin(Buffer.concat([Buffer.from([1,0,0,0,2,0,0,0,0,0,0,0,0,20,0,129,64,0]),Buffer.from('#12J#4F'),Buffer.from([129,64,1,65,31,10,0,0])]));
  const c=convert(m,f,{},reference(ref));
  assert.equal(c.entries[0].text,'⟦g256⟧\nA⟦item:10⟧');
  assert.equal(c.review[0].count,2);
  assert.deepEqual(c.review[0].candidates,[{char:'中',distance:0}]);
  const verified=convert(m,f,{256:'中'});
  assert.equal(verified.unresolved,0);
  assert.equal(verified.entries[0].speaker,'中');
  assert.equal(verified.entries[0].text,'中\nA⟦item:10⟧');
  assert.deepEqual(verified.entries[0].voiceTags,['#12J']);
  assert.deepEqual(verified.entries[0].portraitTags,['#4F']);
  assert.throws(()=>convert(m,f,{256:'中文'}));
  assert.throws(()=>convert(m,{glyphCount:256}));
});
test('invalid reference table and blank raster',()=>{
  assert.throws(()=>reference(Buffer.from('REF1x')));
  assert.equal(shape({width:1,height:32,alpha:new Uint8Array(32)}),null);
});
