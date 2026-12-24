package ru.traksos.minidiagnostic;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;

/** Offline only. Parse declarative fields, never evaluate expressions or construct TX. */
public final class MiniParameterArchive {
    private MiniParameterArchive() {}
    public static final class Field {
        public final String profile, name, template, offset, kind, factor, bias, id;
        private final int servicePos, service;
        private final String echo, limits;
        Field(String[] row,String[] a) {
            profile=row[0]; name=row[1]; template=a[2]; offset=a[7]; kind=a[8];
            factor=a[9]; bias=a[10]; id=a[15]; servicePos=Integer.parseInt(a[5]);
            limits=a[18]; service=Integer.parseInt(a[6]);
            String body=template.substring(3);
            if(body.matches("80_[A-F0-9]{2}_[A-F0-9]{2}_02_[A-F0-9]{2}_[A-F0-9]{2}"))
                body=body.substring(12);
            if(body.matches("82_[A-F0-9]{2}_[A-F0-9]{2}_[A-F0-9]{2}_[A-F0-9]{2}"))
                body=body.substring(9);
            echo=body.matches("80_2A_F0_[0-9A-F]{2}_30_[0-9A-F]{2}_01(_00)+") ? body.split("_")[5] :
                body.matches("(1A|21)_[A-F0-9]{2}|22_[A-F0-9]{2}_[A-F0-9]{2}") ? body.substring(3) : "";
        }

        private String lookup(int value){
            String invalid="Нет однозначного диапазона";
            boolean[] seen=new boolean[256];
            String result=invalid;
            java.util.regex.Matcher m=java.util.regex.Pattern.compile(
                "\\[([0-9]{1,3}):([0-9]{1,3})/([0-9]{1,9})\\]").matcher(limits);
            int pos=0;
            while(m.find()){
                if(m.start()!=pos)return invalid;
                pos=m.end();
                int lo=Integer.parseInt(m.group(1)),hi=Integer.parseInt(m.group(2));
                if(hi>255 || hi<lo)return invalid;
                for(int i=lo;i<=hi;i++){
                    if(seen[i])return invalid;
                    seen[i]=true;
                }
                if(value>=lo && value<=hi)result="Байт "+value+" → ID состояния "+m.group(3);
            }
            return pos==limits.length()?result:invalid;
        }

        // Decimal adapter payload, including positive service, no framing bytes.
        public String review(String tx,String rx) {
            if(!template.startsWith("08_"))return "Не подтверждён формат транспорта";
            if(!tx.equals("*6"+template)){
                if(template.matches("08_22_F1_(88|90)") &&
                    tx.equals("*608_80_91_F2_03_"+template.substring(3)))
                    return "Совпал только запрос 22. Заголовок Actros, пересчёт исключён";
                if(template.equals("08_80_18_F1_02_1A_80") && tx.equals("*608_1A_80"))
                    return "Совпала только идентификация. В записи нет адресного заголовка";
                return "Другой запрос или адресный заголовок";
            }
            if(rx.length()>4096 || !rx.matches("\\*[0-9 ]+"))return "Нет числового ответа";
            String[] parts=rx.substring(1).split(" ",-1);
            int[] bytes=new int[parts.length];
            for(int i=0;i<parts.length;i++){
                if(!parts[i].matches("[0-9]{1,3}"))return "Неверный байт";
                bytes[i]=Integer.parseInt(parts[i]);
                if(bytes[i]>255)return "Неверный байт";
            }
            if(bytes[0]==127 || servicePos>bytes.length || bytes[servicePos-1]!=service)
                return "Ответ не соответствует шаблону";
            int header=servicePos;
            if(!echo.isEmpty()){
                for(String pair:echo.split("_")){
                    if(header>=bytes.length || bytes[header++]!=Integer.parseInt(pair,16))
                        return "Не совпал идентификатор";
                }
            }
            if(!offset.matches("[1-9][0-9]{0,2}(-[1-9][0-9]{0,2})?"))return "Составное поле";
            String[] span=offset.split("-");
            int start=Integer.parseInt(span[0])-1,end=Integer.parseInt(span[span.length-1]);
            if(start<header || end<=start || end>bytes.length)return "Проверить границы поля";
            if(name.equals("?"))return "Неполное описание";
            if(kind.equals("26") && !echo.isEmpty()){
                StringBuilder s=new StringBuilder();
                for(int i=start;i<end;i++){
                    if(bytes[i]<32 || bytes[i]>126)return "Поле вне печатного ASCII";
                    s.append((char)bytes[i]);
                }
                return "ASCII · "+s;
            }
            if(span.length!=1)return "Диапазон без декодера";
            int value=bytes[start];
            if(kind.equals("175"))return lookup(value);
            if(kind.equals("1") && limits.matches("[0-9]{1,3}:[0-9]{1,3}")){
                String[] bounds=limits.split(":");
                if(value<Integer.parseInt(bounds[0]) || value>Integer.parseInt(bounds[1]))
                    return "Байт вне диапазона "+limits;
            }
            if(kind.equals("1") && number(factor) && number(bias)){
                BigDecimal v=BigDecimal.valueOf(value).multiply(decimal(factor)).add(decimal(bias));
                return "Байт "+value+" → "+v.stripTrailingZeros().toPlainString();
            }
            if(kind.equals("3") && number(factor) && number(bias)){
                if(start+1>=bytes.length)return "Недостаточно байтов для пары";
                int next=bytes[start+1];
                BigDecimal m=decimal(factor), b=decimal(bias);
                return "Гипотезы для двух байтов · BE "+
                    BigDecimal.valueOf(value*256+next).multiply(m).add(b).stripTrailingZeros().toPlainString()+
                    " · LE "+BigDecimal.valueOf(next*256+value).multiply(m).add(b).stripTrailingZeros().toPlainString();
            }
            if(kind.equals("46") && factor.matches("(1|2|4|8|16|32|64|128)=U[0-9]+:x=U[0-9]+")){
                int mask=Integer.parseInt(factor.substring(0,factor.indexOf('=')));
                return "Байт "+value+" · маска "+mask+" → "+((value&mask)==0?0:1);
            }
            return "Байт "+value+" · тип "+kind+" без пересчёта";
        }
    }
    private static boolean number(String n){return n.matches("-?[0-9]{1,10}([.,][0-9]{1,20})?");}
    private static BigDecimal decimal(String n){return new BigDecimal(n.replace(',','.'));}
    public static List<Field> parse(String text){
        if(text.length()>250000)throw new IllegalArgumentException();
        String[] lines=text.replace("\r\n","\n").split("\n");
        if(lines.length<2 || lines.length>1001 || !lines[0].equals("MINI-PARAM-1"))
            throw new IllegalArgumentException();
        List<Field> rows=new ArrayList<>();
        for(int i=1;i<lines.length;i++){
            String[] row=lines[i].split("\t",-1);
            if(row.length!=3 || row[0].length()>256 || row[1].length()>256 || row[2].length()>1600)
                throw new IllegalArgumentException();
            String[] a=row[2].split(" ",-1);
            if(a.length!=21 || !"D".equals(a[0]) || !a[2].matches("(08|05)(_[0-9A-Fs]{1,2}){1,40}")
                || !a[5].matches("[123]") || !a[6].matches("[0-9]{1,3}") || Integer.parseInt(a[6])>255)
                throw new IllegalArgumentException();
            rows.add(new Field(row,a));
        }
        return rows;
    }
}
