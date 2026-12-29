import fs from 'node:fs';
import {join,parse,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

// ED6 PC LB DIR index. Preserve IDs even when the archive has unused slots.
export function directory(bytes,datSize){
  if(bytes.length<16||bytes.toString('latin1',0,8)!=='LB DIR\x1a\0')throw Error('不是 LB DIR 索引');
  const count=bytes.readBigUInt64LE(8);
  if(16n+36n*count!==BigInt(bytes.length))throw Error('目录长度与条目数不匹配');
  const decode=new TextDecoder('shift_jis',{fatal:true});
  const rows=[];
  for(let id=0;id<Number(count);id++){
    const at=16+36*id;
    const raw=bytes.subarray(at,at+12);
    if(raw.toString('latin1')==='/_______.___')continue;
    let name;
    try{name=decode.decode(raw).replace(/ +\./,'.').trimEnd();}
    catch{name=null;}
    const size=bytes.readUInt32LE(at+16),offset=bytes.readUInt32LE(at+32);
    if(offset+size>datSize)throw Error('超出 DAT 长度，条目 '+id);
    rows.push({id,name,nameHex:raw.toString('hex'),offset,size,reserved:bytes.readUInt32LE(at+24)});
  }
  return rows;
}

export function pair(dir){
  const p=parse(dir);
  if(p.ext.toLowerCase()!=='.dir')throw Error('请指定 DIR 文件');
  const matches=fs.readdirSync(p.dir||'.').filter(n=>n.toLowerCase()===p.name.toLowerCase()+'.dat');
  if(matches.length!==1)throw Error('找不到唯一同名 DAT');
  const dat=join(p.dir,matches[0]);
  if(fs.statSync(dir).size>16+36*500000)throw Error('目录过大');
  const data=fs.readFileSync(dir);
  const rows=directory(data,fs.statSync(dat).size);
  return {dat,slots:Number(data.readBigUInt64LE(8)),rows};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2);
  const list=args[0]==='--list';
  if(list)args.shift();
  if(!args.length){console.error('node tools/dirdat.mjs [--list] 文件.dir ...');process.exitCode=1;}
  for(const dir of args){
    try{
      const {dat,slots,rows}=pair(dir);
      if(list)for(const row of rows)console.log(JSON.stringify({dir,...row}));
      else console.log(JSON.stringify({dir,dat,slots,files:rows.length,
        scenarios:rows.filter(e=>/\._sn$/i.test(e.name)).length,examples:rows.slice(0,3)}));
    }catch(e){console.error(JSON.stringify({dir,error:e.message}));process.exitCode=2;}
  }
}
