#include <android_native_app_glue.h>
#include <android/keycodes.h>
#include "input.hpp"
using namespace pad;
static Input input;
static bool talking=false,menuOpen=false;
static unsigned pending=0;
static int phase=0;

static unsigned button(int code){
    switch(code){
    case AKEYCODE_BUTTON_THUMBL:return 1u<<27;
    case AKEYCODE_BUTTON_THUMBR:return 1u<<26;
    case AKEYCODE_BUTTON_R2:return 1u<<24;
    case AKEYCODE_BUTTON_L2:return 1u<<25;
    case AKEYCODE_BUTTON_A:return Cross;
    case AKEYCODE_BUTTON_B:return Circle;
    case AKEYCODE_BUTTON_X:return Square;
    case AKEYCODE_BUTTON_Y:return Triangle;
    case AKEYCODE_BUTTON_L1:return L;
    case AKEYCODE_BUTTON_R1:return R;
    case AKEYCODE_BUTTON_START:return Start;
    case AKEYCODE_BUTTON_SELECT:return Select;
    case AKEYCODE_DPAD_UP:return Up;
    case AKEYCODE_DPAD_DOWN:return Down;
    case AKEYCODE_DPAD_LEFT:return Left;
    case AKEYCODE_DPAD_RIGHT:return Right;
    default:return 0;
    }
}
static int32_t processInput(android_app* app,AInputEvent* e){
    int id=AInputEvent_getDeviceId(e);

    if(AInputEvent_getType(e)==AINPUT_EVENT_TYPE_KEY){
        auto b=button(AKeyEvent_getKeyCode(e));
        if(!b) return 0;
        input.key(id,b,AKeyEvent_getAction(e)==AKEY_EVENT_ACTION_DOWN &&
            !(AKeyEvent_getFlags(e)&AKEY_EVENT_FLAG_CANCELED));
        return 1;
    }
    if(AInputEvent_getType(e)!=AINPUT_EVENT_TYPE_MOTION) return 0;
    int source=AInputEvent_getSource(e);
    int raw=AMotionEvent_getAction(e), action=raw&AMOTION_EVENT_ACTION_MASK;
    if(source&AINPUT_SOURCE_CLASS_JOYSTICK){
        auto axis=[&](int n){return AMotionEvent_getAxisValue(e,n,0);};
        input.devices[id].axes=action==AMOTION_EVENT_ACTION_CANCEL?State{}:
            Input::stick(axis(AMOTION_EVENT_AXIS_X),axis(AMOTION_EVENT_AXIS_Y),
                axis(AMOTION_EVENT_AXIS_HAT_X),axis(AMOTION_EVENT_AXIS_HAT_Y));
        return 1;
    }
    if(!app->window || (source&AINPUT_SOURCE_TOUCHSCREEN)!=AINPUT_SOURCE_TOUCHSCREEN) return 0;
    input.fingers.clear();
    if(action==AMOTION_EVENT_ACTION_CANCEL || action==AMOTION_EVENT_ACTION_UP) return 1;

    float k=540.f/ANativeWindow_getHeight(app->window);
    float width=k*ANativeWindow_getWidth(app->window);
    for(size_t i=0;i<AMotionEvent_getPointerCount(e);i++){
        if(action==AMOTION_EVENT_ACTION_POINTER_UP&&i==size_t(raw>>8))continue;
        float x=k*AMotionEvent_getX(e,i),y=k*AMotionEvent_getY(e,i);
        State s;
        if(phase){
            float u=x-width/2;
            if(phase>=4)s.held=Circle;
            else if(phase==1&&x>=width-225&&y>=135&&y<191)s.held=R;
            else if(phase==2){
                float k=72*std::min(1.f,width/600);
                int col=int(floorf(u/k+3.5f)),row=int(floorf((y-255)/k+1.5f));
                if(y>410)s.held=Cross;
                else if(col>=0&&col<7&&row>=0&&row<3)s.held=1u<<(10+7*row+col);
            }else if(phase==1&&y>=414&&y<=481&&fabsf(u)<300)s.held=1u<<(10+int((u+300)/120));
        }else if(menuOpen){
            float left=width/2-300;
            if(x>=left+18&&x<left+187&&y>=128&&y<416){
                s.held=1u<<(16+int((y-128)/48));
            }else if(x>=left+204&&x<=left+577&&y>=357&&y<=412)s.held=Circle;
            else if(x>=left+520&&y<125)s.held=Select;
        }else if(talking)s.held=Circle;
        else if(y>=146&&y<=190&&x>=135&&x<=227)s.held=1u<<28;
        else if(y>=146&&y<=190&&x>=22&&x<=126)s.held=1u<<27;
        else if(y>=94&&y<=138&&x>=22&&x<=126)s.held=1u<<24;
        else if(y>=94&&y<=138&&x>=135&&x<=227)s.held=1u<<25;
        else if(y>=94&&y<=138&&x>=236&&x<=338)s.held=1u<<26;
        else if(x>=266&&x<=338&&y>=22&&y<=82)s.held=Select;
        else if(hypotf(x-width+86,y-315)<46)s.held=Circle;
        else if(fabsf(y-50)<27&&fabsf(x-width+290)<25)s.held=L;
        else if(fabsf(y-50)<27&&fabsf(x-width+238)<25)s.held=R;
        else if(fabsf(y-50)<27&&fabsf(x-width+172)<25)s.held=Square;
        else if(fabsf(y-50)<27&&fabsf(x-width+120)<25)s.held=Triangle;
        else if(x<width*.42f&&y>235)s=Input::stick((x-105)/61,(y-421)/61);
        else if(hypotf(x-width+96,y-432)<70)s.held=Cross;
        else if(hypotf(x-width+52,y-50)<34)s.held=Start;
        input.fingers[AMotionEvent_getPointerId(e,i)]=s;
    }
    return 1;
}
#include "render.hpp"
#include <chrono>
#include <android/asset_manager.h>
#include <memory>
#include "stream.hpp"
struct Game{
    SceneStream stream;
    Renderer gpu;
    World w;
    explicit Game(Content c):w(std::move(c)){}
    bool ready=false,focused=false;
};
extern "C" void android_main(android_app* app){
    std::unique_ptr<Game> owner;
    auto readAsset=[manager=app->activity->assetManager](const std::string& name){
            auto path="game/"+name;
            std::unique_ptr<AAsset,decltype(&AAsset_close)> a(AAssetManager_open(manager,path.c_str(),AASSET_MODE_BUFFER),AAsset_close);
            requireData(a&&AAsset_getLength(a.get())>0&&AAsset_getLength(a.get())<=64*1024*1024,path);
            const char* p=static_cast<const char*>(AAsset_getBuffer(a.get()));
            requireData(p!=nullptr,path);
            return std::string(p,AAsset_getLength(a.get()));
        };
    try{
        Content data(readAsset);
        data.atlas.load(readAsset("atlas.motion"));
        data.installScenes(readAsset,true);
        owner=std::make_unique<Game>(std::move(data));
    }catch(const std::exception& e){LOGI("content error %s",e.what());ANativeActivity_finish(app->activity);return;}
    auto& game=*owner;
    if(game.w.data.maps.at(2).episode>=0){
        game.w.pc=game.w.data.labels.at(game.w.data.maps[2].entry);
        game.w.budget=256;
    }
    if(app->activity->internalDataPath)game.w.slot=std::string(app->activity->internalDataPath)+"/brook3.sav";
    LOGI("content maps=%d ops=%d trees=%d",int(game.w.data.maps.size()),int(game.w.data.code.size()),int(game.w.data.maps[0].trees.size()));
    auto* vm=app->activity->vm;
    if(vm->AttachCurrentThread(&game.gpu.env,nullptr)!=JNI_OK)return;
    game.gpu.activity=app->activity->clazz;
    app->userData=&game;
    app->onInputEvent=[](android_app* a,AInputEvent* e)->int32_t{
        unsigned before=input.read().held;
        int result=processInput(a,e);
        pending|=input.read().held&~before;
        return result;
    };
    app->onAppCmd=[](android_app* a,int32_t cmd){
        auto& g=*static_cast<Game*>(a->userData);
        if(cmd==APP_CMD_INIT_WINDOW&&a->window){
            g.ready=g.gpu.init(a->window,g.w);
            if(!g.ready)LOGI("EGL init failed %x",eglGetError());
        }
        if(cmd==APP_CMD_LOW_MEMORY)g.stream.trim(g.w,0);
        if(cmd==APP_CMD_GAINED_FOCUS)g.focused=true;
        if(cmd==APP_CMD_LOST_FOCUS||cmd==APP_CMD_PAUSE||cmd==APP_CMD_TERM_WINDOW){
            if(g.ready){g.gpu.sound(g.w.soundLevel,2,0);g.gpu.oldVolume=-1;}
            input.reset();pending=0;g.w.previous=0;g.focused=false;
        }
        if(cmd==APP_CMD_TERM_WINDOW){g.gpu.stop();g.ready=false;}
    };
    using Clock=std::chrono::steady_clock;
    auto last=Clock::now();
    float t=0,elapsed=0;int frames=0;
    while(!app->destroyRequested){
        android_poll_source* src=nullptr;
        ALooper_pollOnce(game.ready&&game.focused?0:-1,nullptr,nullptr,reinterpret_cast<void**>(&src));
        if(src)src->process(app,src);
        if(!game.ready||!game.focused||app->destroyRequested)continue;
        auto now=Clock::now();
        float dt=std::chrono::duration<float>(now-last).count();last=now;
        if(dt>.5f)dt=0;
        auto s=input.read();
        s.held|=pending;pending=0;
        game.stream.tick(game.w,readAsset);
        auto activeTracks=game.w.tracks.size();
        game.w.step(s,dt);
        if(activeTracks!=game.w.tracks.size())LOGI("vm workers=%zu yaw=%.3f zoom=%.3f",game.w.tracks.size(),game.w.yaw,game.w.zoom);
        auto& w=game.w;
        phase=w.battle.phase;
        auto& cache=game.gpu.models;
        if(w.trial||phase)cache.preload(readAsset);
        if(cache.poll())LOGI("beacon triangles=%d",cache.cached?int(cache.cached->tris.size()):-1);
        if(!w.trial&&!phase&&cache.cached){cache.release();LOGI("beacon released");}
        talking=game.w.line!=0;menuOpen=game.w.menu; t+=dt; elapsed+=dt; frames++;
        if(elapsed>.5f){
            LOGI("x=%.2f z=%.2f dist=%.2f fps=%.1f yaw=%.2f zoom=%.2f line=%d room=%d chest=%d done=%d dir=%d frame=%d menu=%d tab=%d notice=%d pc=%d fault=%d boots=%d fast=%d",game.w.x,game.w.z,game.w.travel,frames/elapsed,game.w.yaw,game.w.zoom,game.w.line,game.w.inside(),game.w.opened(),game.w.delivered(),game.w.direction(),game.w.frame(t),game.w.menu,game.w.tab,game.w.notice,game.w.pc,game.w.fault,game.w.boots,game.w.fast);
            if(w.layout().episode>=0){
                auto target=w.nearby();
                LOGI("district scene=%d via=%d pos=%.2f,%.2f,%.2f target=%s pc=%d fault=%d",w.mapId,w.vars[14],w.x,w.elevation,w.z,target?target->label.c_str():"none",w.pc,w.fault);
                LOGI("zeiss episode=%d target=%s line=%d fault=%d",w.scenario.system[66],target?target->label.c_str():"none",w.line,w.fault);
            }
            if(w.mapId==2)LOGI("ridge pos=%.2f,%.2f height=%.2f flag=%d depth=%d line=%d pc=%d fault=%d tracks=%d count=%d atlas=%d motion=%d",w.x,w.z,w.groundAt(w.x,w.z),w.vars[5],w.depth,w.line,w.pc,w.fault,int(w.tracks.size()),w.vars[6],w.pose().index,w.moving?(w.running?2:1):0);
            auto& b=w.battle;
            if(phase&&b.squad)LOGI("squad lock=%d bow=%d heal=%d slow=%d",b.e,b.bowAT,b.healAT,b.slow);
            if(w.trial||phase||w.fade>0)LOGI("trial=%d phase=%d hp=%d foe=%d energy=%d player=%d enemy=%d msg=%d AT=%d/%d ally=%d other=%d",w.trial,phase,b.hp,b.foe,b.energy,b.p,b.e,b.message,b.heroAT,b.foeAT,b.allyHP,b.otherHP);
            frames=0;elapsed=0;
        }
        if(!game.gpu.render(game.w,t,s)){LOGI("swap failed %x",eglGetError());game.ready=false;}
    }
    game.gpu.sound(0,0,0);phase=0;
    game.gpu.stop();input.reset();talking=menuOpen=false;pending=0;vm->DetachCurrentThread();
}




