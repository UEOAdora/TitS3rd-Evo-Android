import java.awt.*;
import java.awt.image.BufferedImage;
import javax.imageio.ImageIO;
import java.io.File;

// Two original characters. Rows face S, SE, E, NE, N, NW, W, SW.
// Frames 0..1 idle, 2..5 walking, 6..9 running.
class BrookArt {
    static Graphics2D g;
    static int ink=0x34263e, skin=0xffcb94;
    static void fill(int c){g.setColor(new Color(c));}
    static void oval(int x,int y,int w,int h,int c){
        fill(c);g.fillOval(x-w/2,y-h/2,w,h);
    }
    static void edge(int x,int y,int w,int h,int c){
        oval(x,y,w+4,h+4,ink);oval(x,y,w,h,c);
    }
    static void rect(int x,int y,int w,int h,int c){
        fill(c);g.fillRoundRect(x,y,w,h,5,5);
    }
    static void sprite(int row,int f){
        boolean npc=row>=8;
        int hair=npc?0x75324a:0x553031,cloth=npc?0x209185:0x265599;
        int scarf=npc?0xffb23f:0xee4630;
        double a=row*Math.PI/4;
        int s=(int)Math.round(10*Math.sin(a)),c=(int)Math.round(10*Math.cos(a));
        int swing=f<2?0:(int)Math.round(Math.sin((f-2)*Math.PI/2))*(f<6?5:9);
        int lift=f==1?1:Math.abs(swing)/2;
        g.translate(48,0);
        if(npc)for(int side:new int[]{-1,1})edge(side*19-s,46-lift,13,46,hair);
        for(int d:new int[]{-1,1}){
            int bx=d*(c*7+s*swing)/10, by=83-lift/2+d*(s*2-c*swing)/14;
            rect(bx-6,by-14,12,17,ink);
            edge(bx+s/4,by,13,10,0x854331);
            rect(bx-5,by-7,10,4,0xf8af53);
        }
        g.translate(0,-lift);
        if(c>=0)rect(-s*2-10,51,22,9,scarf);
        edge(0,59,31,29,cloth);
        rect(-14,66,28,4,0xffc958);
        if(c>=0)rect(s-2,52,4,14,0xffebc2);
        for(int d:new int[]{-1,1}){
            int x=d*(c*16-s*swing)/10,y=59+d*s/3;
            if(Math.abs(s)>8&&d*s<0)continue;
            edge(x,y,10,16,cloth);edge(x,y+6,9,9,skin);
        }
        edge(0,48,36,10,scarf);
        if(c<0)rect(-s-5,48,12,19,scarf);
        edge(0,31,44,40,hair);
        if(c>=0){
            int x=s*9/10;
            oval(x,35,34,25,skin);
            for(int d:new int[]{-1,1}){
                if(c==0&&d*s>0)continue;
                int ex=x+8*d+(c==0?s:0);
                oval(ex,36,5,9,ink);oval(ex,34,2,3,0xffffff);
                oval(ex+d*3,41,5,3,0xff9874);
            }
            oval(x,42,4,2,0xaa4e3b);
            for(int i=-1;i<=1;i++)oval(x+i*10-4,24,13,i==0?14:10,hair);
        }
        if(npc){
            edge(0,15,42,19,0x287369);
            oval(-4,12,30,10,0x46ab8f);
            oval(16,21,13,12,0xffe7b2);oval(16,21,6,6,0xff9f2a);
        }else{
            edge(0,22,56,12,0xffb743);
            edge(0,15,37,20,0xffd665);
            rect(-19,16,38,6,0xbf3d34);oval(-6,10,14,5,0xffef9a);
            oval(15,19,6,6,0xfff1a6);
        }
    }
    public static void main(String[] args)throws Exception{
        BufferedImage sheet=new BufferedImage(960,1536,BufferedImage.TYPE_INT_ARGB);
        for(int r=0;r<16;r++)for(int f=0;f<10;f++){
            g=sheet.createGraphics();
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING,RenderingHints.VALUE_ANTIALIAS_ON);
            g.translate(f*96,r*96);
            sprite(r,f);g.dispose();
        }
        ImageIO.write(sheet,"png",new File(args[0]));
    }
}
