package org.local.brook.zero;
import java.io.*;
import java.util.*;

final class ChapterState {
    final ArrayList<String[]> story=new ArrayList<>();
    int pos,mask,hp,enemy,turn,cp,herbs;
    String note="";
    ChapterState(Reader input) throws IOException {
        BufferedReader in=new BufferedReader(input);
        for(String s;(s=in.readLine())!=null;){
            String[] row=s.split("\t");
            if(row.length!=8)throw new IOException("bad story row");
            story.add(row);
        }
        if(!story.get(story.size()-1)[3].equals("end"))throw new IOException("incomplete chapter");
        reset(0);
    }
    String get(int i){return story.get(pos)[i];}
    boolean is(String kind){return kind.equals(get(3));}
    int value(){return Integer.parseInt(get(5));}
    int max(){return is("fight")?Integer.parseInt(get(6)):0;}
    void reset(int index){
        pos=index;mask=0;hp=5200;enemy=max();turn=1;cp=20;herbs=2;note="";
    }
    String save(){return "zero1,"+pos+","+get(7)+","+mask+","+hp+","+enemy+","+turn+","+cp+","+herbs;}
    boolean load(String data){
        try{
            String[] f=data.split(",");
            if(f.length!=9||!"zero1".equals(f[0]))return false;
            int i=Integer.parseInt(f[1]);
            if(i<0||i>=story.size()||!story.get(i)[7].equals(f[2]))return false;
            int m=Integer.parseInt(f[3]),h=Integer.parseInt(f[4]),e=Integer.parseInt(f[5]);
            int t=Integer.parseInt(f[6]),c=Integer.parseInt(f[7]),r=Integer.parseInt(f[8]);
            String[] a=story.get(i);
            boolean fight=a[3].equals("fight");
            if(m<0||m>14||(!a[3].equals("search")&&m!=0)||h<0||h>5200||t<1||c<0||c>100||r<0||r>2)return false;
            if(fight?(e<1||e>Integer.parseInt(a[6])):e!=0)return false;
            pos=i;mask=m;hp=h;enemy=e;turn=t;cp=c;herbs=r;note="";
            return true;
        }catch(NumberFormatException ignored){return false;}
    }
    boolean heavy(){return turn%3==0;}
    boolean boss(){return is("fight")&&value()==116;}
    int incoming(){return (boss()?980:620)*(heavy()?3:1);}
    void next(){if(pos+1<story.size())reset(pos+1);}
    void choose(int button){
        if(is("end"))return;
        if(is("line")||is("go")){next();return;}
        if(is("password")){
            if(button==value())next();else note="密碼錯誤。提示：希臘神話中深入冥界的琴師。";
            return;
        }
        if(is("search")){
            if(button<0||button>4)return;
            if(button==4){mask=0;note="沙發上的開關是陷阱，所有開關都重設了！";return;}
            if((mask&(1<<button))!=0){note="這個開關已經按下了。";return;}
            mask|=1<<button;
            note="聽見了機關的聲音。";
            if(mask==15)next();
            return;
        }
        if(!is("fight"))throw new IllegalStateException(get(3));
        if(hp==0){reset(pos);return;}
        int damage=0,hit=incoming();
        switch(button){
        case 0:damage=boss()?1280:960;cp+=24;break;
        case 1:
            if(cp<60){note="戰技需要 60 CP。攻擊或防禦可累積 CP。";return;}
            cp-=60;damage=boss()?3800:2800;break;
        case 2:hit/=6;cp+=40;break;
        case 3:
            if(herbs==0||hp==5200){note=herbs==0?"藥品已用盡。":"目前體力充足。";return;}
            herbs--;hp=Math.min(5200,hp+2600);break;
        default:return;
        }
        cp=Math.min(100,cp);
        enemy=Math.max(0,enemy-damage);
        if(enemy==0){String foe=get(4);next();note="戰鬥勝利　"+foe;return;}
        hp=Math.max(0,hp-hit);
        note=(button==2?"防禦":button==3?"使用回復藥":"造成 "+damage+" 傷害")+"　受到 "+hit+" 傷害";
        turn++;
    }
}
