package ru.traksos.minidiagnostic;

import java.util.*;
import java.util.regex.*;

/** Offline only. Compare full observed openings; never turn a catalog row into TX. */
final class MiniConnectionReview {
    private static final Pattern ROW=Pattern.compile("[a-z0-9_]{1,64}\\t[012]\\t[0-9A-F]{0,16}\\t[0-9A-F_*]{1,64}");
    private static final Pattern OPEN=Pattern.compile(
        "\\*66A_1_(250|500)_((18DA|1CDA)([0-9A-F]{2})FA)_([0-9A-F]{8})_(000_0|000_18DBFFFA_02_3E_80_FF_FF_FF_FF_FF_400)");
    static List<String> parse(String text){
        String[] lines=text.replace("\r\n","\n").split("\n");
        if(text.length()>32768 || lines.length<2 || lines.length>1001 ||
            !"MINI-ROUTES-1".equals(lines[0])) throw new IllegalArgumentException();
        Set<String> rows=new LinkedHashSet<>();
        for(int i=1;i<lines.length;i++)
            if(!ROW.matcher(lines[i]).matches() || !rows.add(lines[i]))throw new IllegalArgumentException();
        return new ArrayList<>(rows);
    }
    static boolean sameTx(String tx,String template){
        return tx.startsWith("*6") && tx.substring(2).equals(template);
    }
    static String review(List<String> rows,String tx,String ack,String idTx,String idRx){
        if(tx.startsWith("*652_"))return "Список типов соединения. В эталонах нет полного совпадения.";
        Matcher m=OPEN.matcher(tx);
        if(!m.matches() || !m.group(5).equals(m.group(3)+"FA"+m.group(4)) ||
            !(m.group(1).equals("250") ? m.group(3).equals("18DA") && m.group(6).equals("000_0")
                : m.group(4).equals("00") && !m.group(6).equals("000_0")))
            return "Формат открытия или пара адресов не подтверждены";
        String base="6A_1_"+m.group(1)+"_";
        List<String> hits=new ArrayList<>();
        for(String row:rows){
            String[] r=row.split("\t",-1);
            if(r[2].equals(m.group(5)) && (r[3].equals(base+"*") || r[3].equals(base+m.group(2)+"_*")))
                hits.add(r[0]+" (SIM "+r[1]+")");
        }
        String info=m.group(5)+" · "+m.group(1)+" кбит/с\n"+
            (rows.isEmpty()?"Индекс не загружен":hits.isEmpty()?"В индексе нет точного маршрута":
             "Кандидаты по маршруту · "+hits.size()+"\n"+String.join("\n",hits.subList(0,Math.min(12,hits.size()))));
        if(!"*256".equals(ack))return info+"\nОткрытие не подтверждено";
        info+="\nАдаптер подтвердил открытие";
        if(!"*608_1A_80".equals(idTx) || idRx.isEmpty())return info+" · нет пары идентификации";
        if(idRx.startsWith("*!"))return info+" · отказ идентификации";
        if(!ScaniaS6.hasIdentity(idRx))return info+" · ответ не распознан";
        if(!m.group(1).equals("250"))return info+" · есть ответ, версия не проверена";
        String label=ScaniaRecordedIdentity.label(m.group(4),idRx,"");
        if(label.isEmpty())return info+" · есть ответ, версия не установлена";
        return info+"\n"+(m.group(4).equals("30")?"APS":"Ответ ЭБУ")+label;
    }
}
