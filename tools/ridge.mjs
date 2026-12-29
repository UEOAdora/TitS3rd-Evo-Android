import {encodePngRgba} from './png.mjs';
// Original low-poly island shrine. Each primitive is an indexed, interleaved buffer.
export function ridge(){
 const doc={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{name:'Ridge',children:[]}],meshes:[],accessors:[],bufferViews:[],materials:[],images:[],textures:[]};
 const parts=[];let bytes=0;
 function view(b){
   const pad=(4-b.length%4)%4,idx=doc.bufferViews.push({buffer:0,byteOffset:bytes,byteLength:b.length})-1;
   parts.push(b,Buffer.alloc(pad));bytes+=b.length+pad;return idx;
 }
 for(const kind of [0,1,2]){
   const img=Buffer.alloc(128*128*4);
   for(let y=0;y<128;y++)for(let x=0;x<128;x++){
     let rgb;
     if(kind===0){
       const n=Math.sin(Math.floor(x/4)*12+Math.floor(y/4)*71);
       rgb=n>.89?0x8dbd72:n<-.82?0x61a674:0x75b375;
     }else if(kind===1){
       const k=x%16;
       rgb=k<2?0x754339:k===2?0xffcf80:(y+Math.floor(x/16)*13)%41<2?0xc77d49:0xe9a65f;
     }else{
       const k=(y+Math.round(Math.sin(x*.17)*2)+Math.floor(x/64)*13)%32;
       rgb=k<2&&x%41<24?0x6ccdc4:k<6?0x3094a0:0x288c9b;
     }
     img.writeUInt32BE(rgb*256+255,(y*128+x)*4);
   }
   doc.images.push({mimeType:'image/png',bufferView:view(encodePngRgba(128,128,img))});
   doc.textures.push({source:kind});
 }
 for(let i=0;i<4;i++)doc.materials.push({name:['Moss','Cedar','Lagoon','Paint'][i],doubleSided:true,
   pbrMetallicRoughness:{...(i<3?{baseColorTexture:{index:i}}:{}),metallicFactor:0,roughnessFactor:1}});
 let data=[],idx=[];
 function tri(a,b,c,color,light=1,uv=[[0,0],[0,1],[1,1]]){
   [a,b,c].forEach((p,i)=>{idx.push(data.length/9);data.push(...p,...uv[i],...[16,8,0].map(n=>((color>>n)&255)*light/255),1);});
 }
 function quad(a,b,c,d,color,l=1,s=1,t=1){
   tri(a,b,c,color,l,[[0,0],[0,t],[s,t]]);tri(c,d,a,color,l,[[s,t],[s,0],[0,0]]);
 }
 function flat(x,z,y,w,d,color=0xffffff,rise=0,s=1,t=1){
   quad([x,y,z],[x,y,z+d],[x+w,y+rise,z+d],[x+w,y+rise,z],color,1,s,t);
 }
 function box(x,y,z,w,h,d,c){
   const a=x-w/2,b=x+w/2,f=z+d/2,k=z-d/2;
   flat(a,k,y+h,w,d,c);
   for(const xx of [a,b])quad([xx,y,f],[xx,y+h,f],[xx,y+h,k],[xx,y,k],c,.64);
   for(const zz of [k,f])quad([a,y,zz],[a,y+h,zz],[b,y+h,zz],[b,y,zz],c,.82);
 }
 function ring(x,y,z,r,s,h,c,n=8){
   const edge=(k,rad,dy)=>[x+Math.cos(k*2*Math.PI/n)*rad,y+dy,z+Math.sin(k*2*Math.PI/n)*rad];
   for(let i=0;i<n;i++){
     const a=edge(i,s,h),b=edge(i+1,s,h);
     quad(edge(i,r,0),a,b,edge(i+1,r,0),c,.82-.17*Math.cos(i*2*Math.PI/n));
     if(s)tri(a,b,[x,y+h,z],c);
   }
 }
 function emit(name,material,translation=[0,0,0]){
   const v=view(Buffer.from(new Float32Array(data).buffer));doc.bufferViews[v].byteStride=36;
   const acc=(offset,type)=>doc.accessors.push({bufferView:v,byteOffset:offset,componentType:5126,count:data.length/9,type})-1;
   const POSITION=acc(0,'VEC3'),TEXCOORD_0=acc(12,'VEC2'),COLOR_0=acc(20,'VEC4');
   const xyz=[0,1,2].map(i=>data.filter((_,k)=>k%9===i));
   Object.assign(doc.accessors[POSITION],{min:xyz.map(a=>Math.min(...a)),max:xyz.map(a=>Math.max(...a))});
   const indices=doc.accessors.push({bufferView:view(Buffer.from(new Uint16Array(idx).buffer)),componentType:5123,type:'SCALAR',count:idx.length})-1;
   const mesh=doc.meshes.push({primitives:[{attributes:{POSITION,TEXCOORD_0,COLOR_0},indices,material}]})-1;
   doc.nodes[0].children.push(doc.nodes.push({name,mesh,translation})-1);data=[];idx=[];
 }
 flat(-38,-36,-1.45,76,72,0xffffff,0,11,11);emit('Sea',2);
 flat(-10,-5,0,8,10,0xffffff,0,2,2);emit('Walk_West',0);
 flat(0,-5,0,8,10,0xffffff,0,2,2);emit('Walk_East',0,[2,1.4,0]);
 flat(-2,-1.35,0,4,2.7,0xffffff,1.4,1,1);emit('Walk_Bridge',1);
 for(let side of [-1,1]){
   const y=side>0?1.4:0;
   box(side*6,-1.6,0,8,y+1.55,10,0x925e48);
   box(side*6,y-.42,0,8.06,.37,10.06,0x468355);
   for(let i=0;i<5;i++)box(side*(2.55+i*1.34),y+.004,0,1.20,.016,1.54,i%2?0xe8cd94:0xf4dfa8);
   for(let i=0;i<6;i++){
     if(side>0&&i>=3)continue;
     const x=side*(2.9+i*1.22),z=-3.9+.46*Math.sin(15*i),h=2.4+Math.sin(i*35)*.65;
     ring(x,y,z,.19,.15,h*.6,0x764536);
     for(let j=0;j<3;j++)ring(x,y+h*(.22+.2*j),z,1.03-.19*j,.04,h*.58,[0x235e57,0x328465,0x59a762][j],7);
   }
   for(let i=0;i<16;i++){
     const x=side*(2.5+i*.45),z=3.93+.28*Math.sin(i*18);
     ring(x,y,z,.52,.22,.4+.27*Math.sin(i*3),i%2?0x3d9067:0x519d5a,6);
     if(i%3===1)ring(x,y+.4,z,.15,.08,.2,0xffbc49,5);
   }
   for(const z of [-1.37,1.37]){
     const x=side*2;
     box(x,y,z,.22,1.02,.22,0x9d4731);
     box(x,y+1,z,.31,.14,.31,0xffc363);
     box(x,y+1.14,z,.24,.34,.24,0xffedac);
     ring(x,y+1.48,z,.32,.04,.21,0x23394b,4);
   }
   for(let i=0;i<14;i++){
     const x=side*(3+i*.55),z=-7+Math.sin(i*15)*.56;
     ring(x,-1.5,z,1.7,.53,1.7+Math.cos(i)*.65,0x39797b,6);
   }
 }
 emit('Shore',3);
 flat(-2,2,-.0,2,1.3,0xf6c896,-1.14,1,1);
 flat(0,-2.9,-1.14,1.5,6.2,0xf6c896,0,1,2);
 emit('Walk_Lower',1);
 for(const z of [-1.34,1.34]){
   for(const y of [.46,.86])for(let i=0;i<20;i++)box(-1.9+i*.2,y+.07*i,z,.22,.11,.12,0xb94b31);
   for(let i=1;i<4;i++)box(i-2,i*.35,z,.12,.88,.12,0xb94b31);
 }
 emit('BridgeRails',3);
 for(const x of [5.85,8.65]){
   box(x,1.4,-1.85,.33,3.3,.33,0xe64c36);
   box(x,1.4,-1.85,.52,.46,.52,0x31485a);
   box(x,3.72,-1.85,.44,.12,.44,0x623134);
   const a=x<7?x+.46:x-.46;
   ring(a,3.16,-1.85,.12,.21,.33,0xff9236);
   ring(a,3.49,-1.85,.21,.12,.22,0xffec8b);
   ring(a,2.94,-1.85,.03,.03,.22,0xf54c32);
 }
 box(7.25,3.8,-1.85,4.3,.20,.34,0xff6937);
 box(7.25,4.36,-1.85,4.8,.28,.46,0xb2392b);
 box(7.25,4.64,-1.85,5.18,.21,.76,0x283d53);
 box(7.25,3.72,-1.56,.60,.78,.23,0xfeb84e);
 box(7.25,3.79,-1.42,.46,.63,.04,0x304652);
 for(const sign of [-1,1]){
   for(let i=0;i<4;i++)box(7.25+sign*(2.25+i*.15),4.67+i*i*.022,-1.85,.2,.18,.76,0x283d53);
   for(let i=0;i<7;i++){
     const x=sign*(2.76+i*1.02),y=sign>0?1.4:0;
     ring(x,-1.5,5.03,.69,.45,1.27+y+.2*Math.cos(i*4),i%2?0x526975:0x637b7d,6);
     ring(x,-1.45,5.05,.96,.93,.04,0x74c7bc,7);
   }
 }
 for(let i=0;i<8;i++)box(-8.92-i*.32,-.22,0,.307,.26,2.45,0xb67449);
 for(const z of [-1.17,1.17]){
   box(-9.1,-1.44,z,.24,2.3,.24,0x694435);
   box(-9.1,.86,z,.29,.34,.29,0xffcf60);
 }
 for(let i=0;i<3;i++)for(const k of [-1,1])quad([-8.8+i*.48,.046,0],[-8.52+i*.48,.046,.4*k],[-8.38+i*.48,.046,.4*k],[-8.66+i*.48,.046,0],0xfffbd6);
 box(-3.2,0,-1.68,.1,3.45,.1,0x483731);
 ring(-3.2,3.45,-1.68,.14,.05,.18,0xffce63);
 emit('LanternGate',3);
 // Two joints control a hanging pennant. Its root is fixed to the pole.
 quad([0,0,0],[0,-.75,0],[.65,-.75,0],[.65,0,0],0xea5037);
 tri([.65,0,0],[.65,-.75,0],[1.55,-.38,0],0xffc557);
 const weights=[],joints=[];
 for(let i=0;i<idx.length;i++){
   const amount=Math.min(1,data[9*i]/1.55);
   joints.push(0,1,0,0);weights.push(1-amount,amount,0,0);
 }
 emit('Pennant',3);
 const prop=doc.nodes.length-1;
 const array=(a,type,count,componentType=5126)=>doc.accessors.push({bufferView:view(Buffer.from(a.buffer)),type,count,componentType})-1;
 const attrs=doc.meshes.at(-1).primitives[0].attributes;
 attrs.JOINTS_0=array(new Uint8Array(joints),'VEC4',joints.length/4,5121);
 attrs.WEIGHTS_0=array(new Float32Array(weights),'VEC4',weights.length/4);
 const base=doc.nodes.push({name:'Pole',translation:[-3.2,3.33,-1.68]})-1;
 const tip=doc.nodes.push({name:'Gust'})-1;
 doc.nodes[base].children=[tip];doc.nodes[0].children.push(base);doc.nodes[prop].skin=0;
 doc.skins=[{skeleton:base,joints:[base,tip]}];
 const times=array(new Float32Array([0,.45,.9,1.35,1.8]),'SCALAR',5);
 Object.assign(doc.accessors[times],{min:[0],max:[1.8]});
 const rotations=array(new Float32Array([-.28,.23,-.15,.32,-.28].flatMap(a=>[0,0,Math.sin(a/2),Math.cos(a/2)])),'VEC4',5);
 doc.animations=[{name:'Breeze',samplers:[{input:times,output:rotations,interpolation:'LINEAR'}],
   channels:[{sampler:0,target:{node:tip,path:'rotation'}}]}];
 const bin=Buffer.concat(parts);doc.buffers=[{byteLength:bin.length}];
 let json=JSON.stringify(doc);json+=' '.repeat((4-json.length%4)%4);
 const u=x=>{const b=Buffer.alloc(4);b.writeUInt32LE(x);return b;};
 return Buffer.concat([Buffer.from('glTF'),u(2),u(28+json.length+bin.length),u(json.length),Buffer.from('JSON'+json),u(bin.length),Buffer.from('BIN\0'),bin]);
}
