#include "world.hpp"
#include <cassert>
#include <iostream>
#include <thread>
#define LOGI(...) ((void)0)
#include "stream.hpp"

static std::string asset(const std::string& file){
    std::ifstream f("assets/game/"+file,std::ios::binary);
    if(!f)throw std::runtime_error(file);
    return {std::istreambuf_iterator<char>(f),{}};
}
int main(){
    Content data(asset);
    data.installScenes(asset,true);
    assert(data.maps.size()==10);
    World w(std::move(data));
    w.slot="district-test.sav";
    SceneStream stream;
    auto tick=[&](){
        for(int i=0;w.request>=0&&i<5000;i++){
            stream.tick(w,asset);std::this_thread::sleep_for(std::chrono::milliseconds(1));
        }
        assert(w.request<0&&!w.fault);
    };
    auto play=[&](std::string name){
        w.pc=w.data.labels.at(name);w.budget=256;
        std::vector<int> lines;
        for(int i=0;w.pc>=0&&i<512;i++){
            tick();
            w.run(.05f);
            if(w.line){lines.push_back(w.line);w.line=0;}
        }
        assert(w.pc<0&&!w.fault);
        return lines;
    };
    play("ridgeEnter");
    int residents=0,doors=0;
    std::map<int,bool> checked;
    std::map<std::string,bool> seen;
    for(auto& door:w.data.maps[2].routes){
        play(door.label);
        int id=w.mapId;
        assert(id>=3&&id<=9&&w.vars[14]==std::stoi(door.label.substr(5)));
        auto saved=w.vars;
        float x=w.x,y=w.elevation,z=w.z;
        assert(w.save());
        w.home();w.vars={};
        stream.trim(w,0);
        assert(!w.load()&&w.pendingLoad);
        tick();
        assert(w.notice==3&&w.vars==saved&&w.mapId==id&&w.x==x&&w.z==z&&w.elevation==y);
        if(!checked[id]){
            checked[id]=true;
            for(auto& t:w.layout().triggers){
                assert(w.nextInteraction());
                auto actor=w.nearby();
                assert(actor&&actor->kind==Talk);
                assert(seen.emplace(actor->label,true).second);
                auto first=play(actor->label);
                auto repeat=play(actor->label);
                assert(!first.empty()&&!repeat.empty()&&first!=repeat);
                residents++;
            }
        }
        play(w.layout().exit);
        assert(w.mapId==2&&w.nearby()&&w.nearby()->label==door.label);
        assert((w.uiStatus()>>24)==id);
        play(door.label);
        play("back"+door.label.substr(5));
        assert(w.mapId==2);
        doors++;
        std::cout<<"PASS "<<door.label<<" save/load and return"<<std::endl;
    }
    assert(doors==18&&residents==23&&checked.size()==7);
    std::cout<<"PASS "<<residents<<" resident conversations"<<std::endl;
}
