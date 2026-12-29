package org.local.brook.zero;
import java.io.*;
import java.util.*;

// Navigation for the two fixed camera views. One cell is 10 logical pixels.
final class Walk {
    final boolean room;
    final ArrayList<String[]> points=new ArrayList<>();
    final boolean[] blocked=new boolean[96*54];
    int x=480,y=410,target=-1,facing=6,steps;
    final ArrayDeque<Integer> path=new ArrayDeque<>();
    Walk(boolean room,Reader input)throws IOException{
        this.room=room;
        BufferedReader in=new BufferedReader(input);
        for(String line;(line=in.readLine())!=null;)points.add(line.split("\t"));
        for(int i=0;i<blocked.length;i++){
            int u=i%96*10,v=i/96*10;
            if(room){
                blocked[i]=u<180||u>775||v<76||v>438||
                    (u<374&&v<112)||(u>605&&v<163)||(u>=332&&u<=402&&v>=216&&v<=300)||
                    (u>=603&&u<=710&&v>=178&&v<=276);
            }else{
                blocked[i]=v<124||v>496||u<60||u>900||
                  ((u<226||u>740)&&v<208)||((u<180||u>780)&&v>=323&&v<=401)||
                  (Math.abs(u-319)<66||Math.abs(u-655)<66)&&(Math.abs(v-245)<50||Math.abs(v-482)<49);
            }
        }
    }
    int at(int i,int axis){return Integer.parseInt(points.get(i)[axis]);}
    void start(int tx,int ty){
        target=-1;path.clear();
        int near=44*44;
        for(int i=0;i<points.size();i++){
            int dx=tx-at(i,0),dy=ty-at(i,1);
            if(!room){
                // The speech marker can overlap the feet of another guest.
                if(dx*dx+(dy+74)*(dy+74)<=17*17){target=i;break;}
                dy+=32;
            }
            if(dx*dx+dy*dy<near){near=dx*dx+dy*dy;target=i;}
        }
        if(target>=0){tx=at(target,0);ty=at(target,1)+42;}
        int from=x/10+y/10*96,best=from,dist=Integer.MAX_VALUE;
        int[] prev=new int[blocked.length],queue=new int[blocked.length];
        Arrays.fill(prev,-1);prev[from]=from;queue[0]=from;
        int[] moves={1,-1,96,-96};
        for(int j=0,k=1;j<k;j++){
            int t=queue[j],dx=t%96*10-tx,dy=t/96*10-ty;
            if(dx*dx+dy*dy<dist){dist=dx*dx+dy*dy;best=t;}
            if(dist==0)break;
            for(int d:moves){
                int a=t+d;
                if(a<0||a>=blocked.length||prev[a]!=-1||blocked[a])continue;
                prev[a]=t;queue[k++]=a;
            }
        }
        for(int t=best;t!=from;t=prev[t])path.addFirst(t);
    }
    void tick(){
        if(path.isEmpty())return;
        int t=path.removeFirst(),u=t%96*10,v=t/96*10;
        facing=u<x?0:u>x?4:v<y?2:6;
        x=u;y=v;steps++;
        if(path.isEmpty()&&target>=0)facing=2;
    }
    int frame(){return facing+(path.isEmpty()?0:8*(1+(steps/4)%3));}
}
