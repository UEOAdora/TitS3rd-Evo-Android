#pragma once
#include "world.hpp"
#include "model.hpp"
#include <GLES3/gl3.h>
#include <EGL/egl.h>
#include <android/log.h>
#include <android/native_window.h>
#include <cstdint>
#include <cstddef>
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO,"Brook",__VA_ARGS__)
#include "terrain_gpu.hpp"
struct Vertex{P p;float r,g,b,a;Point tree;};
constexpr float tau=6.2831853f;
struct Mesh{
    std::vector<Vertex> v;
    float alpha=1;
    Point tree={100,100};
    void pt(P p,int c,float l){
        v.push_back({p,((c>>16)&255)*l/255,((c>>8)&255)*l/255,(c&255)*l/255,alpha,tree});
    }
    void tri(P a,P b,P c,int col,float l=1){pt(a,col,l);pt(b,col,l);pt(c,col,l);}
    void quad(P a,P b,P c,P d,int col,float l=1){tri(a,b,c,col,l);tri(c,d,a,col,l);}
    void flat(float x,float y,float z,float w,float d,int col){
        w*=.5;d*=.5;
        quad({x-w,y,z-d},{x+w,y,z-d},{x+w,y,z+d},{x-w,y,z+d},col);
    }
    void box(float x,float y,float z,float w,float h,float d,int col){
        flat(x,y+h,z,w,d,col);
        float a=x-w/2,b=x+w/2,f=z+d/2;
        for(float k:{a,b})quad({k,y,f},{k,y+h,f},{k,y+h,z-d/2},{k,y,z-d/2},col,.66f);
        quad({a,y,f},{a,y+h,f},{b,y+h,f},{b,y,f},col,.80);
    }
    // Tapered polygonal segment, base height y
    void ring(float x,float y,float z,float r,float top,float h,int col,int n=9,float depth=1){
        auto edge=[&](int i,float rad,float dy){return P{x+rad*cosf(i*tau/n),y+dy,z+depth*rad*sinf(i*tau/n)};};
        for(int i=0;i<n;i++){
            auto a=edge(i,top,h),b=edge(i+1,top,h);
            quad(edge(i,r,0),a,b,edge(i+1,r,0),col,.82f-.18f*cosf((i+.5f)*tau/n));
            if(top)tri(a,b,{x,y+h,z},col);
        }
    }
    void disc(float x,float z,float r,int col,float y=.02f,float d=.75f){
        ring(x,y,z,r,r,0,col,12,d);
    }
    void pine(float x,float z,float h){
        tree={x,z};
        disc(x+.25,z,h*.32,0x438461);
        ring(x,0,z,.18,.11,1.2,0x82482f,6);
        for(int i=0;i<3;i++)ring(x,h*(.16+.21*i),z,h*(.31-.05*i),0,h*.46,
           i==0?0x187064:i==1?0x259475:0x52b983,8);
        tree={100,100};
    }
    void cabin(){
        box(-5.5,0,-4.8,4.9,2.4,4,0xffe6ac);
        for(float x:{-7.88f,-6.23f,-4.77f,-3.12f})box(x,0,-2.76,.14,2.45,.14,0x774331);
        box(-5.5,0,-2.69,1.24,1.94,.13,0x83432a);
        for(int i=-2;i<3;i++)box(-5.5+i*.215,.05,-2.60,.19,1.76,.05,0xb6693b);
        box(-5.12,.85,-2.55,.12,.12,.08,0xffd360);
        for(float x:{-7.05f,-3.95f}){
            box(x,.86,-2.69,1.06,1.05,.1,0x593039);
            box(x,.95,-2.61,.88,.85,.08,0xffdf76);
            box(x,.95,-2.55,.07,.85,.05,0x914730);
            box(x,1.35,-2.54,.92,.07,.05,0x914730);
            box(x,.73,-2.53,1.22,.18,.4,0x9e4e31);
        }
        box(-5.5,2.3,-2.64,5.6,.18,.38,0x693746);
        for(int i=0;i<8;i++){
            float z=-2.38-i*.33f,y=2.42+i*.21f;
            quad({-8.3f,y,z},{-8.3f,y+.21f,z-.33f},{-2.7f,y+.21f,z-.33f},{-2.7f,y,z},i%2?0xd65737:0xe56b42);
        }
        for(float k:{-8.3f,-2.7f})tri({k,2.4f,-2.38f},{k,4.1f,-5.02f},{k,2.4f,-6.8f},0xae5236);
        box(-7,3,-4.25,.6,1.35,.65,0xae765e);
        box(-7,4.35,-4.25,.76,.18,.79,0xffd195);
    }
    void landscape(const World&w){
        const auto& m=w.layout();
        float river=m.river;
        flat(0,-.37,0,64,48,0x38bbcc);
        for(float side:{-1.f,1.f}){
            box(river+side*14.5f,-.36,0,24,.36,48,0x88c967);
            box(river+side*2.46f,-.35,0,.2,.26,48,0xcba471);
        }
        unsigned seed=23;
        auto rnd=[&](){seed=1664525u*seed+1013904223u;return (seed>>8)/16777216.f;};
        for(int i=0;i<1500;i++){
            float x=rnd()*32-16,z=rnd()*24-12;
            if(fabsf(x-river)<2.6f){
                flat(x,-.355,z,.12+rnd()*.69,.04+rnd()*.06,i%4?0x53cdd3:0x93e3df);
                continue;
            }
            if(fabsf(z)<1.5||fabsf(x-m.house.x)<1.2)continue;
            float r=.04f+rnd()*.13f;
            flat(x,.009,z,r*2,r,i%2?0xa7d76a:0x71b965);
            if(i%5==0){
                tri({x-r,.01,z},{x,.25f,z},{x+r,.01,z},0x40885b);
                ring(x,.17,z,.085,.07,.09,i%3?0xffef9b:0xff8871,5);
            }
        }
        for(int i=-32;i<28;i++){
            float x=i*.5f;
            if(fabsf(x-river)<2.75f)continue;
            flat(x,.012,0,.51,2.6+rnd()*.36,0xe9c98a);
            for(int j=0;j<4;j++)flat(x+rnd()*.3,.015,rnd()*2.4-1.2,.12+rnd()*.27,.11,j%2?0xdab479:0xf6d99d);
        }
        flat(m.house.x,.017,m.house.z+1,2.06,2.1,0xe9c98a);
        box(river,-.1,0,6,.14,3,0x84492d);
        for(int i=0;i<16;i++)box(river-2.8125f+i*.375f,0,0,.36,.075,3,i%2?0xc78650:0xdda469);
        for(float z:{-1.43f,1.43f}){
            box(river,.58,z,6.2,.14,.16,0x975038);
            for(int i=0;i<=4;i++){
                box(river-3+i*1.5,0,z,.22,.88,.22,0x733f36);
                box(river-3+i*1.5,.88,z,.26,.1,.26,0xffc064);
            }
        }
        for(auto p:m.trees)pine(p.x,p.z,2.2f+rnd()*1.6f);
        size_t begin=v.size();
        cabin();
        for(;begin<v.size();begin++){
            v[begin].p.x+=m.house.x+5.5f;
            v[begin].p.z+=m.house.z+2.8f;
        }
    }
    void room(){
        flat(0,-.05,0,80,80,0x203146);
        for(int i=-7;i<=7;i++)box(0,-.04,i*.5,9.8,.04,.49,i%2?0xb1734a:0xc58151);
        box(0,0,-3.8,10,3.5,.3,0xffdda1);
        for(float x:{-4.8f,4.8f}){
            box(x,0,0,.3,1.2,7.5,0x854238);
            box(x,0,-3.5,.35,3.5,.35,0x854238);
        }
        for(float x:{-2.7f,2.7f}){
            box(x,1.1,-3.55,1.9,1.8,.2,0x723646);
            box(x,1.22,-3.42,1.64,1.56,.1,0x96e0e4);
            box(x,1.2,-3.33,.1,1.6,.1,0x8a4c36);
            box(x,2,-3.33,1.7,.1,.1,0x8a4c36);
        }
        box(-3.35,0,-2.36,1.96,1.08,1.45,0x7b4232);
        box(-3.35,1.08,-2.36,2.14,.14,1.6,0xf3b361);
        ring(-3,1.22,-2.27,.17,.19,.46,0x32c1be);
        ring(-3,1.65,-2.27,.38,.14,.43,0x5fab5a);
        flat(0,.01,0,4.7,4.3,0xf4b851);
        flat(0,.015,0,4.46,4.06,0xb73847);
        flat(0,.019,0,4,3.65,0xe0604e);
        flat(0,.02,3.32,2.8,.55,0xffcf6c);
        for(int i=0;i<3;i++)tri({-.22f,.025f,3.f+i*.21f},{.22f,.025f,3.f+i*.21f},{0,.025f,3.2f+i*.21f},0x783f34);
    }
    void chest(bool opened,Point at){
        size_t begin=v.size();
        box(9.8,0,-1.2,1.25,.62,.82,0xab5026);
        box(9.8,.62,opened?-1.56:-1.2,1.3,opened?.72:.23,opened?.18:.88,0xf4a73a);
        if(opened)flat(9.8,.63,-1.18,1.1,.58,0x4a2935);
        for(float x:{9.3f,10.3f})box(x,0,-.78,.11,.65,.08,0xffdf6a);
        box(9.8,.36,-.72,.21,.21,.11,0xffe46a);
        for(;begin<v.size();begin++){
            v[begin].p.x+=at.x-9.8f;
            v[begin].p.z+=at.z+1.2f;
        }
    }
    void textured(P a,P b,P c,P d,int frame,int row){
        float u=frame*.1f+.0006f,v0=row/16.f+.0004f;
        float right=u+.0988f,bottom=v0+.0617f;
        if(frame<0){u=v0=0;right=bottom=1;}
        auto add=[&](P p,float x,float y){v.push_back({p,1,1,1,1,{x,y}});};
        add(a,u,v0);add(b,right,v0);add(c,right,bottom);
        add(c,right,bottom);add(d,u,bottom);add(a,u,v0);
    }
    void actor(float x,float z,float yaw,float y,int frame,int row,const Motion& clip){
        float c=cosf(yaw),s=sinf(yaw);
        auto p=[&](float u,float h){u+=(.5f-clip.ax)*1.94f;h+=clip.ay*1.94f-1.86f;return P{x+u*c-.67f*h*s,y+.74f*h,z-u*s-.67f*h*c};};
        textured(p(-.97,1.86),p(.97,1.86),p(.97,-.08),p(-.97,-.08),frame,row);
    }
    void sprite(float x,float z,float yaw,float y,const SpritePose& f){
        const float c=cosf(yaw),s=sinf(yaw),unit=1.94f/96;
        auto corner=[&](float i,float j){
            float u=((i-f.ax)*f.w*f.sx+f.ox)*unit,h=((f.ay-j)*f.h*f.sy-f.oy)*unit;
            P p{x+u*c-.67f*h*s,y+.74f*h,z-u*s-.67f*h*c};
            v.push_back({p,1,1,1,1,{(f.x+.5f+i*(f.w-1))/1024,(f.y+.5f+j*(f.h-1))/2048}});
        };
        corner(0,0);corner(1,0);corner(1,1);corner(1,1);corner(0,1);corner(0,0);
    }
    void hud(float width, pad::State s){
        auto dot=[&](float x,float y,float r,int color,float a){
            alpha=a;
            for(int i=0;i<48;i++){
                auto p=[&](int j){return P{x+r*cosf(j*tau/48),y+r*sinf(j*tau/48),0};};
                tri({x,y,0},p(i),p(i+1),color);
            }
        };
        auto button=[&](float x,float y,float r,bool held){
            dot(x,y,r,0xf8ffe9,.77);dot(x,y,r-2,held?0x237d76:0x122538,.78);
        };
        button(105,421,73,s.x||s.y);
        dot(105+42*s.x,421+42*s.y,28,0xffffff,.82);
        float x=width-96;
        button(x,432,51,s.held&pad::Cross);
        alpha=1;
        for(float dx:{-15.f,5.f}){
            for(float k:{-1.f,1.f})quad({x+dx-7,432+k*16,0},{x+dx,432+k*16,0},
                {x+dx+14,432,0},{x+dx+7,432,0},0xffedb5);
        }
        button(width-52,50,25,s.held&pad::Start);
        x=width-52;
        alpha=1;
        tri({x-14,50,0},{x,37,0},{x+14,50,0},0xffedb5);
        quad({x-9,50,0},{x+9,50,0},{x+9,60,0},{x-9,60,0},0xffedb5);
    }
};

struct Renderer{
    EGLDisplay display=EGL_NO_DISPLAY;
    EGLSurface surface=EGL_NO_SURFACE;
    EGLContext context=EGL_NO_CONTEXT;
    GLuint program=0,buffers[2]{};
    GLint camera=-1,player=-1,cutaway=-1;
    int count=0;
    Mesh dynamic;
    TerrainGpu terrain;
    GLint cutoff=-1,stepOffset=-1;
    void stop(){
        if(eglGetCurrentContext()==context&&context)terrain.release();else terrain=TerrainGpu{};
        surfaceMap=0;
        if(display!=EGL_NO_DISPLAY){
            eglMakeCurrent(display,EGL_NO_SURFACE,EGL_NO_SURFACE,EGL_NO_CONTEXT);
            if(surface)eglDestroySurface(display,surface);
            if(context)eglDestroyContext(display,context);
            eglTerminate(display);
        }
        display=EGL_NO_DISPLAY; surface=EGL_NO_SURFACE; context=EGL_NO_CONTEXT;
    }
    bool shader(GLenum type,const char* source){
        GLuint id=glCreateShader(type);
        glShaderSource(id,1,&source,nullptr); glCompileShader(id);
        GLint ok=0;glGetShaderiv(id,GL_COMPILE_STATUS,&ok);
        if(!ok){char msg[1024]{};glGetShaderInfoLog(id,1024,nullptr,msg);LOGI("%s",msg);}
        else glAttachShader(program,id);
        glDeleteShader(id);return ok;
    }
    bool init(ANativeWindow* win,const World&w){
        stop();
        display=eglGetDisplay(EGL_DEFAULT_DISPLAY);
        if(!eglInitialize(display,nullptr,nullptr))return false;
        EGLint spec[]={EGL_SURFACE_TYPE,EGL_WINDOW_BIT,EGL_RENDERABLE_TYPE,0x40,EGL_DEPTH_SIZE,16,
            EGL_RED_SIZE,8,EGL_GREEN_SIZE,8,EGL_BLUE_SIZE,8,EGL_NONE};
        EGLConfig config; EGLint n=0,fmt;
        if(!eglChooseConfig(display,spec,&config,1,&n)||!n)return false;
        eglGetConfigAttrib(display,config,EGL_NATIVE_VISUAL_ID,&fmt);
        ANativeWindow_setBuffersGeometry(win,0,0,fmt);
        EGLint version[]={EGL_CONTEXT_CLIENT_VERSION,3,EGL_NONE};
        context=eglCreateContext(display,config,EGL_NO_CONTEXT,version);
        surface=eglCreateWindowSurface(display,config,win,nullptr);
        if(!context||!surface||!eglMakeCurrent(display,surface,surface,context))return false;
        eglSwapInterval(display,1);
        LOGI("GPU %s / %s",glGetString(GL_RENDERER),glGetString(GL_VERSION));
        program=glCreateProgram();
        if(!shader(GL_VERTEX_SHADER,R"(#version 300 es
layout(location=0) in vec3 p;
layout(location=1) in vec4 rgba;
layout(location=2) in vec2 tree;
uniform vec4 cam;
uniform vec2 player;
uniform vec2 cutaway;
uniform vec3 stepOffset;
out highp vec4 localView;
uniform vec2 rotation;
uniform int mode;
out vec2 uv;
out vec4 tint;
void main(){
  vec3 q=p+stepOffset-vec3(cam.x,0.,cam.y);
  uv=tree;
  mat2 turn=mat2(rotation.x,rotation.y,-rotation.y,rotation.x);
  q.xz=turn*q.xz;
  vec2 d=turn*(tree-player);
  vec2 rel=turn*(p.xz-player);
  float h=p.y-cutaway.y;
  localView=vec4(rel.x,h*.74-rel.y*.67-.65,cutaway.x*(.74*rel.y+.67*h),h);
  float cover=(1.-smoothstep(.75,1.65,abs(d.x)))*smoothstep(0.,.65,d.y)*(1.-smoothstep(3.,4.6,d.y));
  if(mode==0)q.y*=1.-.90*cover;
  if(cam.w>0.) gl_Position=vec4(q.x*cam.z,(q.y*.74-q.z*.67)*cam.w,-(.74*q.z+.67*q.y)/56.,1.);
  else gl_Position=vec4(p.x*cam.z-1.,1.+p.y*cam.w,0.,1.);
  tint=rgba;
})")||!shader(GL_FRAGMENT_SHADER,R"(#version 300 es
precision mediump float;
in vec4 tint;
out vec4 color;
uniform sampler2D atlas;
uniform float cutoff;
uniform highp int mode;
in highp vec2 uv;
in highp vec4 localView;
void main(){
  color=mode==1?texture(atlas,uv)*tint:tint;
  if(mode>=2){
    // Reveal the area around the player only when foreground geometry covers it.
    if(localView.z>0.55&&localView.w>.42){
      float r=length(localView.xy*vec2(.82,1.));
      if(r<2.5){
        float noise=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
        if(r<1.85+noise*.65)discard;
      }
    }
    color=vec4(tint.rgb*tint.a,tint.a);
    if(mode==3||mode==5) color*=texture(atlas,uv);
    if(mode>=4)color*=.19;
    if(color.a<cutoff) discard;
  }else if(color.a<.02)discard;
}
)"))return false;
        glLinkProgram(program);GLint linked;glGetProgramiv(program,GL_LINK_STATUS,&linked);
        if(!linked)return false;
        cutaway=glGetUniformLocation(program,"cutaway");
        glUseProgram(program);player=glGetUniformLocation(program,"player");camera=glGetUniformLocation(program,"cam");
        glGenBuffers(2,buffers);glBindBuffer(GL_ARRAY_BUFFER,buffers[0]);
        geometry(w);
        if(!setupTextures())return false;
        glEnableVertexAttribArray(0);glEnableVertexAttribArray(1);glEnableVertexAttribArray(2);
        glBlendFunc(GL_SRC_ALPHA,GL_ONE_MINUS_SRC_ALPHA);
        return glGetError()==GL_NO_ERROR;
    }
    void batch(bool stream){
        glBindBuffer(GL_ARRAY_BUFFER,buffers[stream]);
        if(stream)glBufferData(GL_ARRAY_BUFFER,dynamic.v.size()*sizeof(Vertex),dynamic.v.data(),GL_STREAM_DRAW);
        glVertexAttribPointer(0,3,GL_FLOAT,GL_FALSE,sizeof(Vertex),nullptr);
        glVertexAttribPointer(1,4,GL_FLOAT,GL_FALSE,sizeof(Vertex),(void*)sizeof(P));
        glVertexAttribPointer(2,2,GL_FLOAT,GL_FALSE,sizeof(Vertex),(void*)offsetof(Vertex,tree));
        glDrawArrays(GL_TRIANGLES,0,stream?dynamic.v.size():count);
        dynamic.v.clear();
    }
    GLuint textures[3]{};
    GLint textureMode=-1,rotation=-1;
    JNIEnv* env=nullptr;
    jobject activity=nullptr;
    jmethodID uploadUI=nullptr;
    int lastWidth=-1,lastStatus=-1,lastLine=-1,lastChars=-1,lastAction=-1;
    bool loadedRoom=false;
    void geometry(const World&w){
        Mesh scene;
        loadedRoom=w.inside();
        if(loadedRoom)scene.room();else scene.landscape(w);
        count=scene.v.size();
        glBindBuffer(GL_ARRAY_BUFFER,buffers[0]);
        glBufferData(GL_ARRAY_BUFFER,count*sizeof(Vertex),scene.v.data(),GL_STATIC_DRAW);
    }
    bool setupTextures(){
        stepOffset=glGetUniformLocation(program,"stepOffset");
        cutoff=glGetUniformLocation(program,"cutoff");
        textureMode=glGetUniformLocation(program,"mode");
        rotation=glGetUniformLocation(program,"rotation");
        glGenTextures(3,textures);
        for(int i=2;i>=0;i--){
            glBindTexture(GL_TEXTURE_2D,textures[i]);
            glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,GL_LINEAR);
            glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAG_FILTER,GL_LINEAR);
            glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_S,GL_CLAMP_TO_EDGE);
            glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_T,GL_CLAMP_TO_EDGE);
        }
        auto cls=env->GetObjectClass(activity);
        glBindTexture(GL_TEXTURE_2D,textures[2]);
        auto atlasMethod=env->GetMethodID(cls,"actorTexture","()Z");
        if(!atlasMethod||!env->CallBooleanMethod(activity,atlasMethod)){env->DeleteLocalRef(cls);return false;}
        glBindTexture(GL_TEXTURE_2D,textures[0]);
        auto upload=env->GetMethodID(cls,"texture","()Z");
        prior.fill(0);
        oldVolume=-1;
        trialUI=env->GetMethodID(cls,"trialUI","(IIIIIIIIIIIIIIIIIIIII)V");
        soundMethod=env->GetMethodID(cls,"sound","(III)V");
        uploadUI=env->GetMethodID(cls,"interfaceTexture","(IIIII)I");
        env->DeleteLocalRef(cls);
        lastWidth=-1;
        return trialUI&&soundMethod&&upload&&uploadUI&&env->CallBooleanMethod(activity,upload);
    }
    ModelCache models;
    GLuint surfaceMap=0;
    Mesh mapped;
    void bindModel(){
        if(surfaceMap||!models.cached||models.cached->diffuse.empty())return;
        glGenTextures(1,&surfaceMap);
        glBindTexture(GL_TEXTURE_2D,surfaceMap);
        glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,GL_LINEAR);
        glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAG_FILTER,GL_LINEAR);
        glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_S,GL_CLAMP_TO_EDGE);
        glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_T,GL_CLAMP_TO_EDGE);
        auto cls=env->GetObjectClass(activity);
        auto method=env->GetMethodID(cls,"modelTexture","(Ljava/lang/String;)Z");
        auto path=env->NewStringUTF(models.cached->diffuse.c_str());
        if(!env->CallBooleanMethod(activity,method,path)){
            glDeleteTextures(1,&surfaceMap);surfaceMap=0;models.cached->diffuse.clear();
        }
        env->DeleteLocalRef(path);env->DeleteLocalRef(cls);
        LOGI("model texture=%u",surfaceMap);
    }
    jmethodID trialUI=nullptr,soundMethod=nullptr;
    std::array<int,21> prior{};
    int oldVolume=-1,oldFx=0;
    bool wasBattle=false;
    void sound(int volume,int state,int effect){
        if(soundMethod)env->CallVoidMethod(activity,soundMethod,volume,state,effect);
    }
    bool arena(World&w,float time,int width,int height){
        bindModel();
        auto& b=w.battle;
        bool stage=w.trial;
        float ui=540.f*width/height;
        float scale=48*std::min(1.f,ui/600);
        float angle=stage?w.showYaw:0;
        float zoom=stage?w.showZoom:1;
        glUniform2f(rotation,cosf(angle),sinf(angle));
        glUniform2f(player,0,0);
        glUniform4f(camera,0,.47f,scale*zoom*2/ui,scale*zoom/270);
        glUniform1i(textureMode,0);
        dynamic.alpha=1;
        dynamic.flat(0,-.28,0,64,64,0x19545a);
        dynamic.box(0,-.22,0,11.1,.18,7.04,0x173d46);
        auto x=[](int i){return (i%7-3)*1.5f;};
        auto z=[](int i){return (i/7-1)*2.24f;};
        for(int i=0;i<21;i++){
            int col=i%2?0x5b987f:0x639f80;
            if(!stage){
                if(b.phase==Battle::Target&&b.reachable(i))col=0x62d6c3;
                if(b.squad&&b.phase==Battle::Command&&b.choice==Battle::Wind&&Battle::distance(i,b.e)<=2)col=0x91be73;
                if(b.squad&&((i==b.healer&&b.healHP)||(i==b.archer&&b.bowHP)))col=0x4c829e;
                if(i==b.p)col=0x36aacc;
                if(b.allyHP&&i==b.ally)col=0x398999;
                if(b.otherHP&&i==b.other)col=b.choice==Battle::Wind&&Battle::distance(b.other,b.e)<=2?0xf6b756:0xa55a50;
                if(i==b.e)col=0xdc8056;
                if(b.phase==Battle::Target&&i==b.cursor)col=0xffcd65;
            }
            dynamic.flat(x(i),0,z(i),1.46,2.17,col);
        }
        for(int k:{-1,1}){
            for(int j=-7;j<=7;j++){
                float h=1.4f+.53f*sinf(float(j*13));
                dynamic.ring(j*1.34f,-.25,k*5.9f,1.14,.32,h,j%2?0x286459:0x35785d,6);
                dynamic.ring(k*8,-.25,j*1.34f,1.15,.4,h+.3,0x37785e,7);
            }
            for(int j:{-1,1}){
                float ox=k*5.94f,oz=j*3.02f;
                dynamic.disc(ox,oz,.68,0x17344a);
                if(models.cached)for(auto& f:models.cached->tris){
                    auto tr=[&](Model::V v){return P{v.x+ox,v.y+(f.node=="Beacon"?.12f*sinf(3*time):0),v.z+oz};};
                    if(surfaceMap&&f.a.textured){
                        for(auto v:{f.a,f.b,f.c})mapped.v.push_back({tr(v),1,1,1,1,v.uv});
                    }else dynamic.tri(tr(f.a),tr(f.b),tr(f.c),f.rgb);
                }
            }
        }
        float px=stage?w.showPlayer.x:x(b.p),pz=stage?w.showPlayer.z:z(b.p);
        float ex=x(b.e),ez=z(b.e);
        dynamic.disc(px,pz,.49,0x214e56);
        if(stage)dynamic.disc(w.showNpc.x,w.showNpc.z,.45,0x304e49);
        else if(b.allyHP)dynamic.disc(x(b.ally),z(b.ally),.45,0x304e49);
        auto slime=[&](float ex,float ez,int tint){
            float bob=.12f+.09f*sinf(4*time);
            dynamic.disc(ex,ez,.64,0x643f3c);
            dynamic.ring(ex,bob,ez,.46,.61,.5,0x225356);
            dynamic.ring(ex,bob+.48f,ez,.65,.33,.49,tint);
            for(int k:{-1,1}){
                dynamic.ring(ex+k*.18f,bob+.24f,ez+.53f,.065,.065,.18,0xfdf077);
                dynamic.ring(ex+k*.14f,bob+.92f,ez,.17,0,.36,0x61c560);
            }
        };
        if(!stage&&b.squad&&b.foe){
            float h=1.8f+.09f*sinf(time*5);
            dynamic.ring(ex,h,ez,0,.18,.26,0xffdc6b,4);
        }
        if(!stage&&b.foe)slime(ex,ez,0xabdd4c);
        if(!stage&&b.otherHP)slime(x(b.other),z(b.other),0xf19a62);
        if(!stage&&b.phase==Battle::Resolve&&b.timer>.14f&&(b.message==2||b.message==3||b.message==6||b.message==7)){
            float a=b.message<5?ex:px,d=b.message<5?ez:pz;
            for(int i=0;i<10;i++){
                float u=i*tau/10+time*3,rad=(.64f-b.timer)*2;
                dynamic.ring(a+rad*cosf(u),.6f+rad*sinf(u),d+.6f,.08,0,.24,b.message==3?0x97ffff:0xffd271,4);
            }
        }
        batch(true);
        glEnable(GL_BLEND);glBlendFunc(GL_ONE,GL_ONE_MINUS_SRC_ALPHA);
        glUniform1i(textureMode,1);glBindTexture(GL_TEXTURE_2D,textures[0]);
        if(!mapped.v.empty()){
            glBindTexture(GL_TEXTURE_2D,surfaceMap);
            dynamic.v.swap(mapped.v);batch(true);dynamic.v.swap(mapped.v);
            glBindTexture(GL_TEXTURE_2D,textures[0]);
        }
        dynamic.actor(px,pz,angle,.03,stage?2+int(time*9)%4:int(time*2)%2,2,w.data.clips[0]);
        if(!stage&&b.allyHP)dynamic.actor(x(b.ally),z(b.ally),angle,.03,int(time*2)%2,14,w.data.clips[3]);
        if(!stage&&b.squad){
            auto recruit=[&](int cell,int row,float r,float g,float blue){
                auto start=dynamic.v.size();
                dynamic.actor(x(cell),z(cell),angle,.03,int(time*2)%2,row,w.data.clips[3]);
                for(size_t i=start;i<dynamic.v.size();i++){dynamic.v[i].r=r;dynamic.v[i].g=g;dynamic.v[i].b=blue;}
            };
            if(b.healHP)recruit(b.healer,10,.76f,1,.87f);
            if(b.bowHP)recruit(b.archer,2,.69f,.83f,1);
        }
        if(stage)dynamic.actor(w.showNpc.x,w.showNpc.z,angle,.03,2+int(time*9)%4,14,w.data.clips[3]);
        batch(true);
        glDisable(GL_DEPTH_TEST);glUniform4f(camera,0,0,2/ui,-2.f/540);
        if(!stage){
            std::array<int,21> values={int(ui+.5f),b.phase,b.choice,b.hp,b.foe,b.energy,b.heroAT,b.foeAT,b.message,b.guard,Battle::distance(b.p,b.e),b.squad?2:int(b.duo),b.allyHP,b.otherHP,b.allyAT,b.otherAT,b.healHP,b.bowHP,b.healAT,b.bowAT,b.slow};
            glBindTexture(GL_TEXTURE_2D,textures[1]);
            if(values!=prior){
                if(lastWidth!=values[0])env->CallIntMethod(activity,uploadUI,values[0],0,0,0,0);
                env->CallVoidMethod(activity,trialUI,values[0],values[1],values[2],values[3],values[4],values[5],values[6],values[7],values[8],values[9],values[10],values[11],values[12],values[13],values[14],values[15],values[16],values[17],values[18],values[19],values[20]);
                if(env->ExceptionCheck()){env->ExceptionDescribe();env->ExceptionClear();return false;}
                prior=values;
                lastWidth=values[0];lastStatus=-1;
            }
            dynamic.textured({0,0,0},{ui,0,0},{ui,540,0},{0,540,0},-1,0);
            batch(true);
        }
        curtain(ui,w.fade);
        return eglSwapBuffers(display,surface);
    }
    void curtain(float ui,float opacity){
        if(opacity<=0)return;
        glUniform1i(textureMode,0);glBlendFunc(GL_SRC_ALPHA,GL_ONE_MINUS_SRC_ALPHA);
        dynamic.alpha=opacity;
        dynamic.quad({0,0,0},{ui,0,0},{ui,540,0},{0,540,0},0x10192a);
        batch(true);dynamic.alpha=1;
    }
    bool render(World&w,float time,pad::State input){
        int width,height;
        if(!eglQuerySurface(display,surface,EGL_WIDTH,&width)||!eglQuerySurface(display,surface,EGL_HEIGHT,&height)||!height)return false;
        if(!w.layout().terrain&&loadedRoom!=w.inside())geometry(w);
        float ratio=float(width)/height, ui=540*ratio;
        glViewport(0,0,width,height);
        glEnable(GL_DEPTH_TEST);glDisable(GL_BLEND);
        if(w.interior())glClearColor(.045,.055,.08,1);else glClearColor(.25,.61,.66,1);
        glClear(GL_COLOR_BUFFER_BIT|GL_DEPTH_BUFFER_BIT);
        bool fight=w.battle.phase!=0;
        if(fight!=wasBattle||oldVolume!=w.soundLevel||oldFx!=w.battle.serial){
            sound(w.soundLevel,fight,(fight&&!wasBattle)?4:(fight&&oldFx!=w.battle.serial)?w.battle.fx:0);
            wasBattle=fight;oldFx=w.battle.serial;oldVolume=w.soundLevel;
        }
        if(w.trial||fight)return arena(w,time,width,height);
        if(surfaceMap){glDeleteTextures(1,&surfaceMap);surfaceMap=0;}
        float c=cosf(w.cameraYaw()),s=sinf(w.cameraYaw()),scale=w.zoom/(w.interior()?4.95f:5.65f);
        glUniform2f(rotation,c,s);
        glUniform4f(camera,w.x*.79f-.98f*s,w.z*.84f-.98f*c,scale/ratio,scale);
        glUniform2f(player,w.x,w.z);
        glUniform1i(textureMode,0);
        const auto& land=w.layout().terrain;
        if(land){
            if(w.layout().episode>=0){
                float lead=(w.interior()?1.85f:.85f)+1.10448f*w.elevation;
                glUniform4f(camera,w.x-lead*s,w.z-lead*c,scale/ratio,scale);
            }else glUniform4f(camera,w.x*.69f-(.72f+1.10f*w.groundAt(w.x,w.z))*s,w.z*.78f-(.72f+1.10f*w.groundAt(w.x,w.z))*c,scale/ratio,scale);
            if(!terrain.bind(*land,env,activity))return false;
            // The escalator spans open space. Cutting away the rails exposes the sky below.
            if(w.layout().episode>=0&&!(w.mapId==2&&w.x<9&&w.z>53&&w.z<65))glUniform2f(cutaway,1,w.elevation);
            terrain.draw(textureMode,cutoff,stepOffset,w.elevation<-.5f,*land,time);
            glUniform2f(cutaway,0,0);
        }else{
            if(terrain.source){terrain.release();LOGI("terrain released");}
            batch(false);
        }
        dynamic.alpha=1;
        if(!land&&!w.inside()){
            if(auto chest=w.layout().find(Open))dynamic.chest(w.opened(),chest->p);
            for(int i=0;i<35;i++)dynamic.flat(w.layout().river-2.2f+fmodf(i*1.931f,4.4f),-.31f,
                fmodf(time*1.2f+i*3.77f,28.f)-14,.38,.047,0xc4fff8);
        }
        auto n=w.npcPos;
        float npcY=w.groundAt(n.x,n.z);
        float ground=land?w.groundAt(w.x,w.z)+.05f:!w.inside()&&fabsf(w.x-w.layout().river)<3?.08f:.026f;
        if(!land||fabsf(w.x)>2.4f)dynamic.disc(w.x,w.z,.41,land?0x936544:w.inside()?0x933537:ground>.05?0x925332:(fabsf(w.z)<1.32?0xb49261:0x488854),ground);
        const bool city=w.layout().episode>=0;
        if(city){
            if(w.residentsVisible())for(auto& t:w.layout().triggers)if(t.kind==Talk){
                dynamic.disc(t.p.x,t.p.z,.36,0x56483c,t.y+.035f);
            }
        }else{
        dynamic.disc(n.x,n.z,.41,w.inside()?0x933537:0xb49261,npcY+.035f);
        if(!w.line&&!w.menu){
            float y=npcY+2.12f+.07f*sinf(time*3);
            dynamic.ring(n.x,y,n.z,0,.13,.17,0xffc338,4);
            dynamic.ring(n.x,y+.17,n.z,.13,0,.17,0xfff8ad,4);
        }
        }
        batch(true);
        glEnable(GL_BLEND);glBlendFunc(GL_ONE,GL_ONE_MINUS_SRC_ALPHA);
        glBindTexture(GL_TEXTURE_2D,textures[0]);
        glUniform1i(textureMode,1);
        if(land){
            glBindTexture(GL_TEXTURE_2D,textures[2]);
            if(w.residentsVisible())for(auto& t:w.layout().triggers)if(t.kind==Talk)
                dynamic.sprite(t.p.x,t.p.z,w.cameraYaw(),t.y+.04f,t.sprite);
            auto hero=w.pose();
            // V2 anchors already locate the feet within each raster.
            if(city)hero.ox=hero.oy=0;
            // Doorways have no interior geometry. Keep the facade and draw the hero over its threshold.
            bool threshold=city&&w.action()==Leave;
            if(threshold){batch(true);glDisable(GL_DEPTH_TEST);}
            dynamic.sprite(w.x,w.z,w.cameraYaw(),ground,hero);
            if(threshold){batch(true);glEnable(GL_DEPTH_TEST);}
            batch(true);glBindTexture(GL_TEXTURE_2D,textures[0]);
        }else dynamic.actor(w.x,w.z,w.yaw,ground,w.frame(time),w.direction(),w.motion());
        if(!city)dynamic.actor(n.x,n.z,w.yaw,npcY+.04f,w.data.clips[3].frame(time),w.inside()?8:9,w.data.clips[3]);
        batch(true);
        glDisable(GL_DEPTH_TEST);
        glUniform4f(camera,0,0,2/ui,-2.f/540);
        if(!w.line&&!w.menu){
            glUniform1i(textureMode,0);
            glBlendFunc(GL_SRC_ALPHA,GL_ONE_MINUS_SRC_ALPHA);
            dynamic.hud(ui,input);batch(true);
        }
        int status=w.uiStatus();
        int chars=w.line?std::min(100,int(w.reveal)):0;
        int logicalWidth=int(ui+.5f), action=w.action();
        glBindTexture(GL_TEXTURE_2D,textures[1]);
        if(lastWidth!=logicalWidth||status!=lastStatus||w.line!=lastLine||chars!=lastChars||action!=lastAction){
            w.lineLength=env->CallIntMethod(activity,uploadUI,logicalWidth,status,action,w.line,chars);
            if(env->ExceptionCheck()){env->ExceptionDescribe();env->ExceptionClear();return false;}
            lastWidth=logicalWidth;lastStatus=status;lastLine=w.line;lastChars=chars;lastAction=action;
        }
        glUniform1i(textureMode,1);
        glBlendFunc(GL_ONE,GL_ONE_MINUS_SRC_ALPHA);
        dynamic.textured({0,0,0},{ui,0,0},{ui,540,0},{0,540,0},-1,0);
        batch(true);
        curtain(ui,w.fade);
        return eglSwapBuffers(display,surface);
    }
};





