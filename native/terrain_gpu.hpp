#pragma once
// GPU objects are owned by one EGL context. CPU data remains available after surface loss.
struct TerrainGpu{
    const Terrain* source=nullptr;
    GLuint buffer=0;
    std::vector<GLuint> textures;
    void release(){
        if(buffer)glDeleteBuffers(1,&buffer);
        if(!textures.empty())glDeleteTextures(GLsizei(textures.size()),textures.data());
        *this=TerrainGpu{};
    }
    bool bind(const Terrain& t,JNIEnv* env,jobject activity){
        if(source==&t)return true;
        release();
        glGenBuffers(1,&buffer);
        glBindBuffer(GL_ARRAY_BUFFER,buffer);
        glBufferData(GL_ARRAY_BUFFER,t.vertices.size()*sizeof(SurfaceVertex),t.vertices.data(),GL_STATIC_DRAW);
        textures.resize(t.images.size());glGenTextures(GLsizei(textures.size()),textures.data());
        auto cls=env->GetObjectClass(activity);
        auto upload=env->GetMethodID(cls,"glbTexture","([B)Z");
        env->DeleteLocalRef(cls);
        if(!upload)return false;
        size_t pixels=0;
        for(size_t i=0;i<t.images.size();i++){
            const auto& bytesIn=t.images[i];
            if(bytesIn.size()<24)return false;
            auto u32=[&](int n){size_t a=0;for(int j=0;j<4;j++)a=(a<<8)|uint8_t(bytesIn[n+j]);return a;};
            size_t width=u32(16),height=u32(20);
            if(width>4096||height>4096||(pixels+=width*height)>9437184)return false;
            glBindTexture(GL_TEXTURE_2D,textures[i]);
            glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,GL_LINEAR_MIPMAP_LINEAR);
            glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAG_FILTER,GL_LINEAR);
            const auto& png=t.images[i];
            auto bytes=env->NewByteArray(jsize(png.size()));
            if(!bytes)return false;
            env->SetByteArrayRegion(bytes,0,jsize(png.size()),reinterpret_cast<const jbyte*>(png.data()));
            auto ok=env->CallBooleanMethod(activity,upload,bytes);
            env->DeleteLocalRef(bytes);
            if(env->ExceptionCheck()){env->ExceptionDescribe();env->ExceptionClear();return false;}
            if(!ok)return false;
            glGenerateMipmap(GL_TEXTURE_2D);
        }
        if(glGetError()!=GL_NO_ERROR)return false;
        source=&t;
        LOGI("terrain ready textures=%d",int(textures.size()));
        return true;
    }
    void draw(GLint mode,GLint cutoff,GLint stepOffset,bool under,Terrain& scene,float time){
        glBindBuffer(GL_ARRAY_BUFFER,buffer);
        for(auto& rig:scene.rigs){
            rig.update(time,scene.vertices);
            glBufferSubData(GL_ARRAY_BUFFER,rig.first*sizeof(SurfaceVertex),rig.influences.size()*sizeof(SurfaceVertex),scene.vertices.data()+rig.first);
        }
        glVertexAttribPointer(0,3,GL_FLOAT,GL_FALSE,sizeof(SurfaceVertex),nullptr);
        glVertexAttribPointer(1,4,GL_FLOAT,GL_FALSE,sizeof(SurfaceVertex),(void*)offsetof(SurfaceVertex,r));
        glVertexAttribPointer(2,2,GL_FLOAT,GL_FALSE,sizeof(SurfaceVertex),(void*)offsetof(SurfaceVertex,u));
        for(const auto& r:source->draws){
            if(under&&r.cover)continue;
            if(r.blend){glDepthMask(GL_FALSE);glEnable(GL_BLEND);glBlendFunc(GL_ONE,GL_ONE_MINUS_SRC_ALPHA);}
            if(r.cycle!=0){
                float t=fmodf(time,fabsf(r.cycle))/fabsf(r.cycle);
                if(r.cycle<0)t=1-t;
                glUniform3f(stepOffset,r.delta.x*t,r.delta.y*t,r.delta.z*t);
            }
            glUniform1f(cutoff,r.cutoff);
            glUniform1i(mode,r.image<0?2:3);
            if(r.image>=0)glBindTexture(GL_TEXTURE_2D,textures[r.image]);
            glDrawArrays(GL_TRIANGLES,r.first,r.count);
            if(r.cycle!=0)glUniform3f(stepOffset,0,0,0);
        }
        if(under){
            glDepthMask(GL_FALSE);glEnable(GL_BLEND);glBlendFunc(GL_ONE,GL_ONE_MINUS_SRC_ALPHA);
            for(const auto& r:source->draws)if(r.cover){
                glUniform1i(mode,r.image<0?4:5);
                if(r.image>=0)glBindTexture(GL_TEXTURE_2D,textures[r.image]);
                glDrawArrays(GL_TRIANGLES,r.first,r.count);
            }
        }
        glDepthMask(GL_TRUE);glDisable(GL_BLEND);
        glUniform1i(mode,0);glUniform1f(cutoff,0);
    }
};
