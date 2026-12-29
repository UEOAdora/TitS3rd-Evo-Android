#include "world.hpp"
#include <iostream>
#include <cassert>
static std::string fixture(const std::string& name){
    if(name=="ridge.map"||name=="scenes.cfg")return localContent(name);
    std::ifstream in("build/fixture/"+name,std::ios::binary);
    assert(in);
    return {std::istreambuf_iterator<char>(in),{}};
}
int main(){
    ActorAtlas atlas;atlas.load(fixture("atlas.motion"));
    assert(atlas.at(1,2,.10f).index==22&&atlas.at(1,2,.11f).index==23);
    for(int d=0;d<8;d++)assert(atlas.at(2,d,.14f).index==10*d+7);
    Expression calc{{"n5","n3","*","n4","-","n11","=="}};
    assert(calc.eval({})==1);
    try{Expression zero{{"n3","n0","/"}};zero.eval({});assert(false);}catch(const std::exception&){}
    auto bytes=fixture("ridge.glb");
    try{Terrain broken(bytes.substr(0,bytes.size()/2));assert(false);}catch(const std::runtime_error&){}
    World w;
    w.data.installScenes(fixture);
    auto& t=*w.data.maps[2].terrain;
    assert(t.images.size()==3&&t.draws.size()>=8&&t.ground.size()==10);
    assert(t.rigs.size()==1);
    auto tip=t.vertices.back().p;t.rigs[0].update(.45f,t.vertices);
    assert(fabsf(t.vertices.back().p.y-tip.y)>.5f);
    float lower=0;assert(t.sample(.6f,0,lower,-1)&&lower< -1&&t.floorAt(.6f,0)>.8f);
    assert(fabsf(t.floorAt(0,0)-.7f)<.001f&&fabsf(t.floorAt(3,0)-1.4f)<.001f);
    float y=0;
    assert(!t.fits(0,1.2f,y,.7f)&&t.fits(0,1,y));
    auto press=[&](unsigned key,int frames=1){
        for(int i=0;i<frames;i++)w.step({key},.05f);
        w.step({},.05f);
    };
    using namespace pad;
    press(1u<<27);press(0,12);
    assert(w.mapId==2&&!w.fault);
    press(Right,24);
    assert(fabsf(w.x)<.15f);
    press(Down|Cross,12);
    assert(w.z>1&&w.z<1.12f);
    press(Up,6);
    press(Right,45);
    assert(w.x>3.5&&w.x<3.9&&w.action()==Talk);
    press(Circle);press(0,20);
    assert(w.line==9&&w.depth==2&&w.vars[6]==1&&w.zoom>1.25f&&w.yaw<-.23f);
    press(Circle);press(Circle);
    assert(w.line==0&&w.depth==0&&w.vars[5]==1);
    press(Circle);
    assert(w.line==8&&w.depth==1);
    press(Circle);press(Circle);
    press(Left,85);
    assert(w.action()==Leave&&w.groundAt(w.x,w.z)==0);
    press(Circle);press(0,12);assert(w.mapId==0&&!w.fault);
    w.data.script(":loop6\ncall loop6\nend\n");
    w.pc=w.data.labels.at("loop6");w.budget=256;w.run(0);
    assert(w.fault&&w.depth==0&&w.pc==-1);
    std::cout<<"PASS GLB truncation, transforms, slopes, edge, NPC, branch, nested return, warp and recursion cap\n";
}
