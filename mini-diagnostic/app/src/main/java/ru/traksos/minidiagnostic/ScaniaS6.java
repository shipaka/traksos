package ru.traksos.minidiagnostic;

import java.util.*;
import java.nio.charset.StandardCharsets;

/** Restricted to the recorded 2011 DC1224 HPI setup. No arbitrary commands. */
final class ScaniaS6 {
    interface Link { String ask(String command); }
    interface Sink { void result(String id,String title,List<String> codes,boolean identified); }
    private static final String[] ADDR={"00","0B","17","2F","30","1E","27"};
    private static final String[] TITLE={"Двигатель EMS S6","Тормоза EBS","Приборы","Задняя подвеска","Обработка воздуха APS","Видимость","Координатор COO"};
    private static final int[] SIZE={360,193,263,224,212,130,161};
    static byte[] payload(String s,String prefix){
        if(!s.startsWith(prefix)||s.length()>4096)return null;
        String[] parts=s.substring(prefix.length()).split(" ",-1);
        byte[] bytes=new byte[parts.length];
        for(int i=0;i<parts.length;i++){
            String p=parts[i];
            if(p.isEmpty()||p.length()>3)return null;
            int x=0;
            for(int j=0;j<p.length();j++){
                char c=p.charAt(j);
                if(c<'0'||c>'9')return null;
                x=x*10+c-'0';
            }
            if(x>255)return null;
            bytes[i]=(byte)x;
        }
        return bytes;
    }
    static List<String> decode(String reply){
        byte[] b=payload(reply,"*87 ");
        if(b==null || b.length!=1+10*(b[0]&255))return null;
        List<String> out=new ArrayList<>();
        for(int i=1;i<b.length;i+=10)out.add("Код "+((b[i]&255)*256+(b[i+1]&255)));
        return out;
    }
    static boolean match(int index,String reply){
        byte[] b=payload(reply,"*90 128 ");
        if(b==null||b.length!=SIZE[index])return false;
        if(index!=0)return true;
        String id=new String(b,StandardCharsets.ISO_8859_1);
        return id.startsWith("EMS S6",121)&&id.startsWith("DC1224",129)&&id.startsWith("HPI",179);
    }
    private static void expect(String actual,String expected){
        if(!expected.equals(actual))throw new IllegalStateException("UNEXPECTED_REPLY");
    }
    static String outcome(String id,List<String> codes,boolean identified){
        return "S6_"+id+"_"+(!identified?"ID_UNCONFIRMED":codes==null?"DTC_UNREAD":
                codes.isEmpty()?"ZERO_DTC":"DTC_COUNT_"+codes.size());
    }
    static void scan(Link link,Sink sink){
        for(int i=0;i<ADDR.length;i++){
            String addr=ADDR[i];
            for(int pass=0;pass<2;pass++){
                if(!link.ask("*203").matches("\\*0 [0-9]{4}"))throw new IllegalStateException("NOT_IDLE");
                if(pass==0)expect(link.ask("*20A"),"*CDP+");
                expect(link.ask("*200"),"*100251");
                expect(link.ask("*201"),"*3201");
                expect(link.ask("*60b"),"*128");
                expect(link.ask("*60bc"),"*121");
            }
            expect(link.ask("*66A_1_250_18DA"+addr+"FA_18DAFA"+addr+"_000_0"),"*256");
            String first=link.ask("*608_1A_80");
            boolean identified=match(i,first);
            boolean valid=identified;
            // Last identified session before DTC read; earlier probes not replayed.
            int repeat=new int[]{3,3,1,1,1,4,1}[i];
            for(int n=1;n<repeat && valid;n++)
                valid=first.equals(link.ask("*608_1A_80"));
            if(valid && addr.equals("30")){
                byte[] a=payload(link.ask("*608_1A_8F"),"*90 143 ");
                valid=a!=null && a.length==4;
                if(valid){
                    byte[] b=payload(link.ask("*608_1A_8E"),"*90 142 ");
                    valid=b!=null && b.length==23;
                }
            }
            // Omit unknown EBS service 30. No actuator or clearing commands.
            int checks=(i==0 || i==1 || i==5)?2:1;
            for(int n=0;n<checks && valid;n++)
                valid=link.ask("*203").matches("\\*1 [0-9]{4}");
            List<String> codes=valid?decode(link.ask("*608_17_FF_FF")):null;
            sink.result(addr,TITLE[i],codes,identified);
            expect(link.ask("*607"),"*1");
            if(i==0 && !valid)return;
        }
    }
}
