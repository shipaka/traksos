package ru.traksos.minidiagnostic;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.*;
import static ru.traksos.minidiagnostic.Routes15.Path;

/** One explicitly selected Volvo ECU, one read per call. Call off the UI thread.
 * Link returns one complete CDP line with leading '*' and no trailing CR.
 * No batch discovery, raw command entry, writes to ECU, or security services. */
public final class VolvoField {
    public interface Link { String ask(String cmd) throws IOException; }
    public interface Listener { void step(String label,String line); }
    public static final class Result {
        public boolean identified,table,closed,opened,fatal;
        public String state="START", stage="Подготовка",note="",extension="Не запрашивалось",firmware="";
        public final List<String> faults=new ArrayList<>(), warnings=new ArrayList<>();
        public String headline(){
            if(table)return faults.isEmpty()?"Таблица получена":"Записей в ответе · "+faults.size();
            return note.isEmpty()?stage:note;
        }
    }
    private final Path route;
    private final Link link;
    private final Listener log;
    private final Result result=new Result();
    private final Map<String,String> labels;
    private final boolean direct,d4,detail;
    private boolean requestStarted,volvo;
    private final long start=System.nanoTime();
    private String step="Подготовка";
    private VolvoJ1708 legacy;
    private static final String[] FMI={"Выше нормы","Ниже нормы","Нестабильные данные","Высокое напряжение или КЗ на плюс",
        "Низкое напряжение или КЗ на массу","Низкий ток или обрыв","Высокий ток или КЗ","Механизм не реагирует",
        "Частота или период вне нормы","Нарушена периодичность сообщений","Скорость изменения вне нормы",
        "Причина не определена","Неисправность устройства","Нужна калибровка","Указания изготовителя","Резерв J1587"};
    private static final class Stop extends RuntimeException {}
    private VolvoField(Path route,boolean direct,boolean d4,boolean detail,Link link,Listener log,Map<String,String> labels){
        this.route=route;this.direct=direct;this.d4=d4;this.detail=detail;this.link=link;this.log=log;this.labels=labels;
    }
    public static Result read(String key,boolean direct,boolean d4,boolean detail,Link link,Listener log,Map<String,String> labels){
        Path p=Routes15.get(key);
        if(key.startsWith("S")){
            if(direct||d4||detail)throw new IllegalArgumentException("Для SAE J1587 нужен ответ PID 243");
            labels=Collections.emptyMap();
        }
        if((direct||!p.legacy())&&(d4||detail)||d4&&(p.tableD4==null||p.mid!=136))throw new IllegalArgumentException("Недоступная комбинация");
        return new VolvoField(p,direct,d4,detail,Objects.requireNonNull(link),Objects.requireNonNull(log),
            labels==null?Collections.emptyMap():labels).run();
    }
    private void fail(String state,String note){
        result.stage=step;result.state=state;result.note=note;throw new Stop();
    }
    private void check(boolean ok,String state,String note){if(!ok)fail(state,note);}
    private static String hex(int n){return String.format(Locale.ROOT,"%02X",n);}
    private void info(String s){log.step(step,"# "+((System.nanoTime()-start)/1000000)+" ms  "+s);}
    private String ask(String label,String cmd)throws IOException{
        step=label;
        if(!cmd.equals("*607"))result.stage=label;
        if(Thread.currentThread().isInterrupted())throw new IOException("Операция прервана");
        info(label);log.step(label,"OUT: "+cmd);
        String raw=link.ask(cmd);
        if(raw==null||raw.length()>17000||!raw.matches("\\*[ -~]*"))throw new IOException("Нарушен формат строки CDP");
        String v=raw.trim();
        if(route.key.startsWith("S") && cmd.equals("*203") && !v.matches("\\*[01] [0-9]{4}"))
            throw new IOException("Некорректный статус адаптера");
        log.step(label,"IN: "+(cmd.equals("*200") || cmd.equals("*608_00_F3")?"[идентификатор скрыт]":v));
        return v;
    }
    private void prepare()throws IOException {
        String sn="";
        for(int pass=0;pass<2;pass++){
            String idle=ask("Проверка канала","*203");
            check(idle.matches("\\*0 [0-9]{4}"),"BUSY","Канал занят или статус не распознан");
            if(pass==0)check(ask("Тип адаптера","*20A").equals("*CDP+"),"ADAPTER","Ожидался CDP+");
            String id=ask("Проверка адаптера","*200");
            check(id.matches("\\*(?:[01] )?[0-9]{1,12}"),"SERIAL","Нет номера адаптера");
            id=id.substring(Math.max(1,id.indexOf(' ')+1));
            check(!id.matches("0+")&&!id.equals("255")&&(pass==0||sn.equals(id)),"SERIAL","Номер адаптера не совпал");sn=id;
            String version=ask("Прошивка CDP+","*201");
            check((version.equals("*3201")||version.equals("*3200"))&&(pass==0||result.firmware.equals(version.substring(1))),
                "FIRMWARE","Требуется CDP+ 3200 или 3201");
            result.firmware=version.substring(1);
            check(ask("Подготовка CDP+","*60b").equals("*128"),"SETUP","Не подтверждён режим 128");
            check(ask("Подготовка CDP+","*60bc").equals("*121"),"SETUP","Не подтверждён режим 121");
        }
    }
    private Result run(){
        try{
            info((route.key.startsWith("S")?"Mini SAE ":"Mini Volvo ")+route.key+" "+route.label+" · "+route.channel()+(direct?" · прямой запрос":" · с идентификацией"));
            info("D4="+d4+" PID195="+detail+"  "+route.source);
            prepare();
            if(route.legacy())readLegacy();else readCan();
        }catch(Stop expected){
            info(result.state+" "+result.note);
            if(result.table)result.warnings.add("Основная таблица сохранена. "+result.note);
        }catch(IOException|RuntimeException ex){
            result.state="LINK";result.stage=step;result.fatal=true;
            result.note="Обмен прерван · "+step;
            if(result.table)result.warnings.add(result.note+". Полученные данные сохранены.");
            info("LINK "+ex.getClass().getSimpleName()+" "+ex.getMessage());
        }finally{
            // A missing transport reply may still be in flight. Never pair it with the next command.
            if(requestStarted&&!result.fatal){
                String failureAt=result.stage;
                try{
                    String a=ask("Закрытие режима","*607");
                    result.closed=a.equals("*1")&&ask("Контроль канала","*203").matches("\\*0 [0-9]{4}");
                }catch(Exception ex){result.fatal=true;info("CLOSE "+ex.getClass().getSimpleName());}
                if(!result.closed){
                    result.warnings.add("Закрытие канала не подтверждено. Проверьте адаптер перед следующим чтением.");
                    result.fatal=true;
                }
                result.stage=failureAt;
            }
            if(requestStarted&&result.fatal&&!result.closed)result.warnings.add("Состояние режима CDP+ неизвестно.");
            if(legacy!=null)collect();
            info("END "+result.state+"  stage="+result.stage+"  ID="+result.identified+"  table="+result.table+
                 "  records="+result.faults.size()+"  D4="+result.extension+"  closed="+result.closed);
        }
        return result;
    }
    private int[] bytes(String v){
        check(v.length()>1&&v.startsWith("*"),"FORMAT","Ответ не распознан");
        String[] parts=v.substring(1).split(" +");
        check(parts.length<=4095,"LENGTH","Неверная длина");
        int[] b=new int[parts.length];
        for(int i=0;i<parts.length;i++){
            check(parts[i].matches("[0-9]{1,3}"),"FORMAT","Ответ не распознан");
            int n=Integer.parseInt(parts[i]);check(n<=255,"FORMAT","Ошибка байта");b[i]=n;
        }
        return b;
    }
    private void validReply(String v,boolean identification){
        if(v.equals("*Wrong cable!"))fail("CABLE","Адаптер не принял кабель");
        if(v.equals("*255"))fail(identification?"ID_TIMEOUT":"DTC_TIMEOUT",
            identification?"Нет ответа на идентификацию":"Нет ответа на запрос ошибок");
        if(v.equals("*")||v.equals("*!"))fail("UNSUPPORTED","Нет данных от адаптера");
    }
    private int[] uds(String v,int sid){
        validReply(v,sid==34);
        int[] b=bytes(v);
        if(b[0]==127){
            check(b.length==3&&b[1]==sid,"OTHER_REPLY","Ответ относится к другой команде");
            String reason=b[2]==120?"Блок ожидает завершения":b[2]==33?"Блок занят":"Отрицательный ответ";
            fail("NRC_"+hex(b[2]),reason+" · NRC "+hex(b[2]));
        }
        return b;
    }
    private void readCan()throws IOException{
        requestStarted=true;
        String v=ask(direct?"Открытие и запрос ошибок":"Открытие и идентификация",direct?route.direct:route.open);
        result.opened=!v.equals("*Wrong cable!");
        if(!direct){
            int[] id=uds(v,34);
            int did=route.key.startsWith("A")?145:129;
            check(id.length>=4&&id[0]==98&&id[1]==241&&id[2]==did,"WRONG_DID","Не совпал идентификатор F1"+hex(did));
            boolean data=false;for(int i=3;i<id.length;i++)if(id[i]!=0&&id[i]!=255&&id[i]!=32)data=true;
            check(data,"NO_ID","Идентификатор не заполнен");
            result.identified=true;
            v=ask("Чтение ошибок UDS","*608_19_02_FF");
        }
        int[] r=uds(v,25);
        check(r.length>=3&&r[0]==89&&r[1]==2&&(r.length-3)%4==0&&r[2]!=0,"DTC_FORMAT","Некорректная таблица UDS");
        List<String> codes=new ArrayList<>();
        for(int i=3;i<r.length;i+=4){
            int s=r[i+3];
            check((s&r[2])!=0,"MASK","Статус вне маски UDS");
            codes.add("DTC "+hex(r[i])+hex(r[i+1])+hex(r[i+2])+"  ·  статус "+hex(s)
                +((s&1)!=0?"  ·  тест не пройден":"")+((s&8)!=0?"  ·  подтверждён":""));
        }
        result.faults.addAll(codes);result.table=true;result.state="UDS";
        result.note=codes.isEmpty()?"По маске "+hex(r[2])+" записей нет":"UDS 59 02 · маска "+hex(r[2]);
    }
    private void accept(String cmd,String v){
        String status=legacy.accept(cmd,v);
        if(legacy.phase()==VolvoJ1708.Phase.STOPPED)fail(status,"Не совпали данные ответа · "+step);
    }
    private void readLegacy()throws IOException{
        legacy=new VolvoJ1708(route.mid,route.key.startsWith("S"));requestStarted=true;
        String[] stages={"Проверка кабеля и открытие","Настройка T","Настройка R"};
        for(String label:stages){
            String c=legacy.expectedInit();String v=ask(label,c);
            if(v.equals("*Wrong cable!"))fail("CABLE","Адаптер не принял кабель");
            if(v.equals("*255"))fail("OPEN_TIMEOUT","Адаптер не открыл режим");
            accept(c,v);result.opened=true;
        }
        if(!direct){
            String c=legacy.expectedInit(),v=ask("Идентификация PID 243",c);
            validReply(v,true);accept(c,v);
            int[] id=bytes(v);
            boolean data=false;for(int i=3;i<id.length;i++)if(id[i]!=0&&id[i]!=255)data=true;
            check(data,"NO_ID","Идентификатор не заполнен");
            volvo=id.length>=8&&id[3]==86&&id[4]==79&&id[5]==76&&id[6]==86&&id[7]==79;
            result.identified=true;
            c=legacy.expectedInit();accept(c,ask("Проверка активного режима",c));
        }else legacy.basicWithoutIdentity();
        String c=legacy.expectedInit(),v=ask("Список ошибок PID 194",c);
        validReply(v,false);accept(c,v);
        result.table=true;result.state="J1587";
        result.note=legacy.faults().isEmpty()?"PID 194 пуст":"Получена таблица PID 194";
        if(direct)return;
        if(d4&&!volvo){
            result.extension="Пропущено";
            result.warnings.add("В PID 243 не распознана метка VOLVO. D4 пропущено.");
        }
        if(d4&&volvo) {
            result.extension="Ответ не разобран";
            c=route.tableD4;v=ask("Расширенная таблица D4",c);accept(c,v);
            String ex=legacy.extensionState();
            if(ex.equals("TIMEOUT")){
                result.extension="Нет ответа";result.warnings.add("D4 не ответил. Нельзя исключить фирменные ошибки.");
                return;
            }
            result.extension=ex.equals("EMPTY_D4")?"Пустая таблица":"Получены записи";
            for(VolvoJ1708.Fault e:legacy.faults()){
                if(!e.matchesRecordedEbsForm(route.mid))continue;
                c=e.extraCommand;v=ask("Подробности D4 · "+e.number,c);accept(c,v);
                if(v.equals("*255")){result.warnings.add("Нет подробностей D4 для "+e.number);return;}
            }
        }
        if(detail){
            int remaining=4;
            for(VolvoJ1708.Fault e:legacy.faults()){
                if(e.d4||!labels.containsKey(key(e)))continue;
                if(remaining--==0){result.warnings.add("Получены коды. Подробности ограничены четырьмя записями за чтение.");return;}
                for(String cmd:new String[]{e.asciiCommand,e.extraCommand}){
                    v=ask("Сведения PID 195 · "+e.number,cmd);accept(cmd,v);
                    if(v.equals("*255")){result.warnings.add("Блок не вернул сведения PID 196.");return;}
                }
            }
        }
    }
    private String key(VolvoJ1708.Fault f){return route.mid+"/"+f.kind+"/"+f.number+"/"+f.fmi;}
    private void collect(){
        for(VolvoJ1708.Fault f:legacy.faults()){
            String desc=labels.get(key(f));
            if(f.matchesRecordedEbsForm(route.mid))
                desc="Нарушена связь · "+(f.number==200?"двигатель":f.number==202?"приборы":"пневмоподвеска");
            String text=f.kind+" "+f.number+"  ·  FMI "+f.fmi+(f.d4?"  ·  D4, предварительно":"")
                +"\n"+(f.inactive?"Сохранённая":"Активная")+(f.count<0?"":"  ·  счётчик "+f.count)
                +"\n"+(desc==null?"":desc+" · ")+FMI[f.fmi];
            if(f.asciiData()!=null)text+="\n"+new String(f.asciiData(),StandardCharsets.US_ASCII).replaceAll("[^ -~]"," ").trim();
            if(f.extraData()!=null)text+="\nДополнительные данные · "+f.extraData().length+" байт";
            result.faults.add(text);
        }
    }
}
