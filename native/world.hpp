#pragma once
#include "content.hpp"
#include "battle.hpp"
#include "input.hpp"
#include <cstdio>
struct World{
    Content data;
    Battle battle;
    float fade=0,fadeFrom=0,fadeTo=0,stageZoom=1,stageYaw=0;
    bool duo=false,squad=false;
    bool staging=false,fading=false,trial=false;
    Point showPlayer{},showNpc{};
    float showYaw=0,showZoom=1;
    int soundLevel=2;
    static constexpr unsigned Trial=1u<<24,Audio=1u<<25;
    std::array<int,16> returns{};
    int depth=0;
    std::map<int,CameraTrack> tracks;
    CameraTrack cameraTrack;
    bool tween=false;
    void startTrack(CameraTrack& t,const Op& op){
        t.axis=op.type==Op::Pan?1:op.type==Op::Zoom?2:0;
        t.elapsed=0;t.duration=op.value;t.from=t.axis==1?yaw:zoom;t.to=op.x;
    }
    void tickTracks(float delta){
        for(auto it=tracks.begin();it!=tracks.end();){
            auto& t=it->second;
            if(!t.advance(delta,yaw,zoom)){++it;continue;}
            bool done=false;
            while(true){
                if(--budget<0||t.pc<0||t.pc>=int(data.code.size())){budget=0;return;}
                const auto& op=data.code[t.pc++];
                if(op.type==Op::Ret){done=true;break;}
                if(op.type!=Op::Wait&&op.type!=Op::Pan&&op.type!=Op::Zoom){budget=0;return;}
                startTrack(t,op);if(!t.advance(0,yaw,zoom))break;
            }
            if(done)it=tracks.erase(it);else ++it;
        }
    }
    float elevation=0;
    int request=-1;
    bool pendingLoad=false;
    float groundAt(float a,float b)const{
        if(a==x&&b==z)return elevation;
        return layout().terrain?layout().terrain->floorAt(a,b):0;
    }
    int mapId=0,line=0,lineLength=100,pc=-1,budget=0;
    std::array<int,16> vars{};
    ScenarioState scenario;
    float x=0,z=0,face=0,travel=0,yaw=0,zoom=1,reveal=0,anim=0,delay=0;
    bool moving=false,running=false,fault=false;
    Point npcPos,from,to;
    float duration=0;
    unsigned previous=0;
    bool menu=false,fast=false,boots=false;
    int tab=0,notice=0;
    std::string slot;
    explicit World(Content c=Content(localContent)):data(std::move(c)){home();}
    const Layout& layout()const{return data.maps[mapId];}
    bool interior()const{return mapId>=4&&layout().episode>=0;}
    float cameraYaw()const{return yaw+(interior()?3.14159265f:0.f);}
    bool inside()const{return mapId==1;}
    bool opened()const{return vars[0]!=0;}
    bool delivered()const{return vars[1]!=0;}
    void warp(int id,float a,float b,float angle){
        mapId=id;x=a;z=b;elevation=layout().terrain?layout().terrain->floorAt(a,b):0;face=angle;yaw=0;anim=0;
        retreatLeft=0;
        scenario.system[66]=std::max(0,layout().episode);
        npcPos=layout().firstActor();
    }
    void home(){
        const auto& m=data.maps[0];
        tracks.clear();tween=false;depth=0;warp(0,m.spawn.x,m.spawn.z,m.facing);
        travel=delay=duration=reveal=0;zoom=1;pc=-1;line=0;
    }
    bool residentsVisible()const{
        static const Expression guard{{"a66","n26","=="}};
        return layout().episode>=0&&guard.eval(vars,scenario);
    }
    const Trigger* nearby()const{
        if(layout().episode>=0){
            const Trigger* best=nullptr;
            for(auto& t:layout().triggers){
                if(t.kind==Talk&&!residentsVisible())continue;
                float d=hypotf(x-t.p.x,z-t.p.z);
                if(fabsf(elevation-t.y)<1.f&&d<t.radius&&(!best||d<hypotf(x-best->p.x,z-best->p.z)))best=&t;
            }
            if(!best)for(auto& t:layout().routes){
                float d=hypotf(x-t.p.x,z-t.p.z);
                if(fabsf(elevation-t.y)<1.f&&d<t.radius&&(!best||d<hypotf(x-best->p.x,z-best->p.z)))best=&t;
            }
            return best;
        }
        for(auto& t:layout().triggers)
            if(hypotf(x-t.p.x,z-t.p.z)<t.radius)return &t;
        return nullptr;
    }
    // Local preview shortcut. Select a walkable position on the target's layer.
    size_t gateIndex=0,escalatorIndex=0;
    // One 0.5 m step per 40 frames at 30 fps. Drift is an approximation.
    float conveyor()const{
        if((mapId!=2&&mapId!=3)||layout().episode<0||x< -9.8f||x>6.25f)return 0;
        if(fabsf(z-56.5f)<1.25f)return -.375f;
        if(fabsf(z-61.5f)<1.25f)return .375f;
        return 0;
    }
    Point retreat{};
    float retreatLeft=0;
    bool nextInteraction(bool routes=false){
        auto& m=layout();
        auto current=nearby();
        auto& list=routes?m.routes:m.triggers;
        if(list.empty())return false;
        size_t index=0;
        for(size_t j=0;j<list.size();j++)if(current==&list[j])index=(j+1)%list.size();
        auto& t=list[index];
        float oldX=x,oldZ=z,oldY=elevation;
        for(float fraction:{.86f,.68f,.5f,.3f})for(int i=0;i<16;i++){
            float a=(i-3)*.39269908f;
            float u=t.p.x+t.radius*fraction*sinf(a),v=t.p.z+t.radius*fraction*cosf(a),h;
            if(!m.walk(u,v,t.y)||!m.terrain->sample(u,v,h,t.y)||fabsf(h-t.y)>.75f)continue;
            x=u;z=v;elevation=h;
            if(nearby()==&t){face=atan2f(t.p.x-x,t.p.z-z);yaw=0;return true;}
        }
        x=oldX;z=oldZ;elevation=oldY;
        return false;
    }
    Action action()const{
        auto t=nearby();
        if(t&&t->kind==Enter&&(t->label.rfind("route",0)==0||t->label.rfind("back",0)==0))return Leave;
        return t?t->kind:None;
    }
    bool previewAt(float u,float v,float angle){
        float h;
        if(!layout().walk(u,v)||!layout().terrain->sample(u,v,h))return false;
        x=u;z=v;elevation=h;yaw=0;face=angle;return true;
    }
    // EN2 points often lie on a wall or on the boundary of a walkable triangle.
    // Search only on the indicated layer, preferring the side facing into the room.
    bool land(const Op& op){
        auto& m=data.maps.at(op.a);
        for(int ring=0;ring<=16;ring++)for(int j=0;j<(ring?24:1);j++){
            float angle=op.value+((j%2)?1:-1)*((j+1)/2)*.26179939f;
            float u=op.x+.125f*ring*sinf(angle),v=op.z+.125f*ring*cosf(angle),h;
            if(!m.terrain->sample(u,v,h,op.layer)||fabsf(h-op.layer)>.8f||!m.walk(u,v,h))continue;
            warp(op.a,u,v,op.value);elevation=h;
            return true;
        }
        return false;
    }
    void checkGates(){
        if(scenario.system[66]!=26)return;
        for(auto& g:layout().gates){
            if(x<g.lo.x||x>g.hi.x||z<g.lo.z||z>g.hi.z||elevation<g.lo.y-.05f||elevation>g.hi.y)continue;
            retreat=g.push;retreatLeft=.75f;
            pc=data.labels.at(g.label);budget=256;run(0);return;
        }
    }
    void run(float dt){
        if(tween){if(!cameraTrack.advance(dt,yaw,zoom))return;tween=false;}
        if(!tracks.empty())tickTracks(dt);
        if(delay>0){
            delay=std::max(0.f,delay-dt);
            if(staging){
                float u=1-delay/duration;
                float t=u*u*(3-2*u);
                const auto& route=data.code[pc-1].route;
                auto lerp=[t](Point a,Point b){return Point{a.x+(b.x-a.x)*t,a.z+(b.z-a.z)*t};};
                showPlayer=lerp(route[0],route[1]);showNpc=lerp(route[2],route[3]);
                showYaw=stageYaw*(t-.5f);showZoom=1+(stageZoom-1)*t;
            }else if(fading){
                fade=fadeTo+(fadeFrom-fadeTo)*delay/duration;
            }else if(duration>0){
                float f=1-delay/duration;
                npcPos={from.x+(to.x-from.x)*f,from.z+(to.z-from.z)*f};
            }
            if(delay>0)return;
            staging=fading=false;duration=0;
        }
        while(pc>=0){
            if(--budget<0||pc>=int(data.code.size())){
                fault=true;tracks.clear();pc=-1;depth=0;fade=0;npcPos=layout().firstActor();return;
            }
            auto& op=data.code[pc++];
            switch(op.type){
            case Op::Eval:case Op::Unless:
                try{
                    int result=op.expr.eval(vars,scenario);
                    if(op.type==Op::Eval){
                        if(result< -100000||result>100000)budget=0;else vars[op.a]=result;
                    }else if(!result)pc=data.labels.at(op.target);
                }catch(const std::exception&){budget=0;}
                break;
            case Op::Fork:
                if(tracks.size()>=16||tracks.count(op.a)){budget=0;break;}
                tracks[op.a].pc=data.labels.at(op.target);break;
            case Op::Join:
                if(tracks.count(op.a)){--pc;++budget;return;}break;
            case Op::Cancel:tracks.erase(op.a);break;
            case Op::Pan:case Op::Zoom:
                startTrack(cameraTrack,op);
                tween=!cameraTrack.advance(0,yaw,zoom);if(tween)return;break;
            case Op::Call:
                if(depth>=int(returns.size())){budget=0;break;}
                returns[depth++]=pc;pc=data.labels.at(op.target);break;
            case Op::Ret:
                if(!depth){budget=0;break;}
                pc=returns[--depth];break;
            case Op::Stage:
                trial=staging=true;stageZoom=op.z;stageYaw=op.value;duration=delay=op.x;
                showPlayer=op.route[0];showNpc=op.route[2];showYaw=-op.value/2;showZoom=1;return;
            case Op::Fade:fading=true;fadeFrom=fade;fadeTo=op.a;duration=delay=op.value;return;
            case Op::Fight:trial=false;fade=0;battle.start(duo,squad);return;
            case Op::Set:vars[op.a]=op.b;break;
            case Op::Add:vars[op.a]=std::clamp(vars[op.a]+op.b,-100000,100000);break;
            case Op::If:if(vars[op.a]==op.b)pc=data.labels.at(op.target);break;
            case Op::Jump:pc=data.labels.at(op.target);break;
            case Op::Move:from=npcPos;to={op.x,op.z};duration=delay=op.value;return;
            case Op::Wait:delay=op.value;return;
            case Op::Land:
                if(!data.maps[op.a].terrain){request=op.a;--pc;++budget;return;}
                if(!land(op))budget=0;
                break;
            case Op::Warp:
                if(op.a>=2&&!data.maps[op.a].terrain){request=op.a;--pc;++budget;return;}
                if(!data.maps[op.a].walk(op.x,op.z)){budget=0;break;}
                warp(op.a,op.x,op.z,op.value);break;
            case Op::Say:line=op.a;reveal=0;return;
            case Op::End:tracks.clear();depth=0;trial=false;fade=0;pc=-1;npcPos=layout().firstActor();return;
            }
        }
    }
    bool save()const{
        if(slot.empty()||pc>=0)return false;
        std::string temp=slot+".tmp";
        std::ofstream out(temp,std::ios::trunc);
        out<<std::setprecision(9)<<"BROOK3 "<<mapId<<' '<<x<<' '<<z<<' '<<face<<' '<<yaw<<' '<<zoom<<' '<<boots<<' '<<fast;
        for(int v:vars)out<<' '<<v;
        if(mapId>=2)out<<" Y "<<elevation;
        out<<" END\n";out.close();
        if(!out)return false;
        return std::rename(temp.c_str(),slot.c_str())==0;
    }
    bool load(){
        std::ifstream in(slot);
        std::string header,tail;
        int id;float a,b,f,r,s;bool h,q;
        std::array<int,16> v{};
        if(!(in>>header>>id>>a>>b>>f>>r>>s>>h>>q)||header!="BROOK3"||id<0||id>=int(data.maps.size())||data.maps[id].id!=id||
           !(fabsf(f)<=3.15f&&fabsf(r)<=.85f&&s>=.8f&&s<=1.65f))return false;
        for(auto& value:v)if(!(in>>value)||value<-100000||value>100000)return false;
        float ref=1e7f;
        if(!(in>>tail))return false;
        if(tail=="Y"&&(!(in>>ref>>tail)||!std::isfinite(ref)))return false;
        if(tail!="END"||(in>>tail)||v[0]<0||v[0]>1||v[1]<0||v[1]>v[0]||v[2]!=v[0]-v[1])return false;
        if(id>=2&&!data.maps[id].terrain){pendingLoad=true;request=id;return false;}
        float y=0;
        if(!data.maps[id].walk(a,b,ref))return false;
        if(id>=2&&!data.maps[id].terrain->fits(a,b,y,ref))return false;
        home();warp(id,a,b,f);elevation=y;yaw=r;zoom=s;boots=h;fast=q;vars=v;
        return true;
    }
    void menuInput(unsigned pressed){
        using namespace pad;
        if(pressed&(Cross|Select)){menu=false;notice=0;return;}
        int shift=!!(pressed&(Down|Right|R))-!!(pressed&(Up|Left|L));
        if(shift){tab=(tab+shift+6)%6;notice=0;}
        for(int i=0;i<6;i++)if(pressed&(1u<<(16+i))){tab=i;notice=0;}
        if(!(pressed&Circle))return;
        if(tab==1)boots=!boots;
        if(tab==3)fast=!fast;
        if(tab==4)notice=save()?1:2;
        if(tab==5)notice=load()?3:4;
    }
    int uiStatus()const{
        auto door=mapId==2?nearby():nullptr;
        return (door?(door->destination<<24):0)+(data.maps.size()>3?(mapId<<17):0)+32768*(mapId>=2)+65536*(vars[5]!=0)+inside()+2*opened()+4*delivered()+8*menu+16*boots+32*fast+64*tab+512*notice+4096*soundLevel+16384*(vars[4]>0);
    }
    void step(pad::State s,float dt){
        using namespace pad;
        if(request>=0)return;
        unsigned pressed=s.held&~previous;previous=s.held;
        bool wasMoving=moving,wasRunning=running;
        moving=running=false;
        dt=std::clamp(dt,0.f,.05f);
        if(battle.phase){
            if(battle.step(pressed,dt)){
                if(battle.phase==Battle::Win)vars[4]=std::min(100000,vars[4]+1);
                battle.phase=Battle::Off;fade=1;run(0);
            }
            return;
        }
        if(menu){menuInput(pressed);return;}
        if(line){
            if(!tracks.empty())tickTracks(dt);
            reveal+=dt*(fast?42:15);
            if(pressed&(Circle|Cross)){
                if(reveal<lineLength)reveal=100;
                else{line=0;run(0);}
            }
            return;
        }
        if(pc>=0){run(dt);return;}
        if(retreatLeft>0){
            float part=std::min(dt,retreatLeft);
            float u=x+retreat.x*part/.75f,v=z+retreat.z*part/.75f,h;
            if(layout().walk(u,v,elevation)&&layout().terrain->sample(u,v,h,elevation)){
                x=u;z=v;elevation=h;
            }
            retreatLeft-=part;return;
        }
        if((pressed&(1u<<27))&&data.maps.size()>2){
            pc=data.labels.at(layout().terrain?layout().exit:data.maps[2].entry);budget=256;run(0);return;
        }
        if(layout().episode>=0){
            if(pressed&Trial){nextInteraction();return;}
            if(pressed&Audio){nextInteraction(true);return;}
            if(mapId>2&&(pressed&((1u<<26)|(1u<<28))))return;
            if(pressed&(1u<<26)){
                auto& gates=layout().gates;
                if(!gates.empty()){
                    auto& g=gates[gateIndex++%gates.size()];
                    previewAt((g.lo.x+g.hi.x)*.5f+g.push.x,(g.lo.z+g.hi.z)*.5f+g.push.z,atan2f(-g.push.x,-g.push.z));
                }
                return;
            }
            if(pressed&(1u<<28)){
                if(escalatorIndex++%2)previewAt(-9.6f,61.5f,1.57f);
                else previewAt(5.95f,56.5f,-1.57f);
                return;
            }
        }
        if(pressed&Audio){soundLevel=(soundLevel+1)%4;return;}
        if((pressed&(Trial|(1u<<26)|(1u<<28)))||(pressed&L&&s.held&R)||(pressed&R&&s.held&L)){
            squad=(pressed&(1u<<28))||((s.held&L)&&(pressed&(1u<<26)));
            duo=squad||(pressed&(1u<<26));
            auto label=duo?"duo":"trial";
            if(data.labels.count(label)){pc=data.labels.at(label);budget=256;run(0);}
            return;
        }
        if(pressed&Select){menu=true;tab=notice=0;return;}
        if(s.held&Start){home();return;}
        if(pressed&Circle){
            if(auto t=nearby()){pc=data.labels.at(t->label);budget=256;run(0);}
            return;
        }
        yaw=std::clamp(yaw+dt*1.65f*(!!(s.held&R)-!!(s.held&L)),-.85f,.85f);
        zoom=std::clamp(zoom+dt*(!!(s.held&Triangle)-!!(s.held&Square)),.8f,1.65f);
        float u=!!(s.held&Right)-!!(s.held&Left),v=!!(s.held&Down)-!!(s.held&Up);
        if(!u&&!v){u=s.x;v=s.y;}
        float aView=cameraYaw();
        float dx=u*cosf(aView)+v*sinf(aView),dz=v*cosf(aView)-u*sinf(aView);
        float scale=dt*((s.held&Cross)?(boots?6.9f:6.f):3.4f)/std::max(1.f,hypotf(dx,dz));
        if(dx||dz)face=atan2f(dx,dz);
        float a=x,b=z;
        float drift=conveyor()*dt;
        int steps=layout().terrain?std::max(1,int(ceilf((hypotf(dx,dz)*scale+fabsf(drift))/.09f))):1;
        auto advance=[&](float tx,float tz){
            float h=0;
            if(!layout().walk(tx,tz,elevation))return;
            if(layout().terrain&&(!layout().terrain->sample(tx,tz,h,elevation)||fabsf(h-elevation)>.18f))return;
            x=tx;z=tz;elevation=h;
        };
        for(int i=0;i<steps;i++){
            advance(x+(dx*scale+drift)/steps,z);
            advance(x,z+dz*scale/steps);
        }
        float d=hypotf(x-a,z-b);
        if(d>0&&!layout().gates.empty())checkGates();
        travel+=d;moving=d>.00001f&&(dx||dz);running=moving&&(s.held&Cross);
        if(wasMoving!=moving||wasRunning!=running)anim=0;
        anim+=dt;
    }
    const SpritePose& pose()const{return data.atlas.at(moving?(running?2:1):0,direction(),anim);}
    int direction()const{return (int(lroundf((face-cameraYaw())*1.27323954f))+16)%8;}
    const Motion& motion()const{return data.clips[moving?(running?2:1):0];}
    int frame(float)const{return motion().frame(anim);}
};



