#pragma once
#include "content.hpp"
#include <future>
#include <chrono>
#include <memory>
struct Model{
    struct V{float x,y,z;Point uv;bool textured=false;};
    std::string diffuse;
    struct Face{V a,b,c;int rgb;std::string node;};
    std::vector<Face> tris;
    Model(std::string obj,std::string mtl){
        std::vector<V> points;
        std::vector<Point> coords;
        std::string mapped,material;
        std::map<std::string,int> colors;
        std::string name,node;
        int col=0xffffff;
        records(mtl,[&](auto k,std::istream& s){
            if(k=="newmtl")s>>name;
            else if(k=="map_Kd"){
                requireData(diffuse.empty(),"one texture per model");
                s>>diffuse;
                requireData(diffuse.find_first_not_of("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-.")==std::string::npos&&diffuse.size()>4&&diffuse.substr(diffuse.size()-4)==".png","texture filename");
                mapped=name;
            }else if(k=="Kd"){
                int rgb=0;
                for(int i=0;i<3;i++){
                    float v=0;s>>v;requireData(v>=0&&v<=1,"material");
                    rgb=(rgb<<8)|int(255*v+.5f);
                }
                colors[name]=rgb;
            }else throw std::runtime_error("unsupported MTL "+k);
        });
        records(obj,[&](auto k,std::istream& s){
            if(k=="v"){
                V p{};s>>p.x>>p.y>>p.z;points.push_back(p);
            }else if(k=="vt"){Point uv;s>>uv.x>>uv.z;uv.z=1-uv.z;coords.push_back(uv);}
            else if(k=="o"||k=="g")s>>node;
            else if(k=="usemtl"){s>>material;col=colors.at(material);}
            else if(k=="f"){
                std::vector<V> f;std::string token;
                while(s>>token){
                    std::istringstream entry(token);int i=0;entry>>i;
                    requireData(i>0&&i<=int(points.size()),"OBJ bounds");
                    V p=points[i-1];
                    if(entry.peek()==47){
                        entry.get();int t=0;entry>>t;
                        requireData(t>0&&t<=int(coords.size()),"OBJ UV");
                        p.uv=coords[t-1];p.textured=!mapped.empty()&&mapped==material;
                    }
                    requireData(entry.eof()&&(!f.size()||f[0].textured==p.textured),"OBJ token");
                    f.push_back(p);
                }
                requireData(s.eof()&&f.size()>=3&&f.size()<=16,"OBJ face");
                s.clear();
                for(size_t j=2;j<f.size();j++)tris.push_back({f[0],f[j-1],f[j],col,node});
            }else throw std::runtime_error("unsupported OBJ "+k);
        });
        requireData(!tris.empty(),"empty OBJ");
    }
};
struct ModelCache{
    std::future<std::shared_ptr<Model>> task;
    std::shared_ptr<Model> cached;
    bool failed=false;
    template<class Read>void preload(Read read){
        if(!task.valid()&&!cached&&!failed)
            task=std::async(std::launch::async,[read]{
                return std::make_shared<Model>(read("beacon.obj"),read("beacon.mtl"));
            });
    }
    bool poll(){
        if(!task.valid()||task.wait_for(std::chrono::milliseconds(0))!=std::future_status::ready)return false;
        try{cached=task.get();}catch(const std::exception&){failed=true;}
        return true;
    }
    void release(){cached.reset();failed=false;}
};

