import fs from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {scene} from './scene.mjs';
import {inspectMeshes,objLines} from './it3-obj.mjs';

function check(ok,msg){if(!ok)throw Error(msg)}
// Column vectors, translation at 12..14. Convention to verify for each variant.
function multiply(a,b){
  return b.map((_,i)=>[0,1,2,3].reduce((s,j)=>s+a[i%4+j*4]*b[j+4*Math.floor(i/4)],0));
}
export function bake({scene:{nodes},groups},materials={}){
  const ids=new Map(nodes.map(n=>[n.name,n.index])),done=new Map(),visiting=new Set();
  check(ids.size===nodes.length,'duplicate node');
  const parents=new Map();
  for(const n of nodes)for(const name of n.children){
    check(ids.has(name)&&!parents.has(name),'missing or shared child '+name);
    parents.set(name,n.index);
  }
  function world(i){
    if(done.has(i))return done.get(i);
    check(!visiting.has(i)&&visiting.size<256,'cycle or depth');
    visiting.add(i);
    const n=nodes[i],m=n.matrix4x4;
    check(m.every(Number.isFinite)&&m[3]===0&&m[7]===0&&m[11]===0&&m[15]===1,'invalid affine matrix');
    const w=parents.has(n.name)?multiply(world(parents.get(n.name)),m):m;
    visiting.delete(i);done.set(i,w);return w;
  }
  nodes.forEach(n=>world(n.index));
  const min=[Infinity,Infinity,Infinity],max=min.map(v=>-v);
  check(groups.length,'no mesh');
  const baked=groups.map(g=>{
    const m=world(g.node),vertices=Buffer.from(g.vertices);
    for(let i=0;i<g.nv;i++){
      const xyz=[0,4,8].map(k=>g.vertices.readFloatLE(40*i+k));
      for(let j=0;j<3;j++){
        const v=Math.fround(xyz.reduce((s,x,k)=>s+x*m[j+4*k],m[12+j]));
        check(Number.isFinite(v),'nonfinite world position');
        min[j]=Math.min(min[j],v);max[j]=Math.max(max[j],v);
        vertices.writeFloatLE(v,40*i+4*j);
      }
    }
    return {...g,vertices};
  });
  let part=0;
  function* lines(){
    for(const l of objLines(baked)){
      yield l;
      if(l.startsWith('o ')){
        const id=baked[part++].material,name=materials[id]??'mat_'+id;
        check(/^[\w.-]+$/.test(name),'bad material');
        yield 'usemtl '+name+'\n';
      }
    }
  }
  return {obj:[...lines()].join(''),bounds:{min,max},triangles:groups.reduce((s,g)=>s+g.ni/3,0)};
}

// Fixed-width subset from Calmare/themelios-gamedata/data/3rd.yml.
// Stop at the first unknown operand layout. Do not scan arbitrary data as opcodes.
const formats={
  1:['Return'],3:['Goto',2],5:['Call',1,2],8:['Sleep',4],9:['FlagsOn',4],10:['FlagsOff',4],
  11:['FadeOut',4,4,1],12:['FadeIn',4,4],13:['FadeWait'],14:['CrossFade',4],
  25:['EventBegin',1],26:['EventEnd',1],29:['BgmPlay',1,1],30:['BgmResume'],32:['BgmStop',4],
  72:['NextFrame'],73:['Event',1,2],82:['TextStart',2],83:['TextEnd',2],86:['TextClose',1],
  88:['TextWait'],105:['CamLookChar',2,4],107:['CamZoom',-4,4],108:['CamRotate',-4,4],
  109:['CamLookPos',-4,-4,-4,4],162:['FlagSet',2],163:['FlagUnset',2]
};
export function script(b){
  const data=scene(b);
  return {...data,functions:data.functions.map(({start,end})=>{
    const ops=[];let stop=null,p=start;
    while(p<end){
      const offset=p,code=b[p++],fmt=formats[code];
      if(!fmt){stop={offset,code,reason:[84,91,92].includes(code)?'dialogue layout unverified':'unknown'};break;}
      const [name,...sizes]=fmt,args=[];
      for(const k of sizes){
        if(p+Math.abs(k)>end){stop={offset,code,reason:'truncated'};break;}
        args.push(k<0?b.readIntLE(p,-k):b.readUIntLE(p,k));p+=Math.abs(k);
      }
      if(stop)break;
      ops.push({offset,name,args});
    }
    const starts=new Set(ops.map(o=>o.offset));
    const unresolved=ops.filter(o=>o.name==='Goto'&&!starts.has(o.args[0]));
    return {start,end,ops,stop,unresolved};
  })};
}
export function timing(fn){
  check(fn&&!fn.stop&&fn.ops.at(-1)?.name==='Return','incomplete function');
  return fn.ops.slice(0,-1).map(({name,args:[ms,color,mode]})=>{
    check(ms>10&&ms<=3000,'unsupported time');
    if(name==='Sleep')return 'wait '+ms/1000;
    check(['FadeOut','FadeIn'].includes(name)&&color===0&&!mode,'unsupported timing instruction');
    return 'fade '+Number(name==='FadeOut')+' '+ms/1000;
  }).join('\n');
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [file,out]=process.argv.slice(2);
  check(out&&/\.(it3|bin|_sn)$/i.test(file),'node tools/bridge.mjs input.it3|input.bin new-dir');
  const b=fs.readFileSync(file);
  let report,obj,mtl;
  if(/\.it3$/i.test(file)){
    const mesh=inspectMeshes(b),result=bake(mesh);
    const ids=[...new Set(mesh.groups.map(g=>g.material))];
    mtl=ids.map(id=>'newmtl mat_'+id+'\nKd 0.78 0.82 0.86\n').join('');
    obj=result.obj;
    report={bounds:result.bounds,triangles:result.triangles,nodes:mesh.scene.nodes,unsupported:mesh.unsupported};
  }else report=script(b);
  fs.mkdirSync(out);
  if(obj){fs.writeFileSync(join(out,'world.obj'),obj);fs.writeFileSync(join(out,'world.mtl'),mtl);}
  fs.writeFileSync(join(out,'report.json'),JSON.stringify(report,null,2));
}
