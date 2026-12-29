import fs from 'node:fs';
import {join,resolve,basename,parse} from 'node:path';
import {fileURLToPath} from 'node:url';
import {scene} from './scene.mjs';
import {parseMbin} from './mbin.mjs';

function* list(dir,rel=''){
  for(const d of fs.readdirSync(join(dir,rel),{withFileTypes:true})){
    const p=join(rel,d.name);
    if(d.isDirectory())yield* list(dir,p);
    else if(d.isFile())yield p;
  }
}
function add(index,key,value){
  if(!index.has(key))index.set(key,[]);
  index.get(key).push(value);
}
const stem=p=>parse(p).name.toLowerCase();
const numeric=s=>s.replace(/^0+(?=\d)/,'');
function match(paths=[]){
  return {status:['missing','candidate'][paths.length]??'ambiguous',paths};
}
export function links(root){
  const voices=new Map(),scenes=new Map(),messages=[],errors=[],details=[];
  for(const file of [...list(root)].sort()){
    if(/\.at9$/i.test(file)){
      const id=stem(file).match(/(\d+)$/);
      if(id)add(voices,numeric(id[1]),file);
    }else if(/\.mbin$/i.test(file))messages.push(file);
    else if(/\.(bin|_sn)$/i.test(file)){
      try{
        const path=join(root,file);
        if(fs.statSync(path).size>4194304)throw Error('scene exceeds 4 MiB');
        details.push({file,...scene(fs.readFileSync(path))});
        add(scenes,stem(file),file);
      }catch(e){errors.push({file,error:e.message});}
    }
  }
  const scripts=[];
  for(const file of messages){
    try{
      const {entries}=parseMbin(fs.readFileSync(join(root,file)));
      scripts.push({file,scene:match(scenes.get(stem(file))),lines:entries.map(e=>({
        index:e.index,charId:e.charId,portraitTags:e.portraitIds,voices:e.voiceIds.map(tag=>{
          const id=tag.match(/^#(\d+)[JV]$/);
          return {tag,...match(id?voices.get(numeric(id[1])):[])};
        })
      }))});
    }catch(e){errors.push({file,error:e.message});}
  }
  return {method:'filename candidates only',details,scripts,errors};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [root,out]=process.argv.slice(2);
  if(!out)throw Error('node tools/scene-links.mjs directory report.json');
  const report=links(root);
  fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
  console.log({scenes:report.details.length,scripts:report.scripts.length,errors:report.errors.length});
  if(report.errors.length)process.exitCode=2;
}
