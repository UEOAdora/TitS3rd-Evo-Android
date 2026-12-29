package org.local.brook.zero;
import android.app.Activity;
import android.os.Bundle;
import android.graphics.*;
import android.view.*;
import android.content.SharedPreferences;
import android.util.LruCache;
import java.io.*;

public final class ChapterActivity extends Activity {
    ChapterState state;
    SharedPreferences saves;
    Stage view;
    @Override public void onCreate(Bundle b){
        super.onCreate(b);
        try(InputStream in=getAssets().open("story.tsv")){
            state=new ChapterState(new InputStreamReader(in,"UTF-8"));
        }catch(IOException ex){throw new IllegalStateException(ex);}
        saves=getSharedPreferences("chapter",MODE_PRIVATE);
        state.load(saves.getString("auto",""));
        view=new Stage();
        setContentView(view);
        view.record();
    }
    @Override public void onWindowFocusChanged(boolean has){
        super.onWindowFocusChanged(has);
        if(has)getWindow().getDecorView().setSystemUiVisibility(5894);
    }
    @Override public void onBackPressed(){
        if(view.menu==1){finish();return;}
        view.menu=view.menu==0?1:0;view.invalidate();
    }
    final class Stage extends View {
        final Paint p=new Paint(Paint.ANTI_ALIAS_FLAG|Paint.FILTER_BITMAP_FLAG);
        final LruCache<String,Bitmap> images=new LruCache<>(8);
        final int white=0xfff4f5f1,gold=0xffffd68c,teal=0xff6be0cd,ink=0xf2112032,dim=0xffb2c6d5;
        int menu=0,history;
        Walk walk;
        long nextStep;
        boolean exploring(){return state.is("search")||state.is("go")&&state.get(0).equals("3");}
        Walk place(){
            boolean room=state.is("search");
            if(walk==null||walk.room!=room){
                try(InputStream in=getAssets().open(room?"room.tsv":"ball.tsv")){
                    walk=new Walk(room,new InputStreamReader(in,"UTF-8"));
                }catch(IOException ex){throw new IllegalStateException(ex);}
            }
            return walk;
        }
        void actor(String name,float x,float y){
            Bitmap b=image(name);
            float w=95f*b.getWidth()/b.getHeight();
            p.setColor(0x77000000);c.drawOval(x-20,y-8,x+20,y+7,p);
            p.setColor(white);c.drawBitmap(b,null,new RectF(x-w/2,y-82,x+w/2,y+13),p);
        }
        void explore(){
            Walk a=place();
            long now=android.os.SystemClock.uptimeMillis();
            if(menu==0&&!a.path.isEmpty()){
                if(now>=nextStep){a.tick();nextStep=now+24;}
                postInvalidateOnAnimation();
            }
            for(int i=0;i<a.points.size();i++){
                int x=a.at(i,0),y=a.at(i,1);
                if(!a.room){actor("guest"+i+"_0",x,y);y-=74;}
                boolean on=a.room&&(state.mask&(1<<i))!=0;
                panel(x-17,y-17,34,34,on?0xff167965:ink);
                label(on?"✓":a.room?"？":"…",x,y+7,20,gold,true);
            }
            actor("hero"+a.frame(),a.x,a.y);
            panel(363,18,436,52,ink);
            label(a.room?"調查標記　開關 "+Integer.bitCount(state.mask)+" / 4":"點地面移動，點賓客交談",581,51,18,gold,true);
            if(a.target>=0&&a.path.isEmpty()){
                String[] point=a.points.get(a.target);
                if(a.room){
                    panel(151,449,473,69,ink);
                    label(point[3],387,491,17,white,true);
                    btn(637,458,118,"是",true);btn(771,458,118,"否",false);
                }else{
                    panel(40,344,880,166,ink);
                    label(point[2],74,376,19,gold,false);
                    speech(point[3]);label("輕觸返回",845,495,14,teal,true);
                }
            }else if(!a.room)btn(748,463,178,state.get(6),true);
            else if(!state.note.isEmpty()){
                panel(192,463,576,52,ink);label(state.note,480,496,17,white,true);
            }
        }
        void walkTap(float x,float y){
            Walk a=place();
            if(a.target>=0&&a.path.isEmpty()){
                if(!a.room){a.target=-1;return;}
                if(y>=458&&y<=510&&x>=637&&x<=755){
                    state.choose(a.target);a.target=-1;record();return;
                }
                if(y>=458&&y<=510&&x>=771&&x<=889){a.target=-1;return;}
            }
            if(!a.room&&x>=748&&x<=926&&y>=463&&y<=515){
                state.choose(0);walk=null;record();return;
            }
            state.note="";a.start((int)x,(int)y);
        }
        float scale,left,top;
        Canvas c;
        Stage(){super(ChapterActivity.this);}
        void record(){
            saves.edit().putString("auto",state.save()).apply();
            android.util.Log.i("Zero","part="+state.get(0)+" event="+state.pos+" "+state.get(3)+" "+state.get(7));
            invalidate();
        }
        Bitmap image(String name){
            Bitmap b=images.get(name);
            if(b==null)try(InputStream in=getAssets().open(name+".png")){
                b=BitmapFactory.decodeStream(in);
                images.put(name,b);
            }catch(IOException ex){throw new IllegalStateException(name,ex);}
            return b;
        }
        void panel(float x,float y,float w,float h,int color){
            p.setColor(color);c.drawRoundRect(x,y,x+w,y+h,10,10,p);
        }
        void label(String text,float x,float y,float size,int color,boolean center){
            p.setColor(color);p.setTextSize(size);p.setTextAlign(center?Paint.Align.CENTER:Paint.Align.LEFT);
            c.drawText(text,x,y,p);
        }
        void btn(float x,float y,float w,String text,boolean on){
            panel(x,y,w,52,on?0xff146e69:0xf41b3147);
            label(text,x+w/2,y+33,18,on?white:gold,true);
        }
        void speech(String text){
            float size=22;
            while(size>15&&Math.ceil(text.length()/Math.floor(814/size))*(size+6)>114)size--;
            p.setTextSize(size);
            float y=406;
            for(int i=0;i<text.length();){
                int count=p.breakText(text,i,text.length(),true,814,null);
                while(count>1&&i+count<text.length()&&"，。！？、》」）……".indexOf(text.charAt(i+count))>=0)count--;
                if(count<=0)break;
                label(text.substring(i,i+count),74,y,size,white,false);
                i+=count;y+=size+6;
            }
        }
        void portrait(int id,boolean right){
            Bitmap b=image(String.valueOf(id));
            float h=b.getWidth()>256?372:294,x=right?710-h/2:245-h/2;
            p.setColor(white);
            c.drawBitmap(b,null,new RectF(x,381-h,x+h,381),p);
        }
        void gauge(String name,int a,int max,int y,int color){
            label(name,285,y,19,white,false);
            label(a+" / "+max,606,y,16,dim,false);
            panel(285,y+11,390,10,0xff34465a);
            panel(285,y+11,390f*a/max,10,color);
        }
        void figure(String file,float x,float y,float span){
            Bitmap b=image(file);
            float ratio=span/Math.max(b.getWidth(),b.getHeight()),h=ratio*b.getHeight(),w=ratio*b.getWidth();
            p.setColor(0x77000000);c.drawOval(x-w*.37f,y-h*.21f,x+w*.37f,y-h*.07f,p);
            p.setColor(white);c.drawBitmap(b,null,new RectF(x-w/2,y-h,x+w/2,y),p);
        }
        void battle(){
            figure("hero4",state.boss()?98:130,347,190);
            if(state.boss())figure("ries0",177,388,148);
            figure("foe"+state.value()+"_0",839,346,state.boss()?225:190);
            panel(236,95,488,303,ink);
            label("回合 "+state.turn+"     /     "+(state.heavy()?"敵人準備重擊":"敵人準備攻擊"),480,133,18,state.heavy()?0xffff9870:gold,true);
            gauge(state.get(4),state.enemy,state.max(),179,0xffdc795c);
            gauge(state.boss()?"凱文 ＋ 莉絲":"凱文",state.hp,5200,239,teal);
            label("CP  "+state.cp+" / 100",285,297,17,gold,false);
            label("預計受傷  "+state.incoming(),530,297,16,dim,false);
            label(state.note,480,344,16,white,true);
            label("防禦可減傷並累積 40 CP",480,377,14,dim,true);
            if(state.hp==0){btn(350,435,260,"戰敗　重新挑戰",true);return;}
            String[] tags={"攻擊  +24","戰技  −60","防禦  +40","回復藥 × "+state.herbs};
            for(int i=0;i<4;i++)btn(100+i*194,435,179,tags[i],i==(state.heavy()?2:state.cp>=60?1:0));
        }
        @Override protected void onDraw(Canvas canvas){
            c=canvas;c.drawColor(0xff050d16);
            scale=Math.min(getWidth()/960f,getHeight()/540f);
            left=(getWidth()-960*scale)/2;top=(getHeight()-540*scale)/2;
            c.save();c.translate(left,top);c.scale(scale,scale);c.clipRect(0,0,960,540);
            p.setColor(white);c.drawBitmap(image(exploring()?(state.is("search")?"room":"ball"):state.get(2)),null,new Rect(0,0,960,540),p);
            c.drawColor(0x32071421);
            if(exploring())explore();
            else if(state.is("line")){
                if(state.value()>0)portrait(state.value(),state.get(4).startsWith("凱文")||state.get(4).equals("面具紳士"));
                panel(40,344,880,166,ink);panel(66,325,211,40,0xff135553);
                label(state.get(4),171,352,19,gold,true);
                speech(state.get(6));
                label("輕觸繼續  ▸",846,495,14,gold,true);
                if(state.note.length()>0){panel(315,89,330,38,ink);label(state.note,480,114,16,teal,true);}
            }else if(state.is("fight"))battle();
            else if(state.is("password")){
                panel(68,176,824,208,ink);
                label(state.get(4),480,219,25,gold,true);
                String[] opts=state.get(6).split("\\|");
                label("選擇密碼",480,255,17,white,true);
                float w=770f/opts.length;
                for(int i=0;i<opts.length;i++)btn(100+i*w,274,w-10,opts[i],false);
                label(state.note,480,361,16,teal,true);
            }else{
                panel(207,154,546,227,ink);
                label(state.is("end")?"第零話　完":"第 零 話",480,210,21,gold,true);
                label(state.is("end")?"下一話尚未開放":state.get(1),480,265,29,white,true);
                btn(323,302,314,state.is("end")?"返回章節選單":state.get(6),true);
            }
            panel(22,18,312,55,ink);
            label("第零話　"+state.get(0)+" / 27",42,40,14,gold,false);
            label(state.get(1),42,62,17,white,false);
            panel(24,71,308f*(state.pos+1)/state.story.size(),3,teal);
            btn(836,18,102,"選單",false);
            if(menu!=0){
                c.drawColor(0xb607101d);
                if(menu==2){
                    panel(74,113,812,313,ink);
                    String[] a=state.story.get(history);
                    label("回顧　"+a[1]+"    /    "+a[4],480,171,21,gold,true);
                    c.save();c.translate(32,-180);c.scale(.93f,1);speech(a[6]);c.restore();
                    btn(120,348,202,"上一句",false);btn(379,348,202,"返回遊戲",true);btn(638,348,202,"下一句",false);
                }else{
                    panel(265,54,430,434,ink);
                    label(menu==3?"重新開始？":"第零話　"+state.get(1),480,100,22,gold,true);
                    String[] items=menu==3?new String[]{"取消","確認從頭開始"}:
                        new String[]{"繼續遊戲","回顧對話","手動存檔",saves.contains("slot")?"讀取存檔　"+saves.getString("title",""):"尚無手動存檔","重新開始"};
                    for(int i=0;i<items.length;i++)btn(318,128+i*62,324,items[i],i==0);
                    label(menu==3?"僅覆蓋自動進度，保留手動存檔":"進度已自動保存",480,462,15,dim,true);
                }
            }
            c.restore();
        }
        void review(int index,int step){
            for(int i=index;i>=0&&i<=state.pos;i+=step)if(state.story.get(i)[3].equals("line")){
                history=i;menu=2;return;
            }
        }
        @Override public boolean onTouchEvent(MotionEvent e){
            if(e.getAction()!=MotionEvent.ACTION_UP||scale==0)return true;
            float x=(e.getX()-left)/scale,y=(e.getY()-top)/scale;
            if(x<0||x>=960||y<0||y>=540)return true;
            if(menu==2){
                if(y>=348&&y<=400){
                    if(x>=120&&x<=322)review(history-1,-1);
                    if(x>=379&&x<=581)menu=0;
                    if(x>=638&&x<=840)review(history+1,1);
                }
            }else if(menu!=0){
                if(x<318||x>642||y<128||(y-128)%62>52)return true;
                int i=(int)((y-128)/62);
                if(menu==3){
                    if(i==1){state.reset(0);walk=null;record();}
                    if(i<=1)menu=0;
                }else if(i==0)menu=0;
                else if(i==1){review(state.pos,-1);if(menu==1){menu=0;state.note="尚無對話";}}
                else if(i==2){
                    saves.edit().putString("slot",state.save()).putString("title",state.get(1)).apply();
                    state.note="已存檔";menu=0;
                }else if(i==3&&state.load(saves.getString("slot",""))){menu=0;walk=null;record();}
                else if(i==4)menu=3;
            }else if(x>=836&&x<=938&&y>=18&&y<=70)menu=1;
            else if(exploring())walkTap(x,y);
            else if(state.is("end"))menu=1;
            else{
                int key=0;
                if(state.is("go")&&(x<323||x>637||y<302||y>354))return true;
                if(state.is("fight")){
                    if(y<435||y>487)return true;
                    if(state.hp==0){if(x<350||x>610)return true;}
                    else{
                        if(x<100||x>=876||(x-100)%194>179)return true;
                        key=(int)((x-100)/194);
                    }
                }
                if(state.is("password")){
                    float w=770f/3;
                    if(y<274||y>326||x<100||x>=870||(x-100)%w>w-10)return true;
                    key=(int)((x-100)/w);
                }
                state.choose(key);record();
            }
            invalidate();return true;
        }
    }
}
