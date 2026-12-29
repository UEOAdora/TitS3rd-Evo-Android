#include "world.hpp"
#include <cassert>
#include <cstdio>
int main(){
    using namespace pad;
    World w;
    auto press=[&](unsigned b){w.step({b},.02f);w.step({},.02f);};
    auto close=[&](){press(Circle);press(Circle);assert(!w.line);};
    press(Circle);assert(w.line==1);w.step({Right},.03f);assert(!w.x);close();
    w.x=10;press(Circle);for(int i=0;i<5;i++)w.step({},.05f);assert(w.line==2&&w.opened());close();
    press(Circle);assert(w.line==3);close();
    w.x=-5.5;w.z=-2;press(Circle);assert(w.inside());
    w.z=.2;press(Circle);for(int i=0;i<9;i++)w.step({},.05f);assert(w.delivered()&&w.line==5);close();
    w.z=3;press(Circle);assert(!w.inside()&&w.delivered());
    press(Start);assert(w.opened()&&w.delivered());
    for(int i=0;i<50;i++)w.step({R|Triangle},.04f);
    assert(w.zoom==1.65f&&w.yaw==.85f);
    w.step({Right|Cross},.05f);assert(w.direction()==2&&w.running&&w.z<0);
    for(int i=0;i<8;i++){w.face=w.yaw+i*.78539816f;assert(w.direction()==i);}
    puts("PASS events, dialogue, reward, doors, camera, direction and run");
}

