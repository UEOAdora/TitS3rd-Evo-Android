import fs from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tokenizeEvoText} from './mbin.mjs';
import {buildVfntDictObject} from './vfnt-map.mjs';

// Two ED6 SC/3rd name lists. Uses the built-in VFNT Unicode table by default when dict is omitted.
export function names(b, dict = buildVfntDictObject()) {
  const second=b.readUInt16LE(0),rows=[];
  if(second<4||second%2||second>b.length-2)throw Error('bad table boundary');
  let p=2,firstRecord=b.length;
  for(const end of [999,2999]){
    const limit=end===999?second:b.length;
    while(true){
      if(p+2>Math.min(limit,firstRecord))throw Error('unterminated table');
      const pos=b.readUInt16LE(p);p+=2;
      firstRecord=Math.min(firstRecord,pos);
      if(pos<p||pos+34>b.length||b.readUInt16LE(pos+2)!==0)throw Error('bad name record');
      const id=b.readUInt16LE(pos);
      if(id===end)break;
      const offset=b.readUInt16LE(pos+32),z=b.indexOf(0,offset);
      if(z<0||offset<second+2)throw Error('bad string offset');
      const raw=b.subarray(offset,z),files=Array.from({length:7},(_,i)=>b.readUInt32LE(pos+4+i*4));
      const row={list:end===999?1:2,id,pos,offset,files,raw:raw.toString('hex')};
      try{
        const {tokens}=tokenizeEvoText(raw);
        row.candidate=tokens.map(t=>{
          if(t.type==='ascii')return t.char;
          if(t.type!=='glyph')throw Error('control in name');
          return dict[t.glyphIndex]??'⟦g'+t.glyphIndex+'⟧';
        }).join('');
      }catch(e){row.warning=e.message;}
      rows.push(row);
    }
    if(end===999&&p!==second)throw Error('wrong second table offset');
  }
  return rows;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [src,out,dict]=process.argv.slice(2);
  if(!out)throw Error('node tools/name-table.mjs t_name._dt names.json [confirmed.json]');
  const result=names(fs.readFileSync(src),dict?JSON.parse(fs.readFileSync(dict,'utf8').replace(/^\uFEFF/,'')):{});
  fs.writeFileSync(out,JSON.stringify(result,null,2),{flag:'wx'});
  console.log({rows:result.length});
}
