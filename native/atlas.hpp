#pragma once
#include <array>
#include <sstream>
#include <stdexcept>
#include <vector>
struct SpritePose{
    int index=0,ms=0;
    float x=0,y=0,w=0,h=0,ox=0,oy=0,sx=1,sy=1,ax=.5f,ay=.96f;
};
struct ActorAtlas{
    struct Clip{int duration=0;std::vector<SpritePose> frames;};
    std::array<Clip,24> clips;
    void load(const std::string& text){
        std::istringstream data(text);
        for(std::string line;std::getline(data,line);){
            if(line.empty())continue;
            std::istringstream s(line);int action,d;SpritePose f;
            if(!(s>>action>>d>>f.index>>f.ms>>f.x>>f.y>>f.w>>f.h>>f.ox>>f.oy>>f.sx>>f.sy>>f.ax>>f.ay)||
               action<0||action>2||d<0||d>7||f.ms<1||f.ms>10000||f.x<1||f.y<1||f.w<1||f.h<1||
               f.x+f.w>=1024||f.y+f.h>=2048||f.sx<=0||f.sy<=0)throw std::runtime_error("sprite metadata");
            auto& c=clips[action*8+d];
            if(c.frames.size()>=256)throw std::runtime_error("sprite frame limit");
            c.duration+=f.ms;c.frames.push_back(f);
        }
        for(auto& c:clips)if(!c.duration)throw std::runtime_error("missing direction");
    }
    const SpritePose& at(int action,int dir,float t)const{
        auto& c=clips.at(action*8+dir);
        int ms=int(fmod(double(t)*1000,c.duration));
        for(auto& f:c.frames)if((ms-=f.ms)<0)return f;
        return c.frames.back();
    }
};
