import fs from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {generateAtlas} from './atlas-plan.mjs';

// Local V2 integration build. The demo and its source assets remain untouched.
export function zeiss(root,out,district=null){
 const read=f=>JSON.parse(fs.readFileSync(join(root,f+'.json'),'utf8'));
 const write=(name,rows)=>fs.writeFileSync(join(out,name),rows.join('\n')+'\n');
 assert.equal(read('scene-bundle').sceneCode,'t3100');
 const {floors,stairs,walls}=read('map/t3100_collision');
 assert.deepEqual([floors.length,stairs.length,walls.length],[278,30,703]);
 const map=['map 2 glb 82 103 36.68 78.65 2.356','model ridge.glb','episode 26'];
 for(const [kind,faces] of [['floor',floors],['floor',stairs],['wall',walls]]){
   for(const {v0,v1,v2} of faces){
     const xyz=[...v0,...v1,...v2];
     assert.ok(xyz.length===9&&xyz.every(Number.isFinite));
     map.push(kind+' '+xyz.join(' '));
   }
 }
 const npcs=read('npc-runtime').npcs.filter(n=>n.category==='real_npc');
 assert.equal(npcs.length,6);
 const {characters}=read('characters/manifest');
 const {functions}=read('scenario/t3100_scenario');
 const {dialogue}=read('scenario/t3100_dialogue');
 const story=[':ridgeEnter','fade 1 0.2','spawn 2','fade 0 0.2','end',
   ':ridgeExit','fade 1 0.2','spawn 0','fade 0 0.2','end'];
 const messages=[];
 function say(line,who){
   const speaker=npcs.find(n=>n.runtimeCharId===line.charId)?.name??who;
   const text=line.text.replace(/[\r\n\t]/g,'');
   assert.ok(text.length>0&&text.length<=100);
   story.push('say '+(7+messages.push(speaker+'\t'+text)));
 }
 fs.mkdirSync(out,{recursive:true});
 generateAtlas(out,join(root,'characters/ch00060'));
 const plan=fs.readFileSync(join(out,'atlas.plan'),'utf8').trim().split('\n');
 let y=Math.max(...plan.map(row=>{const c=row.split(' ');return +c[4]+ +c[6]}))+2;
 let x=1;
 for(const n of npcs){
   const id=n.runtimeCharId,fn=n.talkFunction.func;
   const guard=n.visibilityConditions.unhiddenBy[0];
   assert.deepEqual(guard.guardExpr,[{op:'attr',id:66},{op:'const',value:26},{op:'bin',sym:'=='}]);
   assert.deepEqual(guard.args,[id,128]);
   const code=characters.find(c=>c.fileId===n.chipFileId).code;
   assert.match(code,/^ch\d+$/);
   const dir='characters/'+code+'/';
   const pose=read(dir+'clips').idle[(12-Math.round(n.angleRaw/45))%8][0];
   const f=read(dir+'manifest').frames.find(frame=>frame.index===pose.index);
   assert.match(f.file,/^frames\/frame_\d+\.png$/);
   assert.ok(x+f.width<1024&&y+f.height<2048);
   fs.copyFileSync(join(root,dir,f.file),join(out,'frames',code+'.png'));
   plan.push([code+'.png',...f.crop,x,y,f.width,f.height].join(' '));
   map.push(['resident',...n.posMeters,n.collisionAndInteraction.interactDistanceMeters,'talk'+id,x,y,f.width,f.height,...pose.anchor].join(' '));
   x+=f.width+2;
   // Lower the two text branches. 12165 is enabled for this preview only.
   const ins=functions[fn].instructions;
   const tests=ins.filter(i=>i.name==='If');
   assert.deepEqual(tests[0].args[0],[{op:'flag',id:12165}]);
   const flag=tests[1].args[0][0].id;
   assert.ok(flag>=2&&flag<=6&&ins.some(i=>i.name==='FlagSet'&&i.args[0]===flag));
   const lines=dialogue.filter(l=>l.funcIndex===fn);
   const first=tests[1].args[1].label;
   const once=lines.filter(l=>l.offset>=first),repeat=lines.filter(l=>l.offset<first);
   assert.ok(once.length&&repeat.length);
   story.push(':talk'+id,'if '+(flag+5)+' 1 again'+id);
   for(const line of once)say(line,n.name);
   story.push('set '+(flag+5)+' 1','end',':again'+id);
   for(const line of repeat)say(line,n.name);
   story.push('end');
 }
 const [look]=read('event-runtime').lookPoints;
 map.push(['inspect',...look.posMeters,look.radiusMeters,'plaque'].join(' '));
 story.push(':plaque');
 say(dialogue.find(l=>l.funcIndex===look.callback.func),'時計銘牌');
 story.push('end');
 // Keep the two independent city-boundary flags in the existing save slots.
 for(const e of read('event-runtime').triggerEvents){
   const fn=e.callback.func;
   const ins=functions[fn].instructions;
   const [id,delta,speed]=ins.find(i=>i.name==='_Char90').args;
   const flag=ins.find(i=>i.name==='FlagSet').args[0];
   assert.ok(id===262&&flag===e.triggerId&&flag<=1&&speed===2000);
   const [repeat,first]=dialogue.filter(l=>l.funcIndex===fn);
   const label='gate'+flag;
   map.push(['gate',...e.aabbMinMeters,...e.aabbMaxMeters,delta[0]/1000,delta[2]/1000,label].join(' '));
   story.push(':'+label,'if '+(12+flag)+' 1 repeat'+flag);
   say(first,'旅人');
   story.push('set '+(12+flag)+' 1','end',':repeat'+flag);
   say(repeat,'旅人');
   story.push('end');
 }
 for(const route of read('scene-transitions').transitions){
   if(!route.destMapCode?.startsWith('t'))continue;
   const target=read('../t3100-neighbors/'+route.destMapCode);
   const back=target.en2Entrances.find(x=>x.index===route.destEntranceIndex);
   assert.ok(target.readyForMultiSceneSwitchTest&&route.hasReciprocalReturn);
   assert.deepEqual(back.spawnPosMeters,route.destSpawnPosMeters);
   const label='route'+route.exitIndex;
   map.push(['route',...route.triggerRegion.sourceSpawnPosMeters,label].join(' '));
   if(district)continue;
   story.push(':'+label);
   say({text:'此处通往'+route.destTownName+'。测试包暂未包含该区域的地图。'},'街区导览');
   story.push('end');
 }
 const props=new Set();
 for(const o of read('map/t3100_props').op2.objects){
   if(!o.modelName)continue;
   const file=o.modelName.toLowerCase().replace(/\.it3$/,'.glb');
   assert.match(file,/^[a-z0-9_]+\.glb$/);
   assert.deepEqual(o.scale,[1,1,1]);
   if(!props.has(file)){
     normalizeModel(join(root,'map/props',file),join(out,file));
     props.add(file);
   }
   map.push(['prop',file,...o.pos,o.rotation[1],o.index===14?1:o.index===16?-1:0].join(' '));
 }
 const scenes=['scene ridge.map ridge.story ridgeEnter ridgeExit'];
 if(district)district({read,write,out,plan,story,messages,props,scenes,normalizeModel});
 write('scenes.cfg',scenes);
 write('props.list',[...props]);
 write('atlas.plan',plan);
 write('ridge.map',map);
 write('ridge.story',story);
 write('ridge.txt',messages);
 // The V2 vertices are already Y-up. The extra root swap puts the town on its side.
 normalizeModel(join(root,'map/t3100_visual.glb'),join(out,'ridge.glb'));
}
function normalizeModel(source,dest){
 const glb=Buffer.isBuffer(source)?source:fs.readFileSync(source);
 const length=glb.readUInt32LE(12);
 const doc=JSON.parse(glb.subarray(20,20+length));
 const node=doc.nodes[doc.scenes[doc.scene??0].nodes[0]];
 assert.deepEqual(node.matrix,[1,0,0,0,0,0,1,0,0,1,0,0,0,0,0,1]);
 delete node.matrix;
 const json=Buffer.from(JSON.stringify(doc));
 assert.ok(json.length<=length);
 glb.fill(32,20,20+length);
 json.copy(glb,20);
 fs.writeFileSync(dest,glb);
}
