import fs from 'node:fs';
import {join} from 'node:path';
import {bake,timing,script} from './bridge.mjs';
import {inspectMeshes} from './it3-obj.mjs';
const cat=(...items)=>Buffer.concat(items);
function u(...items){const b=Buffer.alloc(items.length*4);items.forEach((x,i)=>b.writeUInt32LE(x,4*i));return b;}
function name(n){const b=Buffer.alloc(64);b.write(n);return b;}
const chunk=(k,b)=>cat(Buffer.from(k),u(b.length),b);
function info(n,y){
  const b=Buffer.alloc(140);name(n).copy(b);
  for(const j of [0,5,10,15])b.writeFloatLE(1,64+j*4);
  b.writeFloatLE(y,116);
  return chunk('INFO',b);
}
function stream(b){return cat(u(0x80000001,1,b.length+12,0,b.length,b.length+4,b.length,0),b);}
function group(material,triangles){
  const v=Buffer.alloc(triangles.length*40),f=Buffer.alloc(triangles.length*2);
  triangles.forEach((pt,i)=>{pt.forEach((x,j)=>v.writeFloatLE(x,i*40+j*4));f.writeUInt16LE(i,2*i);});
  return {material,v,f,count:triangles.length};
}
function mesh(v8,groups){
  const heads=[],verts=[],idx=[],indices=[];
  for(const {material,v,f,count} of groups){
    const h=Buffer.alloc(116),s=v8?0:4;
    if(!v8)h.writeUInt32LE(count);
    h.writeUInt32LE(material,20+s);h.writeUInt32LE(count,28+s);
    heads.push(h);verts.push(v);idx.push(v8?u(0,count,0):u(count));indices.push(f);
  }
  const v=cat(...verts),f=cat(...indices),pre=u(groups.length,v.length),size=u(f.length*2);
  return v8?chunk('VPA8',cat(pre,size,stream(cat(...heads)),stream(v),stream(cat(...idx)),stream(f))):
    chunk('VPA7',cat(pre,cat(...heads),stream(v),size,cat(...idx),stream(f)));
}
export function lantern(){
  const foot=[],gold=[],sun=[],copper=[],rim=[];
  const p=(i,r,y,u,v)=>[Math.cos(i*Math.PI/4)*r,y,Math.sin(i*Math.PI/4)*r,u,v];
  for(let i=0;i<8;i++){
    function band(arr,r,s,y,z){
      const a=p(i,r,y,0,1),b=p(i+1,r,y,1,1),c=p(i+1,s,z,1,0),d=p(i,s,z,0,0);
      arr.push(a,d,c,a,c,b);
    }
    band(foot,.52,.28,0,1.03);
    band(rim,.52,.54,.02,.10);band(rim,.29,.44,1.02,1.13);
    (i%2?sun:gold).push(p(i,.65,0,0,1),[0,.99,0,0,0],p(i+1,.65,0,1,1));
    copper.push(p(i,.65,0,0,1),p(i+1,.65,0,1,1),[0,-.67,0,0,0]);
  }
  return cat(info('Foot',.04),chunk('CHID',cat(name('Foot'),u(1),name('Beacon'))),
    mesh(false,[group(3,foot),group(0,rim)]),info('Beacon',1.84),
    mesh(true,[group(0,gold),group(1,sun),group(2,copper)]));
}
export function scenario(){
  const code=cat(Buffer.from([8]),u(180),Buffer.from([11]),u(380,0),Buffer.from([0,1,12]),u(400,0),Buffer.from([1]));
  const b=Buffer.alloc(114+code.length),table=100+code.length;
  b.write('Brook');for(let p=66;p<=86;p+=4)b.writeUInt16LE(100,p);
  for(const [p,x] of [[90,table+4],[92,100],[96,table],[98,4],[table,100],[table+2,116]])b.writeUInt16LE(x,p);
  code.copy(b,100);b.write('@FileName',table+4);return b;
}
export function generate(dir){
  fs.mkdirSync(dir,{recursive:true});
  const put=(n,data)=>fs.writeFileSync(join(dir,n),data);
  const it3=lantern(),bin=scenario();
  put('lantern.it3',it3);put('duo.bin',bin);
  const {obj,triangles,bounds}=bake(inspectMeshes(it3),['amber','sun','copper','slate']);
  put('beacon.obj',obj.replace(/^o node_1_.*$/gm,'o Beacon'));
  const report=script(bin),[intro,outro]=report.functions;
  put('script.json',JSON.stringify(report,null,2));
  put('bell.story',fs.readFileSync(new URL('../native/assets/game/bell.story',import.meta.url),'utf8')+
    '\n:duo\nstage 1.3 1.28 -0.85 -3 1 -1 0.4 -3 -1 -1 -1\n'+timing(intro)+'\nbattle\n'+timing(outro)+'\nend\n');
  console.log({triangles,bounds,commands:report.functions.map(timing)});
}
