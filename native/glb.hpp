#pragma once
#include <memory>
#include <vector>
#include <map>
#include <cmath>
#include <stdexcept>
#include <string>
#include <algorithm>
#define CGLTF_IMPLEMENTATION
#include "../third_party/cgltf.h"

// Static GLB scenes, Y up. Only the active scene and embedded buffer are used.
struct P{float x,y,z;};
struct SurfaceVertex{P p;float r,g,b,a,u,v;};
#include "skin.hpp"
struct Terrain{
    std::vector<SkinRig> rigs;
    struct Range{int first,count,image;float cutoff;bool blend;bool cover=false;
        P delta{};float cycle=0;};
    struct Face{P a,b,c;float inv;};
    std::vector<Face> ground;
    std::vector<SurfaceVertex> vertices;
    std::vector<Range> draws;
    std::vector<std::string> images;
    static void need(bool ok,const char* msg){if(!ok)throw std::runtime_error(msg);}
    static float cross(P a,P b,P c){return (b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x);}
    bool sample(float x,float z,float& height,float ref=1e7f)const{
        P p{x,0,z};
        bool found=false;
        for(const auto& t:ground){
            float a=cross(p,t.b,t.c)*t.inv,b=cross(p,t.c,t.a)*t.inv,c=1-a-b;
            if(std::min({a,b,c})<-.00001f)continue;
            float y=a*t.a.y+b*t.b.y+c*t.c.y;
            if(!found||fabsf(y-ref)<fabsf(height-ref))height=y;
            found=true;
        }
        return found;
    }
    float floorAt(float x,float z)const{float h=0;sample(x,z,h);return h;}
    bool fits(float x,float z,float& y,float ref=1e7f)const{
        if(!sample(x,z,y,ref))return false;
        for(float d:{-.24f,.24f}){
            float h=0;
            if(!sample(x+d,z,h,y)||fabsf(h-y)>.21f||!sample(x,z+d,h,y)||fabsf(h-y)>.21f)return false;
        }
        return true;
    }
    struct Placement{std::string file;P pos{};float yaw=0;int direction=0;};
    void place(const Terrain& prop,const Placement& at,int textureBase){
        int first=int(vertices.size());
        // Static skinning has already been applied by the Terrain constructor.
        for(const auto& rig:prop.rigs)need(rig.tracks.empty(),"animated prop rig");
        need(vertices.size()+prop.vertices.size()<=3000000,"prop budget");
        float a=at.yaw*.01745329252f,c=cosf(a),s=sinf(a);
        for(auto v:prop.vertices){
            auto p=v.p;
            v.p={at.pos.x+c*p.x+s*p.z,at.pos.y+p.y,at.pos.z-s*p.x+c*p.z};
            vertices.push_back(v);
        }
        for(auto r:prop.draws){
            r.first+=first;
            if(r.image>=0)r.image+=textureBase;
            r.cycle*=at.direction;
            draws.push_back(r);
        }
    }
    explicit Terrain(const std::string& bytes,bool prop=false,bool escalator=false){
        cgltf_options options{};
        options.type=cgltf_file_type_glb;
        cgltf_data* raw=nullptr;
        need(cgltf_parse(&options,bytes.data(),bytes.size(),&raw)==cgltf_result_success,"parse GLB");
        std::unique_ptr<cgltf_data,decltype(&cgltf_free)> doc(raw,cgltf_free);
        auto& d=*raw;
        need(d.buffers_count==1&&!d.buffers[0].uri&&d.bin&&d.bin_size>=d.buffers[0].size,"embedded GLB required");
        need(cgltf_load_buffers(&options,raw,nullptr)==cgltf_result_success&&cgltf_validate(raw)==cgltf_result_success,"invalid GLB");
        need(d.nodes_count<=16384&&d.images_count<=128,"scene limits");
        std::map<cgltf_image*,int> slots;
        for(size_t i=0;i<d.nodes_count;i++){
            auto& n=d.nodes[i];
            if(!n.mesh)continue;
            if(prop&&n.name&&std::string(n.name).rfind("ED_atari",0)==0)continue;
            auto root=&n;
            for(int level=0;root->parent;level++){need(level<128,"node depth");root=root->parent;}
            if(d.scene&&std::find(d.scene->nodes,d.scene->nodes+d.scene->nodes_count,root)==d.scene->nodes+d.scene->nodes_count)continue;
            if(n.skin)rigs.emplace_back(d,*n.skin,int(vertices.size()));
            bool walk=n.name&&std::string(n.name).rfind("Walk_",0)==0;
            float m[16];cgltf_node_transform_world(&n,m);
            for(size_t j=0;j<n.mesh->primitives_count;j++){
                const auto& prim=n.mesh->primitives[j];
                need(prim.type==cgltf_primitive_type_triangles&&!prim.has_draco_mesh_compression&&!prim.targets_count,"static triangle mesh required");
                auto attr=[&](cgltf_attribute_type t){
                    for(size_t k=0;k<prim.attributes_count;k++){
                        auto& a=prim.attributes[k];
                        if(a.type==t&&!a.index)return a.data;
                    }
                    return (cgltf_accessor*)nullptr;
                };
                auto joints=attr(cgltf_attribute_type_joints),weights=attr(cgltf_attribute_type_weights);
                auto pos=attr(cgltf_attribute_type_position),uv=attr(cgltf_attribute_type_texcoord),col=attr(cgltf_attribute_type_color);
                need(pos&&pos->type==cgltf_type_vec3&&(!uv||uv->type==cgltf_type_vec2)&&(!col||col->type==cgltf_type_vec4||col->type==cgltf_type_vec3),"attributes");
                const size_t count=prim.indices?prim.indices->count:pos->count;
                need(count&&count%3==0&&count<=3000000-vertices.size(),"GLB vertex budget");
                Range r{int(vertices.size()),int(count),-1,0,false};
                // The two escalators share a linear, two-key translation per step.
                if(escalator&&d.animations_count){
                    auto& clip=d.animations[0];
                    for(size_t ci=0;ci<clip.channels_count;ci++){
                        auto& channel=clip.channels[ci];
                        if(channel.target_node!=&n||channel.target_path!=cgltf_animation_path_type_translation)continue;
                        auto& anim=*channel.sampler;
                        float start[3],end[3];
                        need(anim.input->count==2&&anim.output->count==2&&
                             cgltf_accessor_read_float(anim.input,1,&r.cycle,1)&&r.cycle>0&&
                             cgltf_accessor_read_float(anim.output,0,start,3)&&
                             cgltf_accessor_read_float(anim.output,1,end,3),"step animation");
                        r.delta={end[0]-start[0],end[1]-start[1],end[2]-start[2]};
                    }
                }
                r.cover=n.name&&(std::string(n.name)=="Walk_Bridge"||std::string(n.name)=="BridgeRails");
                float factor[4]={1,1,1,1};
                if(auto mat=prim.material){
                    r.blend=mat->alpha_mode==cgltf_alpha_mode_blend;
                    if(mat->alpha_mode==cgltf_alpha_mode_mask)r.cutoff=mat->alpha_cutoff;
                    auto& pbr=mat->pbr_metallic_roughness;
                    if(mat->has_pbr_metallic_roughness)std::copy_n(pbr.base_color_factor,4,factor);
                    if(auto tex=pbr.base_color_texture.texture){
                        auto im=tex->image;
                        need(uv&&im&&im->buffer_view&&im->mime_type&&std::string(im->mime_type)=="image/png"&&!pbr.base_color_texture.texcoord&&!pbr.base_color_texture.has_transform,"embedded PNG and TEXCOORD_0 required");
                        if(!slots.count(im)){
                            slots[im]=int(images.size());
                            auto view=im->buffer_view;
                            images.emplace_back(reinterpret_cast<const char*>(cgltf_buffer_view_data(view)),view->size);
                        }
                        r.image=slots[im];
                    }
                }
                for(size_t k=0;k<count;k++){
                    auto id=prim.indices?cgltf_accessor_read_index(prim.indices,k):k;
                    float v[3],t[2]={},c[4]={1,1,1,1};
                    need(id<pos->count&&cgltf_accessor_read_float(pos,id,v,3)&&(!uv||cgltf_accessor_read_float(uv,id,t,2))&&(!col||cgltf_accessor_read_float(col,id,c,4)),"mesh read");
                    auto coord=[&](int axis){
                        float val=m[axis]*v[0]+m[axis+4]*v[1]+m[axis+8]*v[2]+m[axis+12];
                        need(fabsf(val)<1e6,"world coordinate");return val;
                    };
                    P p{coord(0),coord(1),coord(2)};
                    if(n.skin){need(!walk,"animated ground");rigs.back().add({v[0],v[1],v[2]},joints,weights,id);}
                    for(int l=0;l<4;l++)c[l]*=factor[l];
                    vertices.push_back({p,c[0],c[1],c[2],c[3],t[0],t[1]});
                    if(walk&&k%3==2){
                        P a=vertices[vertices.size()-3].p,b=vertices[vertices.size()-2].p;
                        float det=cross(a,b,p);
                        if(fabsf(det)>1e-6f){
                            float sx=((b.y-a.y)*(p.z-a.z)-(p.y-a.y)*(b.z-a.z))/det;
                            float sz=((b.x-a.x)*(p.y-a.y)-(p.x-a.x)*(b.y-a.y))/det;
                            if(sx*sx+sz*sz<=.64f)ground.push_back({a,b,p,1/det});
                        }
                    }
                }
                draws.push_back(r);
            }
        }
        for(auto& rig:rigs)rig.update(0,vertices);
        need(!vertices.empty(),"empty GLB");
        std::stable_partition(draws.begin(),draws.end(),[](auto& r){return !r.blend;});
    }
};
