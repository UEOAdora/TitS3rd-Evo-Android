#pragma once
#include <algorithm>
#include <cmath>
#include <map>

namespace pad {
enum Button : unsigned { Up=1, Down=2, Left=4, Right=8, Cross=16, Circle=32,
    Square=64, Triangle=128, L=256, R=512, Select=1024, Start=2048 };
struct State { unsigned held=0; float x=0, y=0; };
struct Device { unsigned keys=0; State axes; };
struct Input {
    std::map<int, Device> devices;
    std::map<int, State> fingers;
    void key(int id,unsigned button,bool down){
        auto &keys=devices[id].keys;
        if(down) keys|=button; else keys&=~button;
    }
    static State stick(float x,float y,float hx=0,float hy=0){
        State s;
        s.held=(hx<-.5f?Left:hx>.5f?Right:0)|(hy<-.5f?Up:hy>.5f?Down:0);
        float r=std::hypot(x,y);
        if(r>.18f){
            float scale=std::min(1.f,(r-.18f)/.82f)/r;
            s.x=x*scale; s.y=y*scale;
        }
        return s;
    }
    State read() const {
        State result;
        auto merge=[&](State a){
            result.held|=a.held;
            if(std::hypot(a.x,a.y)>std::hypot(result.x,result.y)){
                result.x=a.x; result.y=a.y;
            }
        };
        for(auto &d:devices){result.held|=d.second.keys; merge(d.second.axes);}
        for(auto &f:fingers) merge(f.second);
        return result;
    }
    void reset(){devices.clear(); fingers.clear();}
};
// Coordinates in units of 1/540 of the short edge, measured from either side.
struct Target { float x,y,r; unsigned button; };
constexpr Target layout[]={
    {115,230,37,Up},{115,380,37,Down},{40,305,37,Left},{190,305,37,Right},
    {-120,400,43,Cross},{-40,320,40,Circle},{-200,320,43,Square},{-120,240,43,Triangle},
    {50,49,38,L},{-90,68,46,R},{310,474,36,Select},{-310,474,36,Start},
    {125,134,57,0}
};
inline State touch(float x,float y,float width){
    for(auto t:layout){
        float dx=x-(t.x<0?width+t.x:t.x),dy=y-t.y;
        if(std::hypot(dx,dy)<=t.r)
            return t.button?State{t.button}:Input::stick(dx/t.r,dy/t.r);
    }
    return {};
}
}

