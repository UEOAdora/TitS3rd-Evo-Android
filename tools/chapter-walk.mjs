import fs from 'node:fs';
import {join} from 'node:path';
import {parseItc} from './itc.mjs';
import {parseItp,itpToPng} from './itp.mjs';
import {stage} from './chapter-stage.mjs';
import {parseMbin} from './mbin.mjs';
import {parseEvoScenario} from './scenario-evo.mjs';

export function walkAssets(base,out){
 const read=f=>fs.readFileSync(join(base,f));
 const write=(name,data)=>fs.writeFileSync(join(out,name),data);
 function sprite(name,chip,frames){
   const sheet=parseItc(read('chr/'+chip+'.itc'));
   for(const [i,index] of frames.entries()){
     const tile=parseItp(sheet.frames[index].itpBytes,{externalPalette:sheet.sharedPalette});
     write(name+i+'.png',itpToPng(tile));
   }
 }
 sprite('hero','ch03080',Array.from({length:32},(_,i)=>i));
 // The level-90 enemy action scripts reference ch04420 / ch04460.
 // The two mechanical enemies resolve in the local mons2 table.
 for(const [id,file] of [[116,'ch14970'],[117,'ch04420'],[118,'ch12330'],[119,'ch04460'],[120,'ch04420'],[121,'ch04460'],[122,'ch12330']])
   sprite('foe'+id+'_',file,[0]);
 sprite('ries','ch03150',[4]);
 const chips=read('chr/npl_pt.txt').toString('ascii').split(/\r?\n/);
 for(const [code,key,cz,span] of [['e1110','ball',16,29],['e1111','room',6,26]]){
   write(key+'.png',stage(read('map2/'+code+'.it3'),[0,0,cz,span,0]));
   const map=parseEvoScenario(read('scenario/2/'+code+'.bin'));
   const msg=parseMbin(read('msg/'+code+'.mbin')).entries;
   const rows=[];
   function add({x,z},name,text){
     rows.push([Math.round(480+x*.96/span),Math.round(270-(z*.001-cz)*624/span),name,text.replace(/\s+/gu,'')].join('\t'));
   }
   if(key==='ball'){
     // One exchange per guest, leaving alternate takes out.
     for(const [fn,count] of [[54,2],[55,3],[56,1],[57,1],[61,2],[68,2],[69,2]]){
       const npc=map.npcs.find(n=>n.talkFunc===fn);
       const index=map.dialogueRefs.find(r=>r.funcIndex===fn).mbinIndex;
       sprite('guest'+rows.length+'_',chips[npc.chFileId&65535].trim().replace(/p$/,''),[(2+Math.round(npc.angle/45))%8]);
       add(npc,npc.name,msg.slice(index,index+count).map(e=>e.text).join(''));
     }
   }else{
     for(const p of map.lookPoints.slice(0,5)){
       const index=map.dialogueRefs.find(r=>r.funcIndex===p.func.func).mbinIndex;
       add(p.pos,String(p.index),msg[index].text+msg[index+1].text);
     }
   }
   write(key+'.tsv',rows.join('\n'));
 }
}
