#include "world.hpp"
#include <cassert>
#include <iostream>
#include <thread>
#include <filesystem>
#define LOGI(...) ((void)0)
#include "stream.hpp"
std::string read(const std::string& name){
    if(name=="ridge.map"||name=="scenes.cfg")return localContent(name);
    std::ifstream file("build/fixture/"+name,std::ios::binary);
    if(!file)throw std::runtime_error(name);
    return {std::istreambuf_iterator<char>(file),{}};
}
int main(){
    World w;w.data.installScenes(read,true);
    SceneStream cache;
    auto pump=[&]{
        for(int i=0;w.request>=0&&i<2000;i++){
            cache.tick(w,read);std::this_thread::sleep_for(std::chrono::milliseconds(1));
        }
        assert(w.request<0&&!w.fault);
    };
    assert(!w.data.maps[2].terrain);
    w.request=2;pump();
    w.warp(2,.65f,0,0);
    cache.trim(w,0);assert(w.data.maps[2].terrain);
    w.elevation=-1.14f;
    w.slot=(std::filesystem::temp_directory_path()/("brook7-"+std::to_string(std::chrono::steady_clock::now().time_since_epoch().count())+".sav")).string();
    assert(w.save());
    w.home();cache.trim(w,0);
    assert(!w.data.maps[2].terrain);
    assert(!w.load()&&w.pendingLoad&&w.request==2);pump();
    assert(w.mapId==2&&w.notice==3&&fabsf(w.elevation+1.14f)<.002f);
    std::filesystem::remove(w.slot);
    w.home();cache.trim(w,0);
    w.request=2;
    auto bad=[](const std::string&){return std::string("broken");};
    for(int i=0;i<2000&&w.request>=0;i++){
        cache.tick(w,bad);std::this_thread::sleep_for(std::chrono::milliseconds(1));
    }
    assert(w.fault&&!w.data.maps[2].terrain&&w.mapId==0&&w.request<0);
    std::cout<<"PASS async scene load, active retention, eviction, lower deck save/reload and malformed GLB recovery\n";
}
