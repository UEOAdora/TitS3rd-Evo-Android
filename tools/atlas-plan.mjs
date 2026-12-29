import fs from 'node:fs';
import {join} from 'node:path';

// Input is an exported frame manifest and an explicit eight-direction motion table.
// Coordinates in pixels, origin at the top left. Padding prevents linear filtering bleed.
export function plan({frames},clips){
 const rows=[],positions=new Map(),timing=[];
 const check=(ok,msg)=>{if(!ok)throw Error(msg)};
 let x=1,y=1,h=0;
 for(const f of frames){
   const {index,file,width:w,height:k,offset=[0,0],scale=[1,1],crop=[0,0]}=f;
   check(Number.isInteger(index)&&index>=0&&!positions.has(index)&&/^[\w.-]+\.png$/i.test(file),'frame ID or file');
   check([w,k].every(v=>Number.isInteger(v)&&v>0&&v<=1022)&&crop.length===2&&crop.every(v=>Number.isInteger(v)&&v>=0),'frame bounds');
   check(offset.length===2&&offset.every(Number.isFinite)&&scale.length===2&&scale.every(v=>v>0&&v<=8),'frame transform');
   if(x+w>=1024){x=1;y+=h+2;h=0;}
   check(y+k<2048,'atlas exceeds 1024x2048');
   rows.push([file,...crop,x,y,w,k].join(' '));
   positions.set(index,[x,y,w,k,...offset,...scale]);x+=w+2;h=Math.max(h,k);
 }
 for(const [action,key] of ['idle','walk','run'].entries()){
   check(clips[key]?.length===8,'directions');
   for(const [direction,sequence] of clips[key].entries()){
     check(sequence.length>0&&sequence.length<=256,'sequence length');
     for(const {index,ms,anchor=[.5,.959]} of sequence){
       check(positions.has(index)&&Number.isInteger(ms)&&ms>0&&ms<=10000&&anchor.length===2&&anchor.every(a=>a>=0&&a<=1),'clip frame');
       timing.push([action,direction,index,ms,...positions.get(index),...anchor].join(' '));
     }
   }
 }
 return {layout:rows.join('\n')+'\n',timing:timing.join('\n')+'\n'};
}
export function generateAtlas(out,source){
 let manifest,clips;
 const paths=new Map();
 if(source){
   const read=file=>JSON.parse(fs.readFileSync(join(source,file),'utf8').replace(/^\uFEFF/,''));
   manifest=read('manifest.json');clips=read('clips.json');
   for(const f of manifest.frames){
     const name=f.file.replace(/^frames\//,'');
     if(paths.has(name)&&paths.get(name)!==f.file)throw Error('conflicting frame paths');
     paths.set(name,f.file);
     f.file=name;
     if(f.pixelOffset) f.offset=f.pixelOffset;
   }
 }else{
   manifest={frames:Array.from({length:80},(_,index)=>({index,file:'actors.png',width:96,height:96,crop:[index%10*96,Math.floor(index/10)*96]}))};
   clips={};
   for(const [key,start,ms] of [['idle',0,[870,330]],['walk',2,[105,135,105,135]],['run',6,[62,88,62,88]]])
     clips[key]=Array.from({length:8},(_,d)=>ms.map((v,i)=>({index:d*10+start+i,ms:v})));
   fs.writeFileSync(join(out,'clips.json'),JSON.stringify(clips,null,2));
 }
 const {layout,timing}=plan(manifest,clips);
 fs.writeFileSync(join(out,'atlas.plan'),layout);
 fs.writeFileSync(join(out,'atlas.motion'),timing);
 const dir=join(out,'frames');fs.mkdirSync(dir,{recursive:true});
 for(const f of new Set(manifest.frames.map(i=>i.file))){
   fs.copyFileSync(source?join(source,paths.get(f)):new URL('../native/assets/demo/actors.png',import.meta.url),join(dir,f));
 }
}

