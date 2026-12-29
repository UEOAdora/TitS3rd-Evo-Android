import fs from 'node:fs';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {buildIt3Glb} from './it3-gltf.mjs';
import {parseIt3} from './it3.mjs';
import {extractMapCollision,parseEn2,parseOp2,sampleGroundHeight} from './map-data.mjs';
import {parseEvoScenario,linkScenarioDialogue} from './scenario-evo.mjs';
import {parseMbin} from './mbin.mjs';
import {parseItc} from './itc.mjs';
import {parseItp,itpToPng,itpToRgba} from './itp.mjs';
import {computeRgbaAlphaBounds} from './p0-scene-runtime.mjs';

// Stable numeric order for saves and the Android HUD. Scene 2 is the street.
export const codes=['t3101','t3110','t3120','t3130','t3131','t3132','t3133'];
export function district(base){
 const raw=f=>fs.readFileSync(join(base,f));
 const chips=raw('chr/npl_pt.txt').toString('ascii').split(/\r?\n/).filter(Boolean);
 return ({read,write,out,plan,story,messages,props,scenes,normalizeModel})=>{
   const routes=read('scene-transitions').transitions;
   const masks=new Map();
   function bit(code,id){
     const key=(id>=10000?'global':code)+'_'+id;
     if(!masks.has(key))masks.set(key,masks.size);
     const n=masks.get(key);
     assert.ok(n<30);
     return [5+Math.floor(n/15),1<<(n%15)];
   }
   let x=1,y=800,row=0;
   for(const [i,code] of codes.entries()){
     const id=i+3,info=read('../t3100-neighbors/'+code);
     const model=parseIt3(raw('map2/'+code+'.it3'),{decodeMeshes:true,decodeMaterials:true,decodeTextures:true,decodeBones:true,decodeAnimations:true});
     const collision=extractMapCollision(model);
     const en=parseEn2(raw('ent2/'+code+'.en2')).entrances;
     const script=parseEvoScenario(raw('scenario/2/'+code+'.bin'));
     const {dialogue}=linkScenarioDialogue(script,parseMbin(raw('msg/'+code+'.mbin')));
     const links=routes.filter(r=>r.destMapCode===code);
     const spawn=en[links[0].destEntranceIndex].spawnPos;
     const map=['map '+id+' glb 200 200 '+spawn[0]+' '+spawn[2]+' 0','model '+code+'.glb','episode 26'];
     normalizeModel(buildIt3Glb(model,{excludeCollisionNodes:true}).glb,join(out,code+'.glb'));
     for(const [kind,faces] of [['floor',collision.floors],['floor',collision.stairs],['wall',collision.walls]])
       for(const {v0:a,v1:b,v2:c} of faces){
         // t3131 contains a duplicated floor vertex. It has no walkable area.
         if(kind==='floor'&&Math.abs((b[0]-a[0])*(c[2]-a[2])-(b[2]-a[2])*(c[0]-a[0]))<=1e-7)continue;
         map.push([kind,...a,...b,...c].join(' '));
       }
     const objects=info.existsInPsarc.op2?parseOp2(raw('ops2/'+code+'.op2')).objects:[];
     for(const o of objects){
       if(!o.modelName)continue;
       const name=o.modelName.toLowerCase();
       assert.match(name,/^[a-z0-9_]+\.it3$/);
       const file=name.replace('.it3','.glb');
       if(!props.has(file)){
         const path=['map/objects/','map2/','map/','map3/','map4/','map5/'].map(d=>d+name).find(f=>fs.existsSync(join(base,f)));
         assert.ok(path,name);
         normalizeModel(buildIt3Glb(raw(path),{excludeCollisionNodes:true}).glb,join(out,file));
         props.add(file);
       }
       map.push(['prop',file,...o.pos,o.rotation[1],name==='t31esc00.it3'?(o.pos[2]?-1:1):0].join(' '));
     }
     const local=[':return'+code,...links.map(r=>'if 14 '+r.exitIndex+' home'+r.exitIndex),'jump home'+links[0].exitIndex];
     for(const r of links){
       const k=r.exitIndex,e=en[r.destEntranceIndex];
       assert.deepEqual(e.spawnPos,r.destSpawnPosMeters);
       // The two escalator landings are sentinels. Match their separate reverse lanes by Z.
       const back=en.find(b=>b.destFileIdHex==='0x210147'&&(code==='t3101'?Math.abs(b.spawnPos[2]-e.spawnPos[2])<1:(b.destEntranceIndex&65535)===k));
       assert.ok(back,'unpaired route '+k);
       const reverse=routes.find(t=>t.exitIndex===(back.destEntranceIndex&65535));
       assert.ok(reverse);
       const angle=deg=>Math.atan2(Math.sin(deg*Math.PI/180),-Math.cos(deg*Math.PI/180)).toFixed(5);
       story.push(':route'+k,'fade 1 0.16',['land',id,...e.spawnPos,angle(e.spawnAngleDeg&65535)].join(' '),'set 14 '+k,'fade 0 0.18','end');
       map.push(['route',...back.spawnPos,'back'+k].join(' '));
       for(const [label,dest] of [['back'+k,reverse],['home'+k,r]]){
         local.push(':'+label,'fade 1 0.16',['land',2,...dest.triggerRegion.sourceSpawnPosMeters,angle(dest.triggerRegion.sourceSpawnAngleDeg&65535)].join(' '),'fade 0 0.18','end');
       }
     }
     // Shortcut returns through the selected street door, independent of the escalator lane.

     const visible=new Set(script.functions[0].instructions.filter(a=>a.name==='CharFlagsUnset'&&a.args[1]===128).map(a=>a.args[0]-16));
     for(const n of script.npcs.filter(n=>visible.has(n.index)&&n.talkFunc!==65535)){
       const fn=script.functions[n.talkFunc],prefix=code+'n'+n.index;
       const [u,v,w]=[n.x,n.y,n.z].map(a=>a/1000);
       const hit=sampleGroundHeight(collision,u,w,{nearY:v});
       assert.ok(hit&&Math.abs(hit.y-v)<.4,prefix+' ground '+hit?.y+' expected '+v);
       assert.equal(n.chFileId>>>16,7);
       const chip=chips[n.chFileId&65535].trim().replace(/p$/,'');
       assert.match(chip,/^ch\d+$/);
       const sheet=parseItc(raw('chr/'+chip+'.itc'));
       const f=sheet.frames[(2+Math.round(n.angle/45)+(id>=4?4:0))%8];
       const itp=parseItp(f.itpBytes,{externalPalette:sheet.sharedPalette});
       const {width,height,rgba}=itpToRgba(itp);
       const {footAnchor,empty}=computeRgbaAlphaBounds(rgba,width,height);
       assert.ok(!empty);
       if(x+width>=1024){x=1;y+=row+2;row=0;}
       assert.ok(y+height<2048);
       const file=prefix+'.png';
       fs.writeFileSync(join(out,'frames',file),itpToPng(itp));
       plan.push([file,0,0,x,y,width,height].join(' '));
       map.push(['resident',u,hit.y,w,1.8,prefix,x,y,width,height,...footAnchor].join(' '));
       row=Math.max(row,height);x+=width+2;
       local.push(':'+prefix);
       const label=o=>prefix+'_'+o;
       for(const {name,args:[a,b,c],offset} of fn.instructions){
         local.push(':'+label(offset));
         if(name==='If'){
           assert.equal(a.length,1);assert.equal(a[0].op,'flag');
           if(a[0].id===12165)continue;
           const [slot,mask]=bit(code,a[0].id);
           local.push('unless '+label(b.label)+' 3 v'+slot+' n'+mask+' &');
         }else if(name==='FlagSet'){
           const [slot,mask]=bit(code,a);
           local.push('eval '+slot+' 3 v'+slot+' n'+mask+' |');
         }else if(name==='Goto')local.push('jump '+label(a.label));
         else if(name==='Switch'){
           assert.deepEqual(a,[{op:'var',id:2}]);
           for(const item of b)local.push('if 15 '+item.value+' '+label(item.label));
           local.push('jump '+label(c.label));
         }else if(name==='Var'){
           assert.equal(a,2);assert.equal(b[0].op,'const');assert.equal(b[1].sym,'=');
           local.push('set 15 '+b[0].value);
         }else if(name==='TextTalk'){
           const line=dialogue.find(l=>l.offset===offset);
           const who=a===254?n.name:script.npcs[a-16]?.name??'旅人';
           const text=line.text.replace(/[\r\n\t]/g,'');
           assert.ok(text.length>0&&text.length<=100);
           local.push('say '+(7+messages.push(who+'\t'+text)));
         }else if(name==='Return')local.push('end');
         else assert.ok(['TextStart','TextWait','TextEnd','EvoVoiceLine','Fork','Sleep','CharTurnTo','CharTurnToChar','CharFlagsUnset','Emote','EmoteStop','SoundPlay'].includes(name),name);
       }
     }
     write(code+'.map',map);write(code+'.story',local);
     for(const ext of ['map','story','glb'])props.add(code+'.'+ext);
     scenes.push('scene '+code+'.map '+code+'.story route'+links[0].exitIndex+' return'+code);
   }
   assert.ok(messages.length<=248);
 };
}
