#include "world.hpp"
#include <cassert>
#include <iostream>
#include <filesystem>
#include <chrono>

Content change(std::string file,std::string before,std::string after){
    return Content([&](std::string name){
        auto src=localContent(name);
        if(name==file){
            auto at=src.find(before);
            assert(at!=std::string::npos);
            src.replace(at,before.size(),after);
        }
        return src;
    });
}
int main(){
    using namespace pad;
    auto invalid=[](auto file,auto before,auto after){
        try{change(file,before,after);assert(false);}
        catch(const std::runtime_error&){}
    };
    invalid("bell.story","jump finish","jump gone");
    invalid("bell.story","warp 1 0 2","warp 1 20 2");
    invalid("motion.cfg","idle 0 2","idle 9 2");
    invalid("meadow.map","block -8.25","block 7");
    World loop(change("bell.story","add 3 1","jump outdoors"));
    loop.step({Circle},.01f);assert(loop.fault&&loop.pc<0);
    World map(change("meadow.map","-1.35 -0.93","-2.7 -0.93"));
    assert(map.action()==None);
    World clip(change("motion.cfg","idle 0 2 0.625","idle 2 3 0.1"));
    clip.step({},.05);clip.step({},.05);assert(clip.frame(0)==3);
    World w;
    w.warp(1,0,.2f,0);w.vars[0]=w.vars[2]=1;
    w.step({Circle},.01);w.step({Right},.05);
    assert(w.npcPos.x<0&&w.x==0&&!w.delivered()&&w.pc>=0);
    for(int i=0;i<9;i++)w.step({},.05);
    assert(w.delivered()&&w.line==5&&w.vars[2]==0);
    w.reveal=100;w.step({Circle},.02);assert(w.pc==-1&&w.npcPos.x==0);
    w.boots=w.fast=true;w.zoom=1.25;w.yaw=.35;
    w.slot=(std::filesystem::temp_directory_path()/("brook-"+std::to_string(std::chrono::steady_clock::now().time_since_epoch().count())+".sav")).string();
    assert(w.save());
    World restored;restored.slot=w.slot;
    assert(restored.load()&&restored.inside()&&restored.vars==w.vars&&restored.x==w.x&&restored.z==w.z&&restored.fast&&restored.boots&&restored.zoom==w.zoom&&restored.yaw==w.yaw);
    std::ofstream(w.slot)<<"BROOK3 0 0 0";
    assert(!restored.load()&&restored.inside()&&restored.vars==w.vars);
    std::filesystem::remove(w.slot);
    puts("PASS invalid data, execution limit, map edits, motion edits, move/wait, save roundtrip, corrupt save");
}
