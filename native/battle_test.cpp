#include "battle.hpp"
#include "model.hpp"
#include <cassert>
#include <iostream>
int main(){
    Battle b;
    b.start();
    b.step(1u<<11,.01f);
    assert(b.message==8&&b.heroAT==0);
    b.step(1u<<10,.01f);
    assert(b.phase==Battle::Target);
    b.step(pad::Cross,.01f);
    assert(b.phase==Battle::Command);
    b.e=9;
    assert(!b.reachable(10)&&!b.reachable(9)&&b.reachable(16));
    b.start();
    for(int i=0;i<40&&b.phase==Battle::Command;i++){
        b.step(1u<<13,.01f);
        for(int j=0;j<100&&b.phase==Battle::Resolve;j++)b.step(0,.05f);
    }
    assert(b.hp==0&&b.phase==Battle::Loss&&b.step(pad::Circle,.01f));
    b.start();
    assert(b.hp==100&&b.step(1u<<14,.01f));
    b.start(true);
    assert(!b.reachable(2));
    for(int i=0;i<3;i++){
        assert(b.phase==Battle::Command);
        b.step(1u<<12,.01f);
        if(!i)assert(b.foe==52&&b.otherHP==60);
        for(int t=0;t<120&&b.phase==Battle::Resolve;t++)b.step(0,.05f);
    }
    assert(b.phase==Battle::Win&&!b.foe&&!b.otherHP);
    b.start(true);
    b.other=3;
    b.enemyTurn(b.other,b.otherAT);
    assert(b.allyHP==45&&b.hp==100);
    b.start(true);
    b.other=0;
    b.step(1u<<12,.01f);
    assert(b.otherHP==84);
    std::cout<<"PASS duo win, ally damage, splash radius and occupied cell\n";
    b.start(true,true);
    assert(b.squad&&!b.reachable(b.archer)&&!b.reachable(b.healer));
    b.step(pad::R,.01f);assert(b.e==4&&b.choice==Battle::Wind);
    b.hp=75;
    for(int i=0;i<3&&b.phase==Battle::Command;i++){
        b.step(1u<<12,.01f);
        for(int t=0;t<200&&b.phase==Battle::Resolve;t++)b.step(0,.05f);
        if(!i)assert(b.hp==87&&b.slow==2&&b.bowAT==18&&b.healAT==22);
    }
    assert(b.phase==Battle::Win);
    b.start(true,true);b.slow=2;b.enemyTurn(b.e,b.foeAT);assert(b.slow==1&&b.foeAT==18);
    std::cout<<"PASS four-person AT, targeting, heal, slow, victory\n";
    Model model(localContent("beacon.obj"),localContent("beacon.mtl"));
    assert(model.tris.size()==16&&model.diffuse=="inlay.png");
    std::cout<<"PASS battle loss, restart, retreat, blocked movement, range, cancel and model\n";
}

