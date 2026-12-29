import {walkAssets} from './chapter-walk.mjs';
import fs from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {parseMbin} from './mbin.mjs';
import {parseEvoScenario} from './scenario-evo.mjs';
import {parseItp,itpToPng} from './itp.mjs';
import {stage,views} from './chapter-stage.mjs';

// Ranges are inclusive MBIN record numbers. Some localized speeches continue
// past the last reference of a function. Exclude alternate takes and later episodes.
export function chapter(base,battleFile){
 const read=f=>fs.readFileSync(join(base,f));
 const script=k=>parseEvoScenario(read('scenario/2/'+k+'.bin'));
 const events=script('t0001_4').menus.filter(m=>[6,9].includes(m.funcIndex)).flatMap(m=>m.options.slice(0,-1));
 assert.equal(events.length,27);
 const enemies=JSON.parse(fs.readFileSync(battleFile)).msEnemies.filter(e=>e.stats?.level===90);
 const rows=[],cache=new Map();
 let n=0,title,area;
 function scene(k){
   if(!cache.has(k))cache.set(k,{...script(k),lines:parseMbin(read('msg/'+k+'.mbin')).entries});
   return cache.get(k);
 }
 function part(name,k){title=name;area=k;n++;}
 function row(type,speaker,face,text,source){
   assert.ok(text&&speaker&&!/[\t\n\r]/.test(text));
   rows.push([n,title,area,type,speaker,face,text,source]);
 }
 function lines(k,start,end=start){
   const s=scene(k);
   for(let i=start;i<=end;i++){
     const e=s.lines[i],id=e.charId;
     let face=Number(e.portraitIds[0]?.match(/\d+/)?.[0]||0);
     let who=e.speakerText||({265:'凱文',271:'莉絲',335:'艾莉卡博士',337:'希德中校'})[id]||s.stringTable[id-16];
     if(!who||who.includes('ダミー'))who='旁白';
     if(id===255)who=e.speakerText||(face>=1060&&face<1080?'凱文':face>=1440&&face<1450?'莉絲':face>=1600&&face<1610?'面具紳士':face>=700&&face<710?'希德中校':'旁白');
     if(k==='e1100'&&id===254)who='乘客';
     if(k==='e1110'&&i===7)who='面具紳士';
     if(k==='e1111'&&[48,51,52].includes(i))who='青年的聲音';
     if(k==='e0710'&&[101,102,103,104,109,110,111].includes(i))who='船內廣播';
     if(k==='e1110'&&i===3)who='主辦者';
     if(k==='e1110'&&i===28)who='面具紳士';
     if(k==='e1111'&&[56,59,60,66].includes(i))who='凱文的聲音';
     if(k==='t4131'&&i===53)who='白衣女子';
     if(k==='t4144'&&i===36)who='莉絲';
     if(k==='t4152'&&i===26)who='凱文';
     if(k==='t4152'&&i===27)who='莉絲';
     if(k==='t4404'&&[60,69].includes(i))who='詭異的男子';
     if(k==='e1210'&&i>=19&&id===255)who='瑟爾納特總長';
     if(k==='u7004'&&i===0)who='凱文';
     row('line',who,face,e.text.replace(/\s+/gu,''),k+':'+i);
   }
 }
 function battle(code,fn,name){
   const op=scene(code).functions[fn].instructions.find(i=>i.name==='ED6Battle');
   const enemy=enemies.find(e=>e.name===name);
   assert.ok(op&&enemy,name);
   row('fight',name,op.args[0],String(enemy.stats.maxHp),code+'#'+fn);
 }
 function move(target){row('go',target,0,'前往'+target,'transition');}
 part('盧西塔尼亞號','e1100');move('假面舞會');
 part('假面舞會','e1110');lines('e1110',0,28);
 part('潛入任務','e1110');lines('e1110',29,31);move('甲板');
 part('甲板上的警衛','e1100');lines('e1111',0,7);move('專屬房間');
 part('房間裡的機關','e1111');lines('e1111',8);
 const room=scene('e1111');
 const switches=['桌子','盆栽','花瓶','地毯','沙發'];
 switches.forEach((label,i)=>assert.ok(room.lines[9+i*2].text.includes(label)));
 row('search','調查房間',0,switches.join('|'),'e1111#6-11');
 part('密門','e1111');lines('e1111',26,30);
 const options=room.menus.find(m=>m.funcIndex===13).options.map(t=>t.normalize('NFKC').replace(/[^A-Z]/g,''));
 const branch=room.functions[13].instructions.find(i=>i.name==='Switch').args[1];
 const win=room.functions[13].instructions.find(i=>i.name==='NewScene').offset;
 const correct=branch.findLast(b=>b.label<=win).value;
 assert.equal(options[correct],'ORPHEUS');
 row('password','暗門的密碼是？',correct,options.join('|'),'e1111#13');
 lines('e1111',32);lines('e1111',39,40);
 part('遭遇黑衣人','e1111');lines('e1111',41,69);battle('e1111',18,'黑衣人‧刀');
 part('回收古代遺物','e1111');lines('e1111',70,73);move('甲板');
 area='e1100';lines('e1100',0,7);battle('e1100',9,'裝甲獵豹');battle('e1100',12,'黑衣人‧鎗');
 area='e1110';battle('e1110',16,'黑衣人‧刀');battle('e1110',18,'黑衣人‧鎗');lines('e1110',32,38);battle('e1110',23,'裝甲獵豹');
 part('拘捕康萊德','e1110');lines('e1110',39,75);
 part('撤離客船','e1100');move('梅爾卡巴');
 part('離開舞會','e1110');lines('e1110',76,78);
 part('夜空中的飛船','e1100');lines('e0811',0);
 part('任務報告','e1210');lines('e1210',0,14);
 part('來自總長的聯絡','e1210');lines('e1210',15,34);
 part('下一個目的地','e1210');lines('e1210',35,48);move('國際定期船');
 part('再會桃樂絲','e0700');lines('e0700',21,37);area='e0710';lines('e0710',89,111);
 part('抵達格蘭賽爾','t4105');lines('t4105',0,48);move('格蘭賽爾大聖堂');
 part('大聖堂','t4131');lines('t4131',39,54);
 part('螺旋階梯','t4145');lines('t4145',0,19);
 part('看不見的門','t4145');lines('t4145',20,42);
 part('地下封印室','t4144');lines('t4144',0,13);
 part('三天前的瓦雷利亞湖','e0900');lines('e0900',0,49);
 part('雷克爾斯方石','t4144');lines('t4144',14,88);
 part('夜晚的王都','t4152');lines('t4152',0,53);area='t4151';lines('t4151',0,16);move('碼頭');
 part('碼頭的伏擊','t4404');lines('t4404',0,36);battle('t4404',2,'Ｇ-阿帕奇');
 part('黑騎士','t4404');lines('t4404',39,69);
 part('陌生的世界','u7004');lines('u7004',0,17);
 row('end','第零話',0,'第一話　影之國','u7004');
 assert.equal(n,events.length);
 return rows;
}

export function generate(base,battleFile,out){
 const rows=chapter(base,battleFile);
 fs.mkdirSync(out,{recursive:true});
 for(const [k,view] of Object.entries(views))
   fs.writeFileSync(join(out,k+'.png'),stage(fs.readFileSync(join(base,'map2',k+'.it3')),view));
 walkAssets(base,out);
 const faces=new Set(rows.filter(r=>r[3]==='line'&&r[5]).map(r=>r[5]));
 for(const id of faces){
   const path=['visual/bu'+String(id).padStart(5,'0'),'itp/c_ka'+String(id).padStart(4,'0'),'itp/c_kao'+String(id).padStart(3,'0')].map(f=>join(base,f+'.itp')).find(f=>fs.existsSync(f));
   if(!path)throw Error('missing portrait '+id);
   fs.writeFileSync(join(out,id+'.png'),itpToPng(parseItp(fs.readFileSync(path))));
 }
 fs.writeFileSync(join(out,'story.tsv'),rows.map(r=>r.join('\t')).join('\n')+'\n');
 console.log(rows.length+' events, '+faces.size+' portraits');
}
