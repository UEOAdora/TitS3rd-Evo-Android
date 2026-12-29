#pragma once
#include <future>
#include <chrono>
#include <map>
// All scene commits and eviction run on the main thread, GL uploads stay on the render thread.
struct SceneStream{
    static constexpr size_t limit=48u<<20;
    std::future<std::shared_ptr<Terrain>> task;
    std::map<int,int> recent;
    int clock=0;
    size_t bytes(const Terrain& t)const{
        size_t n=t.vertices.capacity()*sizeof(SurfaceVertex)+t.ground.capacity()*sizeof(Terrain::Face);
        for(auto& rig:t.rigs){
            n+=rig.influences.capacity()*sizeof(SkinRig::Influence)+rig.bones.capacity()*sizeof(SkinRig::Joint);
            for(auto& track:rig.tracks)n+=track.times.capacity()*sizeof(float)+track.samples.capacity()*sizeof(std::array<float,4>);
        }
        for(auto& png:t.images)n+=png.size();
        return n;
    }
    void trim(World& w,size_t target){
        size_t total=0;
        for(auto& m:w.data.maps)if(m.terrain)total+=bytes(*m.terrain);
        while(total>target){
            int oldest=-1;
            for(auto& m:w.data.maps)if(m.terrain&&m.id!=w.mapId&&m.id!=w.request&&
                (oldest<0||recent[m.id]<recent[oldest]))oldest=m.id;
            if(oldest<0)break;
            auto& ptr=w.data.maps[oldest].terrain;
            total-=bytes(*ptr);ptr.reset();recent.erase(oldest);LOGI("evict scene=%d",oldest);
        }
    }
    template<class Read>void tick(World& w,Read read){
        if(w.mapId>=2)recent[w.mapId]=++clock;
        if(w.request<0)return;
        auto& m=w.data.maps.at(w.request);
        try{
            if(!task.valid()){
                LOGI("stream begin scene=%d",w.request);
                task=std::async(std::launch::async,[read,name=m.model,props=m.props]{return Content::loadModel(read,name,props);});
                return;
            }
            if(task.wait_for(std::chrono::milliseconds(0))!=std::future_status::ready)return;
            m.terrain=task.get();
            auto& g=*m.terrain;
            requireData(bytes(g)<=limit,"mesh budget exceeded");
            Content::validateTerrain(m);
            recent[m.id]=++clock;
            trim(w,limit);
            if(!m.props.empty())LOGI("city props=%zu routes=%zu gates=%zu animated=%zu",m.props.size(),m.routes.size(),m.gates.size(),
                size_t(std::count_if(g.draws.begin(),g.draws.end(),[](const auto& r){return r.cycle!=0;})));
            LOGI("stream ready scene=%d bytes=%zu triangles=%zu surfaces=%zu textures=%zu draws=%zu rigs=%zu",m.id,bytes(g),g.vertices.size()/3,g.ground.size(),g.images.size(),g.draws.size(),g.rigs.size());
            w.request=-1;
            if(w.pendingLoad){w.pendingLoad=false;w.notice=w.load()?3:4;}
        }catch(const std::exception& e){
            LOGI("stream failed %s",e.what());
            m.terrain.reset();w.pendingLoad=false;w.request=-1;w.pc=-1;w.depth=0;w.fade=0;w.fault=true;
            w.tracks.clear();w.notice=4;
        }
    }
};
