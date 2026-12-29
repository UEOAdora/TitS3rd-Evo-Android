import fs from 'node:fs';
import {join} from 'node:path';
import {ridge} from './ridge.mjs';

// Accept a closed subset of exported Evolution functions. Unknown opcodes fail the build.
export function compile({functions,linked,modules=[]}){
 const story=[':ridgeEnter','fade 1 0.24','spawn 2','fade 0 0.24','end',
   ':ridgeExit','fade 1 0.24','spawn 0','fade 0 0.24','end',':ridgeTalk','call evo0','end'];
 const messages=[];
 const check=(ok,msg)=>{if(!ok)throw Error(msg)};
 const id=n=>Number.isSafeInteger(n)&&n>=0;
 const ids=new Set(functions.map(f=>f.index));
 check(ids.has(0)&&ids.size===functions.length,'invalid functions');
 const units=[{functions,linked},...modules];
 const fnName=(module,index)=>module?'mod'+module+'fn'+index:'evo'+index;
 for(const [module,unit] of units.entries())for(const {index,instructions} of unit.functions){
   const prefix=fnName(module,index);
   const offsets=new Set(instructions.map(i=>i.offset));
   check(id(index)&&offsets.size===instructions.length&&instructions.at(-1)?.name==='Return','function must end in Return');
   story.push(':'+prefix);
   let pending=null;
   for(const {offset,name,args:[a,b,c]} of instructions){
     const where='function '+index+' @'+offset+' '+name;
     const label=off=>{check(id(off)&&offsets.has(off),where);return prefix+'_'+off;};
     const flag=n=>{check(id(n)&&n>=5&&n<16,where);return n;};
     const target=n=>{
       const lib=(n&255)||module,fn=n>>>8;
       check(id(n)&&n<=0xffffff&&units[lib]?.functions.some(f=>f.index===fn),where);
       return fnName(lib,fn);
     };
     const channel=()=>{check(id(a)&&a<=65535&&id(b)&&b<16,where);return a*16+b;};
     const expr=ops=>{
       const code=[];let depth=0;
       for(const t of ops){
         if(t.op==='const'){check(id(t.value)&&t.value<=4294967295,where);code.push('n'+(t.value|0));depth++;}
         else if(t.op==='flag'||t.op==='var'){code.push((t.op==='var'?'v':'f')+flag(t.id));depth++;}
         else if(t.op==='attr'||t.op==='global'){
           check(id(t.id)&&t.id<=255,where);
           code.push((t.op==='attr'?'a':'g')+t.id);depth++;
         }else if(t.op==='charAttr'){
           check(id(t.charId)&&t.charId<=65535&&id(t.attr)&&t.attr<=255,where);
           code.push('c'+(t.charId*256+t.attr));depth++;
         }
         else if(t.op==='bin'){
           check(depth>=2&&['==','!=','<','>','<=','>=','&&','&','|','+','-','^','*','/','%'].includes(t.sym),where);
           code.push(t.sym);depth--;
         }else if(t.op==='un'){check(depth&&['!','~','-'].includes(t.sym),where);code.push(t.sym==='-'?'neg':t.sym);}
         else throw Error(where+' expression '+t.op);
         check(depth<=32&&code.length<=128,where);
       }
       check(depth===1,where);return code.length+' '+code.join(' ');
     };
     const talk=['TextTalk','TextTalkNamed','TextMessage'].includes(name);
     check(pending===null||talk,where);
     story.push(':'+label(offset));
     if(name==='Return')story.push('ret');
     else if(name==='Call'){
       story.push('call '+target(a));
     }else if(name==='Var'){
       const last=b.at(-1);
       check(last?.op==='ass'&&['=','+=','-=','*=','/=','%=','&=','|=','^='].includes(last.sym),where);
       const ops=b.slice(0,-1);
       if(last.sym!=='='){ops.unshift({op:'var',id:a});ops.push({op:'bin',sym:last.sym[0]});}
       story.push('eval '+flag(a)+' '+expr(ops));
     }else if(name==='ForkFunc'){
       const dest=target(c);
       const worker=units[(c&255)||module].functions.find(f=>f.index===(c>>>8));
       check(worker.instructions.every(i=>['Return','CamZoom','CamRotate','Sleep'].includes(i.name)),where+' unsupported worker');
       story.push('fork '+channel()+' '+dest);
     }
     else if(name==='ForkWait')story.push('join '+channel());
     else if(name==='ForkQuit')story.push('cancel '+channel());
     else if(name==='CamZoom'||name==='CamRotate'){
       check(Number.isInteger(a)&&id(b)&&b<=30000,where);
       const zoom=name==='CamZoom',v=zoom?a/1000:a*Math.PI/180;
       check(zoom?v>=.8&&v<=1.65:Math.abs(v)<=.85,where);
       story.push((zoom?'zoom ':'pan ')+v+' '+b/1000);
     }else if(name==='Goto')story.push('jump '+label(a.label));
     else if(name==='If'){
       if(a.length!==1||a[0].op!=='flag'){story.push('unless '+label(b.label)+' '+expr(a));continue;}
       story.push('if '+flag(a[0].id)+' 0 '+label(b.label));
     }else if(name==='FlagSet'||name==='FlagUnset')story.push('set '+flag(a)+' '+Number(name==='FlagSet'));
     else if(name==='Sleep'){check(id(a)&&a>0&&a<=30000,where);story.push('wait '+a/1000);}
     else if(name==='FadeOut'||name==='FadeIn'){
       check(id(a)&&a>10&&a<=3000&&!b&&!c,where);story.push('fade '+Number(name==='FadeOut')+' '+a/1000);
     }else if(name==='EvoVoiceLine'){check(id(a),where);pending=a;}
     else if(talk){
       const d=unit.linked.dialogue.find(d=>d.funcIndex===index&&d.offset===offset);
       check(d&&d.mbinIndex===pending&&d.text&&!/[\r\n\t]/.test(d.speaker||'')&&messages.length<248,where);
       story.push('say '+(8+messages.length));
       messages.push((d.speaker||'')+'\t'+d.text.replace(/[\r\n\t]+/g,' '));pending=null;
     }else throw Error('unsupported '+where);
   }
 }
 story.push('end');
 return {story:story.join('\n')+'\n',messages:messages.join('\n')+'\n'};
}
export function generateRidge(out){
 const data=JSON.parse(fs.readFileSync(new URL('../native/assets/game/ridge.json',import.meta.url),'utf8'));
 const {story,messages}=compile(data);
 fs.writeFileSync(join(out,'ridge.glb'),ridge());
 fs.writeFileSync(join(out,'ridge.story'),story);
 fs.writeFileSync(join(out,'ridge.txt'),messages);
}
