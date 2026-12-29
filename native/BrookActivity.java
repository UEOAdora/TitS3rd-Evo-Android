package org.local.brook;
import android.app.NativeActivity;
import android.graphics.*;
import android.opengl.GLUtils;
import android.opengl.GLES20;
import java.io.*;
import java.util.*;

public final class BrookActivity extends NativeActivity {
    // Atlas and UTF-8 messages are a pair. Only switch roots when both are valid.
    private Bitmap atlas,overlay;
    private final ArrayList<String> lines=new ArrayList<>();
    private final ArrayList<String> speakers=new ArrayList<>();
    private final Paint pen=new Paint(Paint.ANTI_ALIAS_FLAG);
    private Canvas canvas;
    private boolean load(String root) {
        try(InputStream png=getAssets().open(root+"/actors.png");
            BufferedReader txt=new BufferedReader(new InputStreamReader(getAssets().open(root+"/lines.txt"),"UTF-8"))){
            ArrayList<String> messages=new ArrayList<>();
            messages.add("");
            for(String s;(s=txt.readLine())!=null;)messages.add(s);
            if(messages.size()<8)return false;
            speakers.clear();
            while(messages.size()>8)messages.remove(messages.size()-1);
            try(BufferedReader script=new BufferedReader(new InputStreamReader(getAssets().open("game/ridge.txt"),"UTF-8"))){
                for(String row;(row=script.readLine())!=null;){
                    int split=row.indexOf('\t');
                    if(split<0)return false;
                    speakers.add(row.substring(0,split));messages.add(row.substring(split+1));
                }
            }
            Bitmap b=BitmapFactory.decodeStream(png);
            if(b==null||b.getWidth()!=960||b.getHeight()!=1536)return false;
            atlas=b;lines.clear();lines.addAll(messages);
            android.util.Log.i("Brook","assets="+root);
            return true;
        }catch(IOException e){return false;}
    }
    public boolean actorTexture(){
        Bitmap page=Bitmap.createBitmap(1024,2048,Bitmap.Config.ARGB_8888);
        Canvas target=new Canvas(page);
        Bitmap src=null;String previous="";
        try(BufferedReader rows=new BufferedReader(new InputStreamReader(getAssets().open("game/atlas.plan"),"UTF-8"))){
            int count=0;
            for(String row;(row=rows.readLine())!=null;){
                String[] cols=row.split(" ");
                if(cols.length!=7)return false;
                if(!previous.equals(cols[0])){
                    if(src!=null)src.recycle();
                    try(InputStream image=getAssets().open("frames/"+cols[0])){
                        src=BitmapFactory.decodeStream(image);
                    }
                    if(src==null)return false;
                    previous=cols[0];
                }
                int u=Integer.parseInt(cols[1]),v=Integer.parseInt(cols[2]),x=Integer.parseInt(cols[3]),y=Integer.parseInt(cols[4]);
                int w=Integer.parseInt(cols[5]),h=Integer.parseInt(cols[6]);
                if(u+w>src.getWidth()||v+h>src.getHeight())return false;
                target.drawBitmap(src,new Rect(u,v,u+w,v+h),new Rect(x,y,x+w,y+h),null);count++;
            }
            GLUtils.texImage2D(GLES20.GL_TEXTURE_2D,0,page,0);
            android.util.Log.i("Brook","atlas frames="+count);
            return count>0;
        }catch(IOException|NumberFormatException e){return false;}
        finally{if(src!=null)src.recycle();page.recycle();}
    }
    public boolean glbTexture(byte[] data){
        BitmapFactory.Options options=new BitmapFactory.Options();
        options.inJustDecodeBounds=true;
        BitmapFactory.decodeByteArray(data,0,data.length,options);
        if(options.outWidth<=0||options.outHeight<=0||options.outWidth>4096||options.outHeight>4096)return false;
        options.inJustDecodeBounds=false;
        Bitmap bmp=BitmapFactory.decodeByteArray(data,0,data.length,options);
        if(bmp==null)return false;
        GLUtils.texImage2D(GLES20.GL_TEXTURE_2D,0,bmp,0);
        bmp.recycle();return true;
    }
    public boolean modelTexture(String file){
        try(InputStream stream=getAssets().open("game/"+file)){
            Bitmap bmp=BitmapFactory.decodeStream(stream);
            if(bmp==null)return false;
            GLUtils.texImage2D(GLES20.GL_TEXTURE_2D,0,bmp,0);
            bmp.recycle();return true;
        }catch(IOException ex){return false;}
    }
    public boolean texture(){
        if(atlas==null&&!load("psv")&&!load("pc")&&!load("demo"))return false;
        GLUtils.texImage2D(GLES20.GL_TEXTURE_2D,0,atlas,0);
        return true;
    }
    private void panel(float x,float y,float w,float h,int color,float r){
        pen.setColor(color);canvas.drawRoundRect(x,y,x+w,y+h,r,r,pen);
    }
    private void label(String text,float x,float y,int size,int color,boolean center){
        pen.setTextSize(size);pen.setColor(color);
        pen.setTextAlign(center?Paint.Align.CENTER:Paint.Align.LEFT);
        pen.setFakeBoldText(size>=17);
        canvas.drawText(text,x,y,pen);
    }
    private static final int GOLD=0xffffd584, WHITE=0xfffff7e3, INK=0xd3112433;
    private void key(float x,float y,String text){
        panel(x-22,y-20,44,40,INK,15);
        label(text,x,y+7,20,WHITE,true);
    }
    private static final String[] AREAS={"清溪谷","听风小屋","蔡斯市 · 市街区","蔡斯市 · 工房区","蔡斯市 · 民居","蔡斯市 · 商业区","蔡斯礼拜堂","福格尔酒馆","蔡恩拉德饭店","蔡斯市 · 宅邸"};
    private static String location(int status){
        int id=(status>>>17)&127;
        return id>=2&&id<AREAS.length?AREAS[id]:AREAS[2];
    }
    private void drawMenu(int width,int status){
        float l=width/2f-300;
        int tab=(status>>6)&7, notice=(status>>9)&7;
        boolean chest=(status&2)!=0,done=(status&4)!=0,boots=(status&16)!=0,fast=(status&32)!=0;
        String[] tabs={"物品","装备","队伍","设置","存档","读档"};
        String[] titles={done?"铜铃已交还":chest?"铜铃    × 1":"行囊空空","轻行靴","旅人   /   领队","对话速度","保存旅程","继续旅程"};
        String[] detail={done?"小满把铜铃挂在了门前。":chest?"带回听风小屋，交给小满。":"去木桥东岸寻找铜铃。",
            boots?"已穿戴，冲刺速度提升 15%。":"穿戴后冲刺速度提升 15%。",
            "队伍中有 1 名成员。",fast?"快速    每秒 42 字":"标准    每秒 15 字",
            "保存当前位置和任务，覆盖旧存档。","用已保存的进度替换当前进度。"};
        String[] actions={"",""+(boots?"卸下":"穿戴"),"",fast?"切换为标准":"切换为快速","保存到 01","读取 01"};
        boolean city=(status&32768)!=0&&getPackageName().equals("org.local.brook.zeiss");
        if(city){titles[0]="市街区探索";detail[0]="使用下一处切换居民和时钟调查点。";}
        String[] notes={"","保存成功","保存失败","读取成功","无存档或文件损坏"};
        canvas.drawColor(0x770c1724);
        panel(l,60,600,385,0xf3142937,22);
        label("旅途手记",l+30,104,23,GOLD,false);
        label(city?location(status):(status&1)!=0?"听风小屋":"清溪谷",l+208,103,16,WHITE,false);
        key(l+557,93,"×");
        panel(l+201,128,376,285,0xff203d4c,15);
        for(int i=0;i<tabs.length;i++){
            if(i==tab)panel(l+20,128+i*48,158,42,0xff266e65,11);
            label(tabs[i],l+46,156+i*48,17,i==tab?GOLD:WHITE,false);
            if(i==tab)label("›",l+151,156+i*48,20,GOLD,true);
        }
        panel(l+226,158,76,76,0xffedbc7d,12);
        canvas.drawBitmap(atlas,new Rect(13,0,83,70),new RectF(l+226,158,l+302,234),pen);
        label(titles[tab],l+322,203,20,GOLD,false);
        label(detail[tab],l+226,279,16,WHITE,false);
        if(notice!=0)label(notes[notice],l+226,331,16,GOLD,false);
        if(!actions[tab].isEmpty()){
            panel(l+216,357,346,46,0xfff1ca80,12);
            label(actions[tab],l+389,387,17,0xff162936,true);
        }
    }
    private final android.media.MediaPlayer[] channels=new android.media.MediaPlayer[3];
    private int level=2;
    private boolean playing=false,paused=false;
    private void volumes(){
        float[] mix={.25f,.63f,.88f};
        for(int i=0;i<3;i++)if(channels[i]!=null){
            float gain=mix[i]*level/3f;
            channels[i].setVolume(gain,gain);
        }
    }
    private void play(int i){
        String name=new String[]{"battle","strike","voice"}[i];
        try{
            if(channels[i]==null){
                try(android.content.res.AssetFileDescriptor fd=getAssets().openFd("audio/"+name+".wav")){
                    android.media.MediaPlayer m=new android.media.MediaPlayer();
                    channels[i]=m;
                    m.setDataSource(fd.getFileDescriptor(),fd.getStartOffset(),fd.getLength());
                    m.setLooping(i==0);
                    m.prepare();
                }
            }
            volumes();
            channels[i].seekTo(0);
            channels[i].start();
            android.util.Log.i("Brook","audio "+name+" playing="+channels[i].isPlaying());
        }catch(IOException|IllegalStateException ex){
            if(channels[i]!=null)channels[i].release();
            channels[i]=null;
            android.util.Log.i("Brook","audio unavailable "+name);
        }
    }
    public synchronized void sound(int volume,int mode,int effect){
        level=volume;
        if(mode==2){
            for(android.media.MediaPlayer m:channels)if(m!=null&&m.isPlaying())m.pause();
            paused=true;return;
        }
        volumes();
        if(mode==1&&!playing)play(0);
        else if(mode==1&&paused&&channels[0]!=null)channels[0].start();
        else if(mode==0&&playing){
            for(int i=0;i<3;i++)if(channels[i]!=null){channels[i].release();channels[i]=null;}
        }
        if(effect>0)play(effect==4?2:1);
        paused=false;playing=mode==1;
    }
    public void trialUI(int width,int phase,int choice,int hp,int foe,int energy,int heroAT,int foeAT,int msg,int guard,int range,int team,int ally,int other,int allyAT,int otherAT,int healHP,int bowHP,int healAT,int bowAT,int slow){
        overlay.eraseColor(0);
        float mid=width*.5f;
        String[] names={"移动","攻击","风刃","防御","撤离"};
        String[] hints={"最远两格，不能穿过敌人","相邻攻击  ·  恢复一格能量","射程四格  ·  消耗一格能量  ·  敌方延后 5 AT","下一击减伤  ·  恢复一格能量","返回清溪谷"};
        String[] info={"","旅人移动","攻击命中   −24","风刃命中   −32   /   延后 5 AT","防御就绪","苔球靠近了","旅人受击   −18","格挡成功   −4","目标超出范围","能量不足","请选择高亮的格子","小满支援   −18","小满受击   −15","冰箭   −13    ·    减速 2 回合","回春   ·   恢复至多 12 HP","目标切换   ·   绿色为风刃范围","队友受击   −15"};
        if(team!=0)hints[2]="锁定最近敌人  ·  两格内溅射 24  ·  延后 5 AT";
        if(team==2)hints[2]="绿色范围内溅射 24   ·   肩键切换目标";
        panel(20,16,234,78,INK,16);
        panel(width-254,16,234,78,INK,16);
        label(guard==1?"旅人  ·  防御":"旅人",38,43,17,WHITE,false);
        label(hp+" / 100",192,43,15,WHITE,true);
        label(team!=0?"苔球 · 锁定":"苔球",width-235,43,17,WHITE,false);
        label(foe+" / 84",width-78,43,15,WHITE,true);
        panel(38,54,194,8,0xff405262,4);panel(38,54,194*hp/100f,8,0xff60dfbb,4);
        panel(width-235,54,194,8,0xff405262,4);panel(width-235,54,194*foe/84f,8,0xffff9777,4);
        for(int i=0;i<3;i++)panel(38+36*i,72,30,7,i<energy?GOLD:0xff405262,3);
        label("距离  "+range+" 格",width-235,83,13,WHITE,false);
        if(team==2&&width>=860){
            int[] at={heroAT,bowAT,healAT,allyAT,foeAT,otherAT};
            int[] health={hp,bowHP,healHP,ally,foe,other};
            String[] unit={"旅人","弓手","药师","小满","主敌","副敌"};
            panel(mid-165,16,330,67,INK,14);
            int col=0;
            for(int j=0;j<6;j++){
                int pick=-1;
                for(int i=0;i<6;i++)if(health[i]>0&&(pick<0||at[i]<at[pick]))pick=i;
                if(pick<0)break;
                health[pick]=0;
                float cx=mid-135+54*col;
                if(col==0)panel(cx-24,21,48,57,0xff305353,10);
                label(unit[pick],cx,43,15,pick<4?WHITE:0xffffa679,true);
                label(""+at[pick],cx,66,16,GOLD,true);col++;
            }
        }else{
            panel(mid-100,17,200,60,INK,14);
            label(phase==3?"行动中":"行动顺序",mid,39,14,GOLD,true);
            String a="旅人 "+heroAT,b="苔球 "+foeAT;
            label(heroAT<=foeAT?a+"   ›   "+b:b+"   ›   "+a,mid,64,16,WHITE,true);
        }
        if(team!=0){
            panel(20,99,183,31,INK,10);
            panel(width-203,99,183,31,INK,10);
            label(ally>0?"小满   "+ally+"/60    AT "+allyAT:"小满  ·  倒下",111,120,14,WHITE,true);
            label(other>0?"副目标   "+other+"/84    AT "+otherAT:"副目标  ·  击退",width-112,120,14,WHITE,true);
        }
        if(team==2){
            panel(20,135,179,63,INK,12);
            label("药师   "+healHP+"/55   AT "+healAT,110,159,14,WHITE,true);
            label("弓手   "+bowHP+"/55   AT "+bowAT,110,185,14,WHITE,true);
            panel(width-202,138,181,46,0xff135361,12);
            label(other>0?"切换目标   L / R":"仅剩一个目标",width-112,167,16,GOLD,true);
            if(slow>0){panel(width-176,190,128,29,INK,11);label("减速   × "+slow,width-112,210,14,GOLD,true);}
        }
        if(phase>=4){
            panel(mid-187,158,374,172,0xf4112739,20);
            label(phase==4?"试炼胜利":"试炼失败",mid,216,30,GOLD,true);
            label(phase==4?"成功击退了苔球":"调整行动顺序，再试一次吧",mid,254,17,WHITE,true);
            label("轻触返回溪谷",mid,302,15,GOLD,true);
        }else{
            if(msg!=0){
                panel(mid-143,368,286,36,INK,15);
                label(info[msg],mid,392,16,GOLD,true);
            }
            if(phase==2){
                panel(mid-240,424,480,70,INK,17);
                label("点选高亮格移动   ·   点这里取消",mid,465,18,WHITE,true);
            }else{
                for(int i=0;i<5;i++){
                    float x=mid-300+i*120;
                    boolean selected=i==choice&&phase==1;
                    panel(x+4,420,112,56,selected?GOLD:INK,14);
                    label(names[i],x+60,455,19,selected?0xff163146:WHITE,true);
                }
                panel(mid-243,485,486,37,INK,15);
                label(hints[choice],mid,510,15,WHITE,true);
            }
        }
        GLUtils.texImage2D(GLES20.GL_TEXTURE_2D,0,overlay,0);
    }
    public int interfaceTexture(int width,int status,int action,int line,int progress){
        if(line<0||line>=lines.size()){android.util.Log.e("Brook","missing dialogue "+line);line=0;}
        int px=width*2;
        if(overlay==null||overlay.getWidth()!=px){
            overlay=Bitmap.createBitmap(px,1080,Bitmap.Config.ARGB_8888);
            canvas=new Canvas(overlay);canvas.scale(2,2);
        }
        overlay.eraseColor(0);
        if((status&8)!=0){
            drawMenu(width,status);
            GLUtils.texImage2D(GLES20.GL_TEXTURE_2D,0,overlay,0);
            return 0;
        }
        boolean inside=(status&1)!=0,done=(status&4)!=0;
        panel(22,20,228,64,INK,15);
        panel(35,35,4,34,GOLD,2);
        boolean ridge=(status&32768)!=0;
        boolean preview=getPackageName().equals("org.local.brook.zeiss");
        boolean city=preview&&ridge;
        int area=(status>>>17)&127;
        boolean neighbor=city&&area>2;
        int dest=status>>>24;
        String hint=dest>2&&dest<AREAS.length?"前往 "+AREAS[dest]:"点击进入相邻区域";
        label(city?location(status):ridge?"栖风岛":inside?"听风小屋":"清溪谷",49,47,18,WHITE,false);
        label(city?(action==4?(neighbor?"从此处返回市街区":area==2?hint:"点击查看目的地"):action==3?"点击调查阅读铭牌":area==9?"探索宅邸，点出口定位":"靠近居民后点对话"):ridge?((status&65536)!=0?"去西岸渡口，或点返回":"沿斜桥向东，找小满"):done?"铜铃已归还":(status&2)!=0?"把铜铃送回西边的小屋":"过桥寻找铜铃",49,70,14,GOLD,false);
        if(line==0){
            panel(266,22,72,60,INK,15);
            label("菜单",302,58,17,WHITE,true);
            int vol=(status>>12)&3;

            panel(22,146,104,44,INK,13);
            label(neighbor?"回市街":ridge?"返回":preview?"蔡斯市":"栖风岛",74,174,17,GOLD,true);
            if(!neighbor||area!=9){
            panel(22,94,104,44,INK,13);
            label(city?"下一处":(status&16384)!=0?"再战":"试炼",74,122,17,GOLD,true);
            }
            if(!neighbor){
            panel(135,146,92,44,INK,13);
            label(city?"扶梯":"四人",181,174,17,GOLD,true);
            panel(236,94,102,44,INK,13);
            label(city?"城门":"组队",287,122,17,GOLD,true);
            }
            panel(135,94,92,44,INK,13);
            label(neighbor?"出口":city?"路口":vol==0?"静音":"音量  "+vol,181,122,city?17:14,city?GOLD:WHITE,true);
            key(width-290,50,"L");key(width-238,50,"R");
            key(width-172,50,"−");key(width-120,50,"+");
            String[] actions={"互动","对话","开箱",city?"调查":"进屋",neighbor?"出门":city?(area==2?"进入":"查看"):ridge?"乘船":"出门"};
            panel(width-124,277,76,76,action==0?INK:0xff116659,38);
            label(action==2&&(status&2)!=0?"查看":actions[action],width-86,321,17,action==0?WHITE:GOLD,true);
        }else{
            float left=Math.max(24,(width-752)/2f), w=width-2*left;
            panel(left,350,w,164,0xf5102131,21);
            int row=(line==2||line==3)?0:8;
            if(!city){
            panel(left+19,372,118,118,0xfff5c484,22);
            canvas.drawBitmap(atlas,new Rect(13,row*96,83,row*96+70),new RectF(left+19,372,left+137,490),pen);
            }
            float inset=city?32:162;
            label(line>=8?speakers.get(line-8):row==0?"旅人":"小满",left+inset,393,19,GOLD,false);
            int n=0,j=0;
            String msg=lines.get(line);
            int per=Math.max(1,(int)((w-inset-28)/20));
            while(n<Math.min(progress,msg.length())){
                int end=Math.min(n+per,Math.min(progress,msg.length()));
                label(msg.substring(n,end),left+inset,429+28*j++,19,WHITE,false);n=end;
            }
            label(progress>=msg.length()?"轻触继续  ›":"轻触显示全文",left+w-82,494,13,GOLD,true);
        }
        GLUtils.texImage2D(GLES20.GL_TEXTURE_2D,0,overlay,0);
        return lines.get(line).length();
    }
}



