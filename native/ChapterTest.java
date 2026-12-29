package org.local.brook.zero;
import java.io.*;
import java.util.*;

public final class ChapterTest {
    public static void main(String[] args)throws Exception{
        for(boolean room:new boolean[]{true,false}){
            File file=new File(new File(args[0]).getParent(),room?"room.tsv":"ball.tsv");
            Walk w=new Walk(room,new InputStreamReader(new FileInputStream(file),"UTF-8"));
            assert w.points.size()==(room?5:7);
            for(int i=0;i<w.points.size();i++){
                w.start(w.at(i,0),w.at(i,1)-(room?0:74));
                assert w.target==i:room+" marker "+i+" reached "+w.target;
                while(!w.path.isEmpty()){
                    w.tick();
                    assert !w.blocked[w.y/10*96+w.x/10];
                }
                assert Math.hypot(w.x-w.at(i,0),w.y-w.at(i,1))<85;
            }
        }
        ChapterState s=new ChapterState(new InputStreamReader(new FileInputStream(args[0]),"UTF-8"));
        Set<Integer> parts=new HashSet<>(),battles=new HashSet<>();
        int lines=0;
        assert !s.load("invalid");
        for(int steps=0;steps<1000;steps++){
            String save=s.save();
            s.reset(0);
            assert s.load(save)&&save.equals(s.save());
            parts.add(Integer.valueOf(s.get(0)));
            if(s.is("end"))break;
            if(s.is("line"))lines++;
            if(s.is("search")){
                s.choose(0);s.choose(0);assert s.mask==1;
                s.choose(4);assert s.mask==0;
                for(int k:new int[]{1,3,2,0})s.choose(k);
                assert s.is("line");continue;
            }
            if(s.is("password")){
                s.choose(0);assert s.is("password");
                s.choose(1);assert s.is("line");continue;
            }
            if(s.is("fight")){
                if(battles.add(s.value())){
                    int p=s.pos;
                    for(int i=0;i<100&&s.hp>0;i++)s.choose(2);
                    assert s.hp==0&&s.pos==p;
                    s.choose(0);assert s.save().equals(save);
                }
                assert s.hp>0;
                s.choose(s.cp>=60&&s.enemy<=(s.boss()?3800:2800)?1:s.heavy()?2:s.cp>=60?1:s.hp<2200&&s.herbs>0?3:0);
            }else s.choose(0);
        }
        assert s.is("end")&&lines==631&&parts.size()==27&&battles.size()==7;
        System.out.println("PASS "+lines+" lines, "+parts.size()+" parts, "+battles.size()+" fights, puzzle reset, retry and resume");
    }
}
