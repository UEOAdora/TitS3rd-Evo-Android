#pragma once
#include "input.hpp"
#include <array>
#include <cstdlib>
struct Battle {
    // Grid indices increase east, then south. The lower AT timestamp acts first.
    enum Phase{Off,Command,Target,Resolve,Win,Loss};
    enum Move{Walk,Hit,Wind,Guard,Retreat};
    int phase=Off,choice=0,p=8,e=12,cursor=8,hp=100,foe=84,energy=3;
    int heroAT=0,foeAT=6,message=0,serial=0,fx=0;
    float timer=0;
    bool guard=false,duo=false;
    int ally=2,allyHP=0,other=4,otherHP=0,allyAT=4,otherAT=9;
    bool squad=false;
    int healer=14,archer=16,healHP=55,bowHP=55,healAT=7,bowAT=3,slow=0,otherSlow=0;
    void switchTarget(){
        std::swap(e,other);std::swap(foe,otherHP);std::swap(foeAT,otherAT);std::swap(slow,otherSlow);
    }
    void focus(){
        if(otherHP&&(!foe||(!squad&&distance(p,other)<distance(p,e)))){
            switchTarget();
        }
    }
    bool occupied(int cell)const{
        return (squad&&((healHP&&cell==healer)||(bowHP&&cell==archer)))||(foe&&cell==e)||(otherHP&&cell==other)||(allyHP&&cell==ally);
    }
    static int distance(int a,int b){return std::abs(a%7-b%7)+std::abs(a/7-b/7);}
    bool reachable(int cell)const{
        return cell>=0&&cell<21&&cell!=p&&!occupied(cell)&&distance(p,cell)<=2&&
            !(distance(p,cell)==2&&(p/7==cell/7||p%7==cell%7)&&occupied((cell+p)/2));
    }
    void start(bool team=false,bool four=false){*this=Battle{};squad=four;team|=four;phase=Command;duo=team;if(team){allyHP=60;otherHP=84;}}
    void effect(int id){fx=id;++serial;}
    void wait(int cost,int msg){
        heroAT+=cost;message=msg;phase=Resolve;timer=.46f;
    }
    void enemyTurn(int& cell,int& at){
        const bool aimAlly=allyHP&&distance(cell,ally)<distance(cell,p);
        int target=aimAlly?ally:p;
        if(squad&&healHP&&distance(cell,healer)<distance(cell,target))target=healer;
        if(squad&&bowHP&&distance(cell,archer)<distance(cell,target))target=archer;
        int& stacks=(&cell==&e)?slow:otherSlow;
        if(stacks){at+=4;--stacks;}
        if(distance(cell,target)==1){
            if(squad&&target==healer){healHP=std::max(0,healHP-15);message=16;}
            else if(squad&&target==archer){bowHP=std::max(0,bowHP-15);message=16;}
            else if(aimAlly){allyHP=std::max(0,allyHP-15);message=12;}
            else{hp=std::max(0,hp-(guard?4:18));message=guard?7:6;guard=false;}
            at+=10;effect(3);
        }else{
            for(int i=0;i<2&&distance(cell,target)>1;i++){
                for(int next:{cell+1,cell-1,cell+7,cell-7}){
                    if(next>=0&&next<21&&distance(cell,next)==1&&!occupied(next)&&next!=p&&distance(next,target)<distance(cell,target)){cell=next;break;}
                }
            }
            at+=8;message=5;
        }
        timer=.55f;
    }
    bool step(unsigned key,float dt){
        using namespace pad;
        int tap=-1;
        for(int i=0;i<21;i++)if(key&(1u<<(10+i)))tap=i;
        if(phase==Win||phase==Loss)return (key&(Circle|Cross))||tap>=0;
        if(phase==Resolve){
            timer-=dt;
            if(timer<=0){
                focus();
                int at=std::min(heroAT,foeAT);
                if(otherHP)at=std::min(at,otherAT);
                if(allyHP)at=std::min(at,allyAT);
                if(squad&&healHP)at=std::min(at,healAT);
                if(squad&&bowHP)at=std::min(at,bowAT);
                if(!foe||!hp)phase=foe?Loss:Win;
                else if(at==heroAT)phase=Command;
                else if(squad&&bowHP&&at==bowAT){
                    foe=std::max(0,foe-13);slow=2;bowAT+=15;message=13;effect(2);timer=.42f;
                }else if(squad&&healHP&&at==healAT){
                    int* patient=&hp;int cap=100;
                    if(allyHP&&60-allyHP>cap-*patient){patient=&allyHP;cap=60;}
                    if(bowHP&&55-bowHP>cap-*patient){patient=&bowHP;cap=55;}
                    if(55-healHP>cap-*patient){patient=&healHP;cap=55;}
                    *patient=std::min(cap,*patient+12);healAT+=15;message=14;timer=.40f;
                }else if(allyHP&&at==allyAT){
                    int& victim=otherHP&&distance(ally,other)<distance(ally,e)?otherHP:foe;
                    victim=std::max(0,victim-18);allyAT+=11;message=11;effect(2);timer=.48f;
                }else if(at==foeAT)enemyTurn(e,foeAT);
                else enemyTurn(other,otherAT);
            }
            return false;
        }
        int h=!!(key&Right)-!!(key&Left),v=!!(key&Down)-!!(key&Up);
        if(phase==Target){
            if(key&Cross){phase=Command;message=0;return false;}
            if(tap>=0)cursor=tap;
            else cursor=std::clamp(cursor/7+v,0,2)*7+std::clamp(cursor%7+h,0,6);
            if((key&Circle)||tap>=0){
                if(reachable(cursor)){p=cursor;choice=Hit;wait(7,1);}
                else message=10;
            }
            return false;
        }
        if(squad&&otherHP&&(key&(L|R))){switchTarget();choice=Wind;message=15;return false;}
        choice=(choice+5+h+v)%5;
        if(tap>=0&&tap<5)choice=tap;
        if(!(key&Circle)&&tap<0)return false;
        switch(choice){
        case Walk:phase=Target;cursor=p;message=0;break;
        case Hit:
            if(distance(e,p)>1){message=8;break;}
            foe=std::max(0,foe-24);energy=std::min(3,energy+1);effect(1);wait(9,2);break;
        case Wind:
            if(!energy){message=9;break;}
            if(distance(e,p)>4){message=8;break;}
            if(otherHP&&distance(e,other)<=2){otherHP=std::max(0,otherHP-24);otherAT+=5;}
            foe=std::max(0,foe-32);--energy;foeAT+=5;effect(2);wait(13,3);break;
        case Guard:guard=true;energy=std::min(3,energy+1);wait(10,4);break;
        case Retreat:return true;
        }
        return false;
    }
};
