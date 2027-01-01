package ru.traksos.minidiagnostic;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

// One complete CDP slot from an existing capture. Never joins responses or reads VIN.
public final class MiniRecordedObd {
    private MiniRecordedObd(){}
    private static final Pattern HEX=Pattern.compile("\\*01(?: [0-9A-Fa-f]{2})+");
    private static final String BAD="Ответ неполный или формат не распознан.";
    static String hex(int x){return String.format(Locale.ROOT,"%02X",x);}
    public static String report(String raw){
        if(raw==null || raw.length()>1540)return BAD;
        if(raw.equals("*FF") || raw.equals("*255"))return "Нет данных. Количество ошибок неизвестно.";
        if(!HEX.matcher(raw).matches())return BAD;
        String[] parts=raw.substring(1).split(" ");
        if(parts.length<3)return BAD;
        int[] b=new int[parts.length];
        for(int i=0;i<b.length;i++)b[i]=Integer.parseInt(parts[i],16);
        int svc=b[1], pid=b[2];
        if(svc==0x43 || svc==0x47 || svc==0x4A){
            if(b.length!=3+2*pid)return BAD;
            String label=svc==0x43?"Сохранённые":svc==0x47?"Ожидающие подтверждения":"Постоянные";
            StringBuilder result=new StringBuilder(label+" · "+pid);
            for(int i=3;i<b.length;i+=2){
                if(b[i]==0 && b[i+1]==0)return BAD;
                result.append('\n').append("PCBU".charAt(b[i]>>>6)).append(hex(b[i]&63)).append(hex(b[i+1]));
            }
            return result.toString();
        }
        if((svc==0x49 && pid==0) || (svc==0x41 && (pid==0 || pid==32 || pid==64))){
            if(b.length!=7)return BAD;
            StringBuilder result=new StringBuilder(svc==0x49?"Заявленные поля 09":"Заявленные PID 01");
            for(int i=0;i<32;i++)if((b[3+i/8]&(128>>(i%8)))!=0){
                int n=pid+i+1;
                result.append(" · ").append(hex(n));
                if(svc==0x49)result.append(n==4?" CALID":n==6?" CVN":n==10?" имя ЭБУ":"");
            }
            return result.toString();
        }
        if(svc==0x41){
            if(pid==1 && b.length==7)return "CHECK "+((b[3]&128)!=0?"включён":"выключен")+
                " · счётчик ЭБУ "+(b[3]&127);
            if(pid==12 && b.length==5)return "Обороты · "+((256*b[3]+b[4])/4.0)+" об/мин";
            if(pid==0x4D && b.length==5){
                int v=256*b[3]+b[4];
                return v==65535?"Время с CHECK · предельное значение FFFF":"Время с CHECK · "+v+" мин";
            }
            if(pid==0x1C && b.length==4)return "Тип OBD · HEX "+hex(b[3]);
            if(pid==0x41 && b.length==7)return "Мониторы текущего цикла · HEX "+hex(b[3])+" "+hex(b[4])+" "+hex(b[5])+" "+hex(b[6]);
        }
        if(svc!=0x49 || b.length<4 || (pid!=4 && pid!=6 && pid!=10))return BAD;
        int width=pid==4?16:pid==6?4:20;
        if(b[3]==0 || b.length!=4+width*b[3] || (pid==10 && b[3]!=1))return BAD;
        List<String> values=new ArrayList<>();
        for(int start=4;start<b.length;start+=width){
            StringBuilder value=new StringBuilder();
            boolean padding=false;
            for(int i=start;i<start+width;i++){
                int v=b[i];
                if(pid==6){value.append(hex(v));continue;}
                if(v==0 && pid==10){value.append(' ');continue;}
                if(v==0){padding=true;continue;}
                if(v<32 || v>126 || (padding && v!=32))return BAD;
                value.append((char)v);
            }
            String text=value.toString().trim();
            if(text.isEmpty())return BAD;
            values.add(text);
        }
        StringBuilder out=new StringBuilder(pid==4?"Калибровка CALID":pid==6?"Контрольный номер CVN":"Имя ЭБУ");
        for(String v:values)out.append('\n').append(v);
        return out.toString();
    }
}
