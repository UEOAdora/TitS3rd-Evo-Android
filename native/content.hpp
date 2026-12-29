#pragma once
#include "glb.hpp"
#include "eval.hpp"
#include "atlas.hpp"
#include <algorithm>
#include <array>
#include <cmath>
#include <fstream>
#include <iomanip>
#include <map>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>

struct Point{float x=0,z=0;};
struct Rect{float l,t,r,b;};
enum Action{None,Talk,Open,Enter,Leave};
struct Trigger{Action kind;Point p;float radius;std::string label;};
struct Layout{
    std::string model,entry,exit;
    std::shared_ptr<Terrain> terrain;
    int id=-1;
    Point bounds,spawn,house;
    float facing=0,river=0;
    std::vector<Point> trees;
    std::vector<Rect> blocks;
    std::vector<Trigger> triggers;
    const Trigger* find(Action k)const{
        for(auto& t:triggers)if(t.kind==k)return &t;
        return nullptr;
    }
    bool walk(float x,float z,float ref=1e7f)const{
        if(!(fabsf(x)<=bounds.x&&fabsf(z)<=bounds.z))return false;
        float h=0;
        if(terrain&&!terrain->fits(x,z,h,ref))return false;
        for(auto b:blocks)if(x>b.l&&x<b.r&&z>b.t&&z<b.b)return false;
        for(auto p:trees)if(hypotf(x-p.x,z-p.z)<.69f)return false;
        for(auto& t:triggers){
            if(t.kind==Talk&&hypotf(x-t.p.x,z-t.p.z)<.66f)return false;
            if(t.kind==Open&&fabsf(x-t.p.x)<.9f&&fabsf(z-t.p.z)<.69f)return false;
        }
        return true;
    }
};
struct Motion{
    int first=0,count=1;
    float seconds=1,ax=.5f,ay=.96f;
    int frame(float time)const{return first+int(time/seconds)%count;}
};
struct Op{
    enum Type{Say,Set,Add,If,Jump,Wait,Move,Warp,Stage,Fade,Fight,Call,Ret,Eval,Unless,Fork,Join,Cancel,Pan,Zoom,End} type;
    int a=0,b=0;
    float x=0,z=0,value=0;
    Expression expr;
    std::string target;
    std::array<Point,4> route{};
};
inline void requireData(bool ok,const std::string& msg){if(!ok)throw std::runtime_error(msg);}
template<class F> void records(const std::string& text,F parse){
    std::istringstream file(text);
    std::string line,key,extra;
    for(int n=1;std::getline(file,line);n++){
        std::istringstream in(line.substr(0,line.find('#')));
        if(!(in>>key))continue;
        parse(key,in);
        requireData(!in.fail()&&!(in>>extra),"bad record "+key+" at "+std::to_string(n));
    }
}
struct Content{
    std::vector<Layout> maps=std::vector<Layout>(2);
    Motion clips[4];
    ActorAtlas atlas;
    std::map<std::string,int> labels;
    std::vector<Op> code;
    void map(int index,const std::string& src){
        auto& m=maps[index];
        records(src,[&](std::string k,std::istream& in){
            if(k=="map"){
                std::string type;
                requireData(m.id==-1,"duplicate map");
                in>>m.id>>type>>m.bounds.x>>m.bounds.z>>m.spawn.x>>m.spawn.z>>m.facing;
                requireData(m.id==index&&type==(index>=2?"glb":index?"lodge":"meadow")&&m.bounds.x>0&&m.bounds.z>0,"map header");
            }else if(k=="model"){in>>m.model;requireData(index>=2&&m.model.find_first_not_of("abcdefghijklmnopqrstuvwxyz0123456789_.-")==std::string::npos,"model path");}
            else if(k=="tree"){Point p;in>>p.x>>p.z;m.trees.push_back(p);}
            else if(k=="house")in>>m.house.x>>m.house.z;
            else if(k=="river")in>>m.river;
            else if(k=="block"){
                Rect b{};in>>b.l>>b.t>>b.r>>b.b;
                requireData(b.l<b.r&&b.t<b.b,"block bounds");
                m.blocks.push_back(b);
            }else if(k=="trigger"){
                Trigger t{};std::string name;
                in>>name>>t.p.x>>t.p.z>>t.radius>>t.label;
                t.kind=name=="npc"?Talk:name=="chest"?Open:name=="enter"?Enter:name=="leave"?Leave:None;
                requireData(t.kind!=None&&t.radius>0&&!m.find(t.kind),"invalid trigger "+name);
                m.triggers.push_back(t);
            }else throw std::runtime_error("unknown map record "+k);
        });
        requireData(m.id==index&&m.find(Talk)&&m.walk(m.spawn.x,m.spawn.z),"missing map, NPC or invalid spawn");
    }
    void script(const std::string& src){
        records(src,[&](std::string k,std::istream& in){
            if(k[0]==':'){
                requireData(k.size()>1&&labels.emplace(k.substr(1),int(code.size())).second,"bad label "+k);
                return;
            }
            Op op{};
            if(k=="say"){op.type=Op::Say;in>>op.a;requireData(op.a>=1&&op.a<=255,"dialogue ID");}
            else if(k=="set"||k=="add"||k=="if"){
                op.type=k=="set"?Op::Set:k=="add"?Op::Add:Op::If;
                in>>op.a>>op.b;
                requireData(op.a>=0&&op.a<16&&op.b>=-100000&&op.b<=100000,"variable range");
                if(op.type==Op::If)in>>op.target;
            }else if(k=="call"){op.type=Op::Call;in>>op.target;}
            else if(k=="eval"||k=="unless"){
                if(k=="eval"){op.type=Op::Eval;in>>op.a;requireData(op.a>=5&&op.a<16,"slot");}
                else{op.type=Op::Unless;in>>op.target;}
                in>>op.b;requireData(op.b>0&&op.b<=128,"expression size");
                op.expr.tokens.resize(op.b);for(auto& t:op.expr.tokens)in>>t;
            }else if(k=="fork"||k=="join"||k=="cancel"){
                op.type=k=="fork"?Op::Fork:k=="join"?Op::Join:Op::Cancel;
                in>>op.a;requireData(op.a>=0&&op.a<1048576,"channel");
                if(k=="fork")in>>op.target;
            }else if(k=="zoom"||k=="pan"){
                op.type=k=="pan"?Op::Pan:Op::Zoom;in>>op.x>>op.value;
                requireData(op.value>=0&&op.value<=30&&(k=="pan"?fabsf(op.x)<=.85f:op.x>=.8f&&op.x<=1.65f),"camera");
            }
            else if(k=="ret")op.type=Op::Ret;
            else if(k=="jump"){op.type=Op::Jump;in>>op.target;}
            else if(k=="wait"){op.type=Op::Wait;in>>op.value;}
            else if(k=="move"){op.type=Op::Move;in>>op.x>>op.z>>op.value;}
            else if(k=="stage"){
                op.type=Op::Stage;in>>op.x>>op.z>>op.value;
                for(auto& p:op.route){
                    in>>p.x>>p.z;
                    requireData(fabsf(p.x)<=5&&fabsf(p.z)<=3,"stage route");
                }
                requireData(op.x>=.2f&&op.x<=5&&op.z>=.8f&&op.z<=2&&fabsf(op.value)<=1,"stage camera");
            }else if(k=="fade"){
                op.type=Op::Fade;in>>op.a>>op.value;
                requireData((op.a==0||op.a==1)&&op.value>.01f&&op.value<=3,"fade");
            }else if(k=="battle")op.type=Op::Fight;
            else if(k=="spawn"){
                op.type=Op::Warp;in>>op.a;
                requireData(op.a>=0&&op.a<int(maps.size()),"spawn ID");
                auto& m=maps[op.a];op.x=m.spawn.x;op.z=m.spawn.z;op.value=m.facing;
            }
            else if(k=="warp"){
                op.type=Op::Warp;in>>op.a>>op.x>>op.z>>op.value;
                requireData(op.a>=0&&op.a<int(maps.size())&&maps[op.a].id==op.a&&maps[op.a].walk(op.x,op.z),"blocked warp");
            }else if(k=="end")op.type=Op::End;
            else throw std::runtime_error("unknown instruction "+k);
            if(op.type==Op::Wait||op.type==Op::Move)requireData(op.value>0&&op.value<=30,"duration");
            code.push_back(op);
        });
        requireData(!code.empty()&&code.back().type==Op::End,"missing end");
        for(auto& l:labels)requireData(l.second<int(code.size()),"empty label");
        for(auto& m:maps)for(auto& t:m.triggers)requireData(labels.count(t.label),"missing event "+t.label);
        for(auto& op:code)if(!op.target.empty())requireData(labels.count(op.target),"missing jump "+op.target);
    }
    static void validateTerrain(const Layout& m){
        requireData(m.walk(m.spawn.x,m.spawn.z),"missing walk surface");
        for(auto& t:m.triggers){
            float y;
            requireData(m.terrain->sample(t.p.x,t.p.z,y),"trigger outside terrain");
        }
    }
    template<class Read> void installScenes(Read read,bool defer=false){
        std::string scripts;
        records(read("scenes.cfg"),[&](auto kind,auto& in){
            std::string file,story,entry,exit;
            in>>file>>story>>entry>>exit;
            requireData(kind=="scene"&&in&&maps.size()<64,"scene declaration");
            for(auto& path:{file,story})requireData(path.find_first_not_of("abcdefghijklmnopqrstuvwxyz0123456789_.-")==std::string::npos,"scene path");
            const int id=int(maps.size());
            maps.emplace_back();
            map(id,read(file));
            auto& m=maps.back();m.entry=entry;m.exit=exit;
            requireData(!m.model.empty(),"GLB path");
            if(!defer){m.terrain=std::make_shared<Terrain>(read(m.model));validateTerrain(m);}
            scripts+=read(story)+"\n";
        });
        requireData(maps.size()>2,"missing scenes");
        script(scripts);
        for(auto& m:maps)if(!m.model.empty())requireData(labels.count(m.entry)&&labels.count(m.exit),"scene links");
    }
    template<class Read> explicit Content(Read read){
        map(0,read("meadow.map"));map(1,read("lodge.map"));
        script(read("bell.story"));
        int mask=0;
        records(read("motion.cfg"),[&](std::string k,std::istream& in){
            int i=k=="idle"?0:k=="walk"?1:k=="run"?2:k=="npc"?3:-1;
            requireData(i>=0&&!(mask&(1<<i)),"motion "+k);
            mask|=1<<i;auto& c=clips[i];
            in>>c.first>>c.count>>c.seconds>>c.ax>>c.ay;
            requireData(c.first>=0&&c.count>0&&c.count<=10&&c.first<=10-c.count&&c.seconds>=.01f&&
                c.ax>=0&&c.ax<=1&&c.ay>=0&&c.ay<=1,"motion bounds");
        });
        requireData(mask==15,"missing motion");
    }
};
inline std::string localContent(const std::string& file){
    std::ifstream stream("native/assets/game/"+file);
    requireData(bool(stream),"missing "+file);
    return std::string(std::istreambuf_iterator<char>(stream),{});
}


