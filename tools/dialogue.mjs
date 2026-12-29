import {page} from './review-page.mjs';
import fs from 'node:fs';
import {resolve,join,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseMbin} from './mbin.mjs';
import {parseFnt,decodeGlyphAlpha} from './fnt.mjs';
import {encodePngRgba} from './png.mjs';

// Compare ink in a normalized 16x16 grid. This is a visual shortlist, not an encoding.
export function shape({alpha:a,width:w,height:h}){
  let x0=w,y0=h,x1=-1,y1=-1;
  for(let i=0;i<a.length;i++)if(a[i]>=85){
    const x=i%w,y=Math.floor(i/w);
    x0=Math.min(x,x0);x1=Math.max(x,x1);y0=Math.min(y,y0);y1=Math.max(y,y1);
  }
  if(x1<0)return null;
  const dx=x1-x0+1,dy=y1-y0+1;
  const sum=new Uint32Array(256),n=new Uint16Array(256),bits=new Uint32Array(8);
  for(let y=0;y<dy;y++)for(let x=0;x<dx;x++){
    const cell=Math.floor(y*16/dy)*16+Math.floor(x*16/dx);
    sum[cell]+=a[(y0+y)*w+x0+x];n[cell]++;
  }
  for(let i=0;i<256;i++){
    const ink=n[i]?sum[i]/n[i]:a[(y0+Math.floor((Math.floor(i/16)+.5)*dy/16))*w+x0+Math.floor((i%16+.5)*dx/16)];
    if(ink>=85)bits[i>>>5]|=1<<(i&31);
  }
  return {bits,aspect:Math.round(64*dx/(dx+dy))};
}
function pop(v){
  v-=v>>>1&0x55555555;
  v=(v&0x33333333)+(v>>>2&0x33333333);
  return ((v+(v>>>4)&0x0f0f0f0f)*0x01010101)>>>24;
}
export function reference(data){
  if(data.toString('latin1',0,4)!=='REF1'||(data.length-4)%1028)throw Error('Invalid REF1');
  const result=[];
  for(let i=4;i<data.length;i+=1028){
    const s=shape({width:32,height:32,alpha:data.subarray(i+4,i+1028)});
    if(s)result.push({...s,char:String.fromCodePoint(data.readUInt32BE(i))});
  }
  return result;
}
export function candidates(glyph,ref){
  const s=shape(glyph),best=[];
  if(!s)return best;
  let limit=Infinity;
  for(const r of ref){
    let distance=2*Math.abs(r.aspect-s.aspect);
    for(let j=0;j<8&&distance<=limit;j++)distance+=pop(r.bits[j]^s.bits[j]);
    if(distance>limit)continue;
    best.push({char:r.char,distance});best.sort((a,b)=>a.distance-b.distance);
    if(best.length>=3){best.length=3;limit=best[2].distance;}
  }
  return best;
}
export function convert(messages,font,verified={},ref=[]){
  const usage=new Map();
  function glyph(g){
    if(g.codeHex?.length===2&&g.glyphIndex<128)return String.fromCharCode(g.glyphIndex);
    const id=g.glyphIndex;
    if(!Number.isInteger(id)||id<0||id>=font.glyphCount)throw Error('Invalid glyph '+id);
    usage.set(id,(usage.get(id)||0)+1);
    if(!Object.hasOwn(verified,id))return '⟦g'+id+'⟧';
    const ch=verified[id];
    if(typeof ch!=='string'||[...ch].length!==1||/[\p{Cc}\p{Cs}]/u.test(ch))throw Error('Invalid mapping '+id);
    return ch;
  }
  const entries=messages.entries.map(e=>{
    const speaker=e.speakerGlyphs?.map(glyph).join('')??null;
    const text=e.tokens.map(t=>{
      if(t.type==='glyph')return glyph(t);
      if(t.type==='ascii')return t.char;
      if(t.type==='item')return '⟦item:'+t.itemId+'⟧';
      if(t.type==='newline'||t.type==='clear')return '\n';
      return '';
    }).join('');
    return {index:e.index,kind:e.kindName,charId:e.charId,speaker,text,voiceTags:e.voiceIds,
      portraitTags:e.portraitIds,tokens:e.tokens};
  });
  const review=[...usage].filter(([id])=>!Object.hasOwn(verified,id)).sort((a,b)=>b[1]-a[1])
    .map(([id,count])=>({id,count,candidates:candidates(decodeGlyphAlpha(font,id),ref)}));
  return {entries,uniqueGlyphs:usage.size,unresolved:review.length,review};
}

function reviewPage(font,items){
  const w=512,h=64*Math.ceil(items.length/8);
  const px=Buffer.alloc(w*h*4);
  for(let i=0;i<items.length;i++){
    const g=decodeGlyphAlpha(font,items[i].id);
    const scale=Math.min(1.6,58/g.width);
    const ox=(i%8)*64+Math.floor((64-scale*g.width)/2),oy=Math.floor(i/8)*64+Math.floor((64-scale*32)/2);
    for(let y=0;y<32*scale;y++)for(let x=0;x<g.width*scale;x++){
      const alpha=g.alpha[Math.floor(y/scale)*g.width+Math.floor(x/scale)];
      px.writeUInt32BE(0x13273900+alpha,((oy+y)*w+ox+x)*4);
    }
  }
  return encodePngRgba(w,h,px);
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [fnt,msg,dest,referencePath,dict]=process.argv.slice(2);
  if(!dest)throw Error('node tools/dialogue.mjs font.fnt file.mbin|directory new-output [font.ref|-] [confirmed.json]');
  const font=parseFnt(fs.readFileSync(fnt));
  const verified=dict?JSON.parse(fs.readFileSync(dict,'utf8').replace(/^\uFEFF/,'')):{};
  const ref=referencePath&&referencePath!=='-'?reference(fs.readFileSync(referencePath)):[];
  const files=fs.statSync(msg).isDirectory()?fs.readdirSync(msg).filter(n=>/\.mbin$/i.test(n)).sort().map(n=>join(msg,n)):[msg];
  if(!files.length)throw Error('No MBIN files');
  const all=[],sources=[];
  for(const path of files){
    const entries=parseMbin(fs.readFileSync(path)).entries;
    sources.push({file:basename(path),start:all.length,count:entries.length});
    for(const e of entries)all.push(e);
  }
  const result=convert({entries:all},font,verified,ref);
  fs.mkdirSync(dest);
  const json=(name,value)=>fs.writeFileSync(join(dest,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
  json('dialogue.json',{sources,entries:result.entries});
  json('review.json',result.review);
  fs.writeFileSync(join(dest,'review.html'),page(result.review,verified),{flag:'wx'});
  for(let i=0;i<result.review.length;i+=64){
    fs.writeFileSync(join(dest,'glyphs-'+(1+i/64)+'.png'),reviewPage(font,result.review.slice(i,i+64)));
  }
  console.log({files:files.length,entries:all.length,unique:result.uniqueGlyphs,unresolved:result.unresolved});
}
