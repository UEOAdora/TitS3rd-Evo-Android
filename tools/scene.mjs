import fs from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {archive} from './psarc.mjs';
import {openArchiveSource} from './plain-source.mjs';
import {parseEvoStringTable} from './scenario-evo.mjs';

// Read common ED6 scene metadata only. No game/region inference from extensions.
const MAX=4*1024*1024;
function check(ok,msg){if(!ok)throw Error(msg);}
export function scene(b,encoding='utf-8'){
  check(b.length>=100 && b.length<=MAX,'场景大小不支持');
  const u=i=>b.readUInt16LE(i), xyz=i=>[0,4,8].map(k=>b.readInt32LE(i+k));
  const decoder=new TextDecoder(encoding,{fatal:true});
  const string=(i,n)=>{
    const bytes=b.subarray(i,i+n), end=bytes.indexOf(0);
    const raw=end<0?bytes:bytes.subarray(0,end);
    try{return decoder.decode(raw);}catch{return {rawHex:raw.toString('hex')};}
  };
  const strings=u(90), code=u(92), table=u(96), span=u(98), evoOff=u(64);
  const isEvo = evoOff >= strings && evoOff + 12 <= b.length;
  check((!evoOff || isEvo) && !u(94),'保留字段异常');
  check(code>=100 && code<=table && !(span%2) && table+span<=strings &&
    strings+10<=b.length && b.toString('latin1',strings,strings+10)==='@FileName\0','字符串或函数表异常');
  const head=u(66);
  check(head>=100 && (head-100)%68===0,'入口表长度异常');
  const sections={};
  let prev=head;
  const layout=Object.entries({
    characterData:4,patterns:4,npcs:32,monsters:28,events:32,lookPoints:36
  });
  for(const [idx,[key,width]] of layout.entries()){
    const offset=u(66+4*idx),count=u(68+4*idx);
    check(offset>=prev && offset+count*width<=code,key+' 表越界或重叠');
    prev=offset+count*width;
    sections[key]={offset,count,width};
  }
  const functions=[];
  for(let i=0;i<span;i+=2){
    const start=u(table+i), end=i+2<span?u(table+i+2):table;
    check((i>0||start===code)&&start<=end&&end<=table,'函数范围异常');
    functions.push({start,end});
  }
  const positions=(offset,count,width)=>Array.from({length:count},(_,i)=>xyz(offset+i*width));
  const coordinates={entries:positions(100,(head-100)/68,68)};
  for(const key of ['npcs','monsters','lookPoints']){
    const {offset,count,width}=sections[key];
    coordinates[key]=positions(offset,count,width);
  }
  const out = {path:string(0,10),map:string(10,14),town:u(24),bgm:u(26),sections,coordinates,functions};
  if (isEvo) out.evoStrings = parseEvoStringTable(b, evoOff);
  return out;
}

const candidate=n=>/\._sn$/i.test(n)||/(?:^|[\\/])scenario[\\/]2[\\/][^\\/]+\.bin$/i.test(n);
function inspect(path,encoding){
  if(fs.statSync(path).isDirectory()){
    let found=0;
    function walk(dir){
      for(const d of fs.readdirSync(dir,{withFileTypes:true})){
        const p=join(dir,d.name);
        if(d.isDirectory()) walk(p);
        else if(d.isFile() && candidate(p)){found++; report(p,()=>inspect(p,encoding));}
      }
    }
    walk(path);
    return {candidates:found};
  }
  if(!/\.psarc$/i.test(path)){
    check(fs.statSync(path).size<=MAX,'场景超过 4 MiB');
    return scene(fs.readFileSync(path),encoding);
  }
  const src=openArchiveSource(path);
  try{
    const a=archive(src);
    const files=a.files.filter(e=>candidate(e.name));
    for(const e of files)report(path+'::'+e.name,()=>{
      check(e.bytes<=MAX,'场景超过 4 MiB');
      return scene(Buffer.concat([...a.chunks(e)]),encoding);
    });
    return {candidates:files.length};
  }finally{src.close();}
}
function report(source,fn){
  try{console.log(JSON.stringify({source,...fn()}));}
  catch(e){console.error(JSON.stringify({source,error:e.message}));process.exitCode=2;}
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2);
  const enc=args[0]?.startsWith('--encoding=')?args.shift().slice(11):'utf-8';
  if(!args.length){console.error('node tools/scene.mjs [--encoding=shift_jis] 文件或目录 ...');process.exitCode=1;}
  for(const path of args)report(path,()=>inspect(path,enc));
}
