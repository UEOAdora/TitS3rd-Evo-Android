import {parseIt3} from './it3.mjs';
import {buildIt3Glb} from './it3-gltf.mjs';
import {itpToRgba} from './itp.mjs';
import {encodePngRgba} from './png.mjs';

// Fixed establishing views of the user's maps. Same Y-up coordinates as the native player.
export const views={
 e1100:[0,1,0,55],e1110:[1,1,29,21],e1111:[1,1,13,15],e1210:[4,1,7,17],
 e0700:[0,5,0,22,3.14],e0710:[89,1,47,16],t4105:[83,2,143,34],t4131:[0,1,8,16],
 t4145:[-78,1,20,15],t4144:[1,-1,18,21],e0900:[10,2,-15,35],
 t4152:[-79,2,14,21],t4151:[79,1,15,21],t4404:[0,1,26,22],u7004:[0,-11,-99,35]
};
export function stage(bytes,[cx,cy,cz,span,angle=.24],width=960){
 const height=width*9/16,scale=width/span;
 const model=parseIt3(bytes,{decodeMeshes:true,decodeMaterials:true,decodeTextures:true,decodeBones:true,decodeAnimations:true});
 const bin=buildIt3Glb(model,{excludeCollisionNodes:true}).glb;
 const end=20+bin.readUInt32LE(12),g=JSON.parse(bin.subarray(20,end));
 const textures=model.textures.map(t=>itpToRgba(t.itp));
 const rgba=Buffer.alloc(width*height*4),depth=new Float32Array(width*height).fill(-Infinity);
 for(let i=0;i<depth.length;i++)rgba.writeUInt32BE(0x172939ff,4*i);
 function read(index){
   const a=g.accessors[index],v=g.bufferViews[a.bufferView];
   const Type={5121:Uint8Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array}[a.componentType];
   return new Type(bin.buffer,bin.byteOffset+end+8+(v.byteOffset||0)+(a.byteOffset||0),v.byteLength/Type.BYTES_PER_ELEMENT);
 }
 const c=Math.cos(angle),s=Math.sin(angle);
 for(const mesh of g.meshes)for(const p of mesh.primitives){
   const a=p.attributes,pos=read(a.POSITION),uv=read(a.TEXCOORD_0),color=read(a.COLOR_0),ix=read(p.indices);
   const tex=g.materials[p.material]?.pbrMetallicRoughness.baseColorTexture;
   if(!tex)continue;
   const t=textures[g.textures[tex.index].source];
   const pts=[];
   for(let i=0;i<pos.length;i+=3){
     const x=pos[i]-cx,y=pos[i+1]-cy,z=pos[i+2]-cz,d=x*s+z*c;
     pts.push([width/2+(x*c-z*s)*scale,height/2-(d*.65+y*.76)*scale,y*.65-d*.76]);
   }
   for(let i=0;i<ix.length;i+=3){
     const u=ix[i],v=ix[i+1],w=ix[i+2],A=pts[u],B=pts[v],C=pts[w];
     const dx=B[0]-A[0],dy=B[1]-A[1],ex=C[0]-A[0],ey=C[1]-A[1],det=dx*ey-dy*ex;
     if(Math.abs(det)<.01)continue;
     const x0=Math.max(0,Math.ceil(Math.min(A[0],B[0],C[0]))),x1=Math.min(width-1,Math.max(A[0],B[0],C[0]));
     const y0=Math.max(0,Math.ceil(Math.min(A[1],B[1],C[1]))),y1=Math.min(height-1,Math.max(A[1],B[1],C[1]));
     for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
       const b=((x-A[0])*ey-(y-A[1])*ex)/det,d=((y-A[1])*dx-(x-A[0])*dy)/det,h=1-b-d;
       if(b<0||d<0||h<0)continue;
       const j=y*width+x,z=A[2]*h+B[2]*b+C[2]*d;
       if(depth[j]>=z)continue;
       const tx=uv[2*u]*h+uv[2*v]*b+uv[2*w]*d,ty=uv[2*u+1]*h+uv[2*v+1]*b+uv[2*w+1]*d;
       const off=4*(Math.floor((tx-Math.floor(tx))*t.width)+t.width*Math.floor((ty-Math.floor(ty))*t.height));
       if(t.rgba[off+3]<90)continue;
       depth[j]=z;
       for(let k=0;k<3;k++)rgba[j*4+k]=Math.min(255,t.rgba[off+k]*(color[u*4+k]*h+color[v*4+k]*b+color[w*4+k]*d)/180);
     }
   }
 }
 return encodePngRgba(width,height,rgba);
}
