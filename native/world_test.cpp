#include "world.hpp"
#include <cassert>
#include <cstdio>
using namespace pad;
int main(){
 World w;
 auto hold=[&](unsigned key,int n=60){while(n--)w.step({key},1.f/60);};
 hold(Right|Down);assert(fabs(w.travel-3.4f)<.01);
 hold(Start);hold(Down);hold(Right,200);assert(w.x<=3.15&&w.x>3);
 hold(Start);hold(Right|Cross,100);assert(w.x>9.9);
 hold(Right,120);assert(w.x<=11&&w.x>10.9);
 hold(Start);hold(Left,90);hold(Up,120);assert(w.z>=-2.35&&w.z<-2.2);
 hold(Start);w.step({0,0,-.5f},.02f);assert(w.z<0);hold(0);assert(!w.moving);
 puts("PASS diagonal, river, sprint, bridge, bounds, house, reset, stick, idle");
}
