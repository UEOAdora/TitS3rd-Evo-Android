#pragma once
#include <array>
// CPU skinning for animated props. Copy compact animation data so cgltf buffers can be freed.
struct SkinRig{
    using Matrix=std::array<float,16>;
    struct Joint{
        int parent=-1;
        Matrix inverse{};
        cgltf_node pose{};
    };
    struct Track{
        int joint;
        cgltf_animation_path_type path;
        bool step;
        std::vector<float> times;
        std::vector<std::array<float,4>> samples;
    };
    struct Influence{P rest;unsigned joints[4];float weights[4];};
    int first=0;
    float duration=0;
    std::vector<Joint> bones;
    std::vector<int> order;
    std::vector<Track> tracks;
    std::vector<Influence> influences;
    static void check(bool ok){if(!ok)throw std::runtime_error("unsupported skin data");}
    static Matrix product(const Matrix& a,const Matrix& b){
        Matrix out{};
        for(int i=0;i<16;i++)for(int k=0;k<4;k++)out[i]+=a[(i%4)+4*k]*b[(i/4)*4+k];
        return out;
    }
    SkinRig(const cgltf_data& d,const cgltf_skin& s,int start):first(start){
        check(s.joints_count&&s.joints_count<=128);
        auto index=[&](cgltf_node* n){
            for(size_t i=0;i<s.joints_count;i++)if(s.joints[i]==n)return int(i);
            return -1;
        };
        for(size_t i=0;i<s.joints_count;i++){
            auto n=s.joints[i];
            Joint b;b.parent=index(n->parent);cgltf_node_transform_local(n,b.pose.matrix);
            b.pose.has_matrix=n->has_matrix;
            std::copy_n(n->translation,3,b.pose.translation);std::copy_n(n->rotation,4,b.pose.rotation);std::copy_n(n->scale,3,b.pose.scale);
            b.pose.parent=nullptr;b.pose.name=nullptr;b.pose.children=nullptr;b.pose.children_count=0;
            if(n->parent&&b.parent<0){
                Matrix root;cgltf_node_transform_world(n->parent,root.data());
                for(int j=0;j<16;j++)check(fabsf(root[j]-float(j%5==0))<.00001f);
            }
            if(s.inverse_bind_matrices)check(i<s.inverse_bind_matrices->count&&cgltf_accessor_read_float(s.inverse_bind_matrices,i,b.inverse.data(),16));
            else for(int k=0;k<16;k+=5)b.inverse[k]=1;
            bones.push_back(b);order.push_back(int(i));
        }
        auto depth=[&](int i){int k=0;while(i!=-1){check(++k<=128);i=bones[i].parent;}return k;};
        std::sort(order.begin(),order.end(),[&](int a,int b){return depth(a)<depth(b);});
        if(!d.animations_count)return;
        auto& clip=d.animations[0];
        for(size_t i=0;i<clip.channels_count;i++){
            auto& c=clip.channels[i];int j=index(c.target_node);if(j<0)continue;
            auto& a=*c.sampler;
            check(!bones[j].pose.has_matrix&&a.input->count&&a.input->count==a.output->count&&a.input->count<=65536);
            check(a.interpolation==cgltf_interpolation_type_step||a.interpolation==cgltf_interpolation_type_linear);
            Track t{j,c.target_path,a.interpolation==cgltf_interpolation_type_step,{},{}};
            check(t.path==cgltf_animation_path_type_rotation||t.path==cgltf_animation_path_type_translation||t.path==cgltf_animation_path_type_scale);
            for(size_t k=0;k<a.input->count;k++){
                float time;std::array<float,4> v{};
                check(cgltf_accessor_read_float(a.input,k,&time,1)&&cgltf_accessor_read_float(a.output,k,v.data(),4));
                check(std::isfinite(time)&&time>=0&&(!k||time>t.times.back()));
                for(float value:v)check(std::isfinite(value));
                t.times.push_back(time);t.samples.push_back(v);duration=std::max(duration,time);
            }
            tracks.push_back(std::move(t));
        }
    }
    void add(P rest,cgltf_accessor* joints,cgltf_accessor* weights,size_t i){
        Influence v{rest,{},{}};
        check(joints&&weights&&i<joints->count&&i<weights->count&&cgltf_accessor_read_uint(joints,i,v.joints,4)&&cgltf_accessor_read_float(weights,i,v.weights,4));
        float sum=0;
        for(int k=0;k<4;k++){check(v.joints[k]<bones.size()&&v.weights[k]>=0);sum+=v.weights[k];}
        check(std::isfinite(sum)&&sum>0);for(auto& w:v.weights)w/=sum;
        influences.push_back(v);
    }
    void update(float seconds,std::vector<SurfaceVertex>& vertices){
        float time=duration?fmodf(seconds,duration):0;
        for(auto& t:tracks){
            auto& node=bones[t.joint].pose;
            size_t right=std::upper_bound(t.times.begin(),t.times.end(),time)-t.times.begin();
            size_t a=right?right-1:0,b=std::min(right,t.times.size()-1);
            float u=(t.step||a==b)?0:(time-t.times[a])/(t.times[b]-t.times[a]);
            const auto &v=t.samples[a],&w=t.samples[b];
            bool rot=t.path==cgltf_animation_path_type_rotation;
            float* dst=rot?node.rotation:t.path==cgltf_animation_path_type_translation?node.translation:node.scale;
            float left=1-u,next=u;
            if(rot){
                float dot=0;for(int i=0;i<4;i++)dot+=v[i]*w[i];
                if(fabsf(dot)<.9995f){
                    float angle=acosf(fabsf(dot));left=sinf(left*angle)/sinf(angle);next=sinf(u*angle)/sinf(angle);
                }
                if(dot<0)next=-next;
            }
            for(int i=0;i<(rot?4:3);i++)dst[i]=left*v[i]+next*w[i];
            if(rot){float len=0;for(int i=0;i<4;i++)len+=dst[i]*dst[i];if(len>0)for(int i=0;i<4;i++)dst[i]/=sqrtf(len);}
        }
        std::array<Matrix,128> global,palette;
        for(int i:order){
            auto& j=bones[i];cgltf_node_transform_local(&j.pose,global[i].data());
            if(j.parent>=0)global[i]=product(global[j.parent],global[i]);
            palette[i]=product(global[i],j.inverse);
        }
        for(size_t i=0;i<influences.size();i++){
            auto& v=influences[i];P p{};
            for(int k=0;k<4;k++)if(v.weights[k]){
                auto& m=palette[v.joints[k]];
                auto axis=[&](int j){return v.weights[k]*(m[j]*v.rest.x+m[j+4]*v.rest.y+m[j+8]*v.rest.z+m[j+12]);};
                p.x+=axis(0);p.y+=axis(1);p.z+=axis(2);
            }
            vertices[first+i].p=p;
        }
    }
};
