import {crc32,deflateSync} from 'node:zlib';
import {writeFileSync} from 'node:fs';
const chunk=(name,data)=>{
  const out=Buffer.alloc(12+data.length);
  out.writeUInt32BE(data.length);out.write(name,4);data.copy(out,8);
  out.writeUInt32BE(crc32(out.subarray(4,-4)),out.length-4);return out;
};
const size=64;
const head=Buffer.alloc(13);
head.writeUInt32BE(size);head.writeUInt32BE(size,4);head[8]=8;head[9]=2;
const rows=Buffer.alloc(size*(1+3*size));
for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const pos=y*(size*3+1)+1+3*x;
  const d=Math.abs(x-31.5)+Math.abs(y-36)*.76;
  rows.writeUIntBE((d<6||d>10&&d<13||y<4||y>57)?0xffc56a:0x213849,pos,3);
}
writeFileSync('native/assets/game/inlay.png',Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',head),chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]));
