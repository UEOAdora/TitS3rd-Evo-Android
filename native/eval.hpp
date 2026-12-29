#pragma once
#include <array>
#include <cstdint>
#include <string>
#include <vector>
#include <limits>
#include <stdexcept>
#include <map>
struct ScenarioState{
    std::array<int,256> system{},globals{};
    // Sparse character attributes keyed by (u16 character ID << 8) | u8 attribute.
    std::map<unsigned,int> character;
};
struct Expression{
    std::vector<std::string> tokens;
    int eval(const std::array<int,16>& vars,const ScenarioState& state={})const{
        std::array<int64_t,32> stack{};int n=0;
        auto fail=[](){throw std::runtime_error("invalid VM expression");};
        for(const auto& op:tokens){
            if(op.empty())fail();
            if(op[0]=='a'||op[0]=='g'||op[0]=='c'){
                if(n==32||op.size()<2||op.find_first_not_of("0123456789",1)!=std::string::npos)fail();
                auto k=std::stoul(op.substr(1));
                if(op[0]=='c'){
                    if(k>0xffffff)fail();
                    auto it=state.character.find(k);
                    stack[n++]=it==state.character.end()?0:it->second;
                }else{
                    if(k>255)fail();
                    stack[n++]=op[0]=='a'?state.system[k]:state.globals[k];
                }
            }else if(op[0]=='v'||op[0]=='f'||(op[0]=='n'&&op!="neg")){
                if(n==32)fail();
                size_t len;auto k=std::stoll(op.substr(1),&len);
                if(len+1!=op.size())fail();
                if(op[0]=='n')stack[n++]=k;
                else{
                    if(k<5||k>=16)fail();
                    stack[n++]=op[0]=='v'?vars[k]:int(vars[k]!=0);
                }
            }else if(op=="!"||op=="~"||op=="neg"){
                if(!n)fail();
                auto& a=stack[n-1];a=op=="!"?!a:op=="~"?~a:-a;
            }else{
                if(n<2)fail();
                auto b=stack[--n];auto& a=stack[n-1];
                if(op=="+")a+=b;else if(op=="-")a-=b;else if(op=="*")a*=b;
                else if(op=="/"&&b)a/=b;else if(op=="%"&&b)a%=b;
                else if(op=="&")a&=b;else if(op=="|")a|=b;else if(op=="^")a^=b;
                else if(op=="==")a=a==b;else if(op=="!=")a=a!=b;
                else if(op=="<")a=a<b;else if(op==">")a=a>b;
                else if(op=="<=")a=a<=b;else if(op==">=")a=a>=b;
                else if(op=="&&")a=a&&b;else fail();
            }
            if(stack[n-1]<INT32_MIN||stack[n-1]>INT32_MAX)fail();
        }
        if(n!=1)fail();return int(stack[0]);
    }
};
struct CameraTrack{
    int pc=-1,channel=-1;
    float elapsed=0,duration=0,from=0,to=0;
    int axis=0;
    bool advance(float dt,float& yaw,float& zoom){
        elapsed+=dt;
        float u=duration>0?std::min(1.f,elapsed/duration):1.f;
        if(axis)(axis==1?yaw:zoom)=from+(to-from)*u*u*(3-2*u);
        return elapsed>=duration;
    }
};
