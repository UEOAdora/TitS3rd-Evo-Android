import java.awt.*;
import java.awt.image.BufferedImage;
import java.io.*;
import java.nio.file.*;
import java.util.Locale;

// Local comparison data only. Never include these font rasters in the APK.
class GlyphReference {
    public static void main(String[] args) throws Exception {
        Font font=new Font(args[0],Font.PLAIN,28);
        if(font.getFamily(Locale.ENGLISH).equals("Dialog"))throw new IOException("Font not installed: "+args[0]);
        BufferedImage tile=new BufferedImage(32,32,BufferedImage.TYPE_BYTE_GRAY);
        Graphics2D g=tile.createGraphics();
        g.setFont(font);g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING,RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
        byte[] data=((java.awt.image.DataBufferByte)tile.getRaster().getDataBuffer()).getData();
        int count=0;
        try(DataOutputStream out=new DataOutputStream(new BufferedOutputStream(Files.newOutputStream(Path.of(args[1]),StandardOpenOption.CREATE_NEW)))){
            out.writeBytes("REF1");
            for(int cp=0x20;cp<=0xffef;cp++){
                if(!(cp<=126||cp>=0x2000&&cp<=0x27ff||cp>=0x3000&&cp<=0x30ff||
                    cp>=0x3400&&cp<=0x9fff||cp>=0xff00))continue;
                if(!font.canDisplay(cp))continue;
                g.setColor(Color.BLACK);g.fillRect(0,0,32,32);
                g.setColor(Color.WHITE);g.drawString(String.valueOf((char)cp),1,26);
                boolean visible=false;
                for(byte pixel:data)if(pixel!=0){visible=true;break;}
                if(!visible)continue;
                out.writeInt(cp);out.write(data);count++;
            }
        }
        g.dispose();
        System.out.println(font.getFamily(Locale.ENGLISH)+" "+count);
    }
}
