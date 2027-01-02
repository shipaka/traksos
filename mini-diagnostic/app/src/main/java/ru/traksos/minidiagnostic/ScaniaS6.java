package ru.traksos.minidiagnostic;

import java.util.*;
import java.nio.charset.StandardCharsets;

/** Recorded Scania 2011 network. Identity labels never gate other addresses. No arbitrary commands. */
final class ScaniaS6 {
    interface Link { String ask(String command); }
    interface Sink { void result(String id,String title,List<String> codes,boolean identified); }
    // First seven from USB. Remaining unique Scania SIM 1 full response IDs
    // use exactly 18DAFAxx / 6A_1_250. No short ID, 1CDA, other speed or wildcard-only row.
    private static final String[] ADDR={"00","0B","17","2F","30","1E","27",
        "03","10","19","1D","21","28","2A","2C","2E","44","45","64","04","01",
        "DC","E6","E8","F0","F3","FB"};
    // A separate operator-selected group. Exact destinations from the 250 kbit/s trace,
    // never a prefix length, user-supplied list or a substitute for an individual address.
    static final List<String> PGR_SEVEN = Collections.unmodifiableList(
        Arrays.asList("00","0B","17","2F","30","1E","27"));
    // Retain the original 27-address ordering for offline replay of existing journals.
    // 21 belongs to the BCS bus menu. A truck must never send an opening for it.
    enum Pass { TRUCK, SEVEN, EIGHT, DIRECT, ARCHIVE }
    private static final List<String> EIGHT=Collections.unmodifiableList(Arrays.asList("00","0B","17","2F","30","1E","27","19"));
    static List<String> trucks(){
        List<String> result=new ArrayList<>(addresses());
        result.remove("21");
        return Collections.unmodifiableList(result);
    }
    static boolean directAllowed(String id){
        return EIGHT.contains(id) || "03".equals(id) || "10".equals(id) || "DC".equals(id);
    }
    static List<String> targets(String only, Pass pass){
        if(pass==null || (only!=null && !acceptsAddress(only)))
            throw new IllegalArgumentException("UNKNOWN_ADDRESS");
        if(pass==Pass.ARCHIVE)return only==null?addresses():Collections.singletonList(only);
        if(pass==Pass.SEVEN && only==null)return PGR_SEVEN;
        if(pass==Pass.EIGHT && only==null)return EIGHT;
        if(pass==Pass.TRUCK && only==null)return trucks();
        if(only!=null && ((pass==Pass.TRUCK && trucks().contains(only)) ||
                        (pass==Pass.DIRECT && directAllowed(only))))return Collections.singletonList(only);
        throw new IllegalArgumentException("INVALID_SCANIA_PASS");
    }
    static int routeCount(){return ADDR.length;}
    // Exact overlap of the two names in the catalog. A short name does not
    // identify an engine, an emissions class or a later-generation vehicle.
    private static final Set<String> SERIES=new HashSet<>(Arrays.asList(
        "G","P","R","G Series","R Series","PGR","P.g.r-Serien",
        "G230","G250","G270","G310","G380","G470","P470","R280"));
    private static final Set<String> EARLY_MODELS=new HashSet<>(Arrays.asList(
        "G250","G280","G320","G340","G360","G370","G410","G440","G450","G480","G490",
        "P250","P280","P320","P340","P360","P370","P410","P450",
        "R370","R410","R440","R450","R480","R490","R520","R580","R730"));

    // Napro PC Truck, Scania EMS S6 and ELC3, intersected with the P/G/R 2009–2016 reader.
    // https://www.napro.com.br/down/scan/lista_pc_truck.pdf#page=94
    // JALTEST INFO C10-T3 (11 Nov 2010), pp. 119–139, gives engine tags and S6 diagrams.
    // Where only this edition lists the application, use 2010 as a single picker year.
    // https://www.technosouz.ru/upload/iblock/f25/f252e4263599539a58e201dce4ae941a.pdf#page=127
    // These are engine/application filters. The CDP+ openings and 250 kbit/s service
    // network come from the existing PGR trace. Neither source supplies extra CAN IDs.
    private static final class Application {
        final int from,to;
        final String engine;
        Application(int from,int to,String engine){
            this.from=from;
            this.to=to;
            this.engine=engine;
        }
    }
    private static final Map<String,Application> DOCUMENTED=applications();
    private static Map<String,Application> applications(){
        Map<String,Application> entries=new HashMap<>();
        entries.put("P230",new Application(2009,2012,"DC9 13, 16, 30 или 35"));
        entries.put("P270",new Application(2009,2012,"DC9 12 или 17"));
        entries.put("P310",new Application(2009,2016,"DC9 11 или 18"));
        entries.put("R380",new Application(2009,2012,"DC11 09 или DC12 13, 17 или 18"));
        entries.put("R470",new Application(2009,2012,"DT12 06"));
        for(String model:Arrays.asList("G420","P420","R420"))
            entries.put(model,new Application(2009,2012,"DC12 14, DC12 15 или DT12 12"));
        entries.put("R500",new Application(2009,2012,"DC16 04, 06, 09 или 19"));
        // Scania Brasil, G400/R400 P7. Exclude XPI/S7 vehicles of the same rating.
        // https://www.scania.com/content/dam/scanianoe/market/br/pdfs/especifica%C3%A7%C3%B5es/g/131_G400_LA6X2_R885_tcm253-428773.pdf
        // https://www.scania.com/content/dam/scanianoe/market/br/pdfs/especifica%C3%A7%C3%B5es/r/131_R400_LA4X2_com_3eixo_RP835_tcm253-433682.pdf
        for(String model:Arrays.asList("G400","R400"))
            entries.put(model,new Application(2012,2016,"DC13 113 PDE. Для XPI этот вариант не подходит"));
        entries.put("P380",new Application(2010,2010,"DC11 09 или DC12 13, 17 или 18"));
        entries.put("R230",new Application(2010,2010,"DC9 13 или 16"));
        entries.put("R270",new Application(2010,2010,"DC9 12 или 17"));
        entries.put("R310",new Application(2010,2010,"DC9 11 или 18"));
        // Exact P/G/R applications only. See MiniChassisApplications.sources.
        entries.put("G400B",new Application(2012,2016,"DC13 113 PDE, Бразилия P7"));
        entries.put("P360B",new Application(2012,2016,"DC13 114 PDE, Бразилия P7"));
        entries.put("P400",new Application(2013,2014,"DC13 113 PDE. Не для DC13 05 XPI"));
        entries.put("P440",new Application(2012,2016,"DC13 112 PDE Евро-5/P7 с 02.2012"));
        entries.put("P480",new Application(2013,2013,"DC13 111 PDE. Не для DC13 07"));
        entries.put("R380LB",new Application(2009,2009,"DC12 13 L01, LB6x2*4 MNB"));
        entries.put("R500L",new Application(2011,2012,"DC16 19 L01, LB6x2*4 MNB или LB6x2HNB"));
        entries.put("G400LB6X2",new Application(2013,2013,"DC13 120 L01 PDE EEV, LB6x2*4 MNB. Исключить XPI"));
        entries.put("R620A",new Application(2010,2010,"A4x2, DC16 17, Евро-5"));
        entries.put("R620",new Application(2010,2010,"DC16 08 или 17"));
        return Collections.unmodifiableMap(entries);
    }
    static boolean documentedModel(String model,int year){
        Application app=DOCUMENTED.get(model);
        return app!=null && year>=app.from && year<=app.to;
    }
    // Exact early P/G/R applications. These are not assertions of an EMS S6.
    private static String earlyVariant(String model,int year) {
        if ("480".equals(model) && year==2012)
            return "Только R480 6×2/4 Topline CR19T, DC13 110 XPI Евро-6.";
        if ("490".equals(model) && year==2014)
            return "Только R490 LA4×2MNA DC13 Евро-6, EGR/SCR.";
        if ("R580LA6X2".equals(model) && year==2015)
            return "Только R580 LA6×2 HNB, 16,35 л, 427 кВт, Евро-6.";
        return "";
    }
    static String equipment(String model,int year){
        String exact=earlyVariant(model,year);
        if (!exact.isEmpty())return exact;
        return documentedModel(model,year) ? "Только EMS S6 с "+DOCUMENTED.get(model).engine+"." : "";
    }
    static boolean supports(String make,String model,int year){
        if(!"Scania".equals(make) || model==null || year<2009 || year>2016)return false;
        if(SERIES.contains(model) || documentedModel(model,year) || !earlyVariant(model,year).isEmpty())return true;
        if(year<2012)return false;
        String suffix=" Euro 6 до 2017";
        String base=model.endsWith(suffix)?model.substring(0,model.length()-suffix.length()):model;
        return EARLY_MODELS.contains(base);
    }
    // 8hdscavis_1, SIM 2. Same VIS target, alternate CAN priority. The
    // 250 kbit/s transport suffix is taken from the recorded 18DA session.
    static final String VIS_RESERVE="*66A_1_250_1CDA1EFA_1CDAFA1E_000_0";
    static String openingForAddress(String address){
        int index=addresses().indexOf(address);
        if(index<0)throw new IllegalArgumentException("UNKNOWN_ADDRESS");
        return opening(index);
    }
    private static String opening(int index){
        String address=ADDR[index];
        return "*66A_1_250_18DA"+address+"FA_18DAFA"+address+"_000_0";
    }
    private static final String[] TITLE={"Двигатель EMS S6","Тормоза EBS","Приборы","Задняя подвеска","Обработка воздуха APS","Видимость","Координатор COO"};
    private static final String[] MARKER={"EMS S6","Knorr-Bremse","ICL ICL2","WABCO","APS","Hella","Scania CV AB"};
    private static final int[] OFFSET={121,34,66,18,153,24,52};
    static byte[] payload(String s,String prefix){
        if(s==null||!s.startsWith(prefix)||s.length()>4096)return null;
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
        if(b[0]==0 && !"*87 0".equals(reply))return null;
        List<String> out=new ArrayList<>();
        for(int i=1;i<b.length;i+=10)out.add("Код "+((b[i]&255)*256+(b[i+1]&255)));
        return out;
    }
    static boolean match(int index,String reply){
        byte[] b=payload(reply,"*90 128 ");
        return index>=0 && index<MARKER.length && b!=null && new String(b,StandardCharsets.ISO_8859_1).startsWith(MARKER[index],OFFSET[index]);
    }
    static boolean hasIdentity(String reply){
        byte[] b=payload(reply,"*90 128 ");
        if(b==null || b.length<4)return false;
        for(byte v:b)if(v!=0 && v!=(byte)255 && v!=32)return true;
        return false;
    }
    // Display labels only. The command comes from this scan's allowlist and the
    // reply from the current address. Never copy untrusted identity text to UI.
    static final String ACC1_TITLE="Климат ACC · ACC1";
    static final class Profile {
        final String title;
        final String tag;
        private Profile(String title,String tag){this.title=title;this.tag=tag;}
    }
    static Profile recordedProfile(String address,String reply){
        int i=addresses().indexOf(address);
        if(i<0 || !hasIdentity(reply))return null;
        MiniEcuIdentity.Result id=MiniEcuIdentity.check("SC",opening(i),"*608_1A_80",reply);
        if(id.status!=MiniEcuIdentity.Status.SIGNATURE)return null;
        if("ACC1".equals(id.tag)){
            // V11: the final digit is immediately followed by a binary field.
            // Do not mistake a longer identifier such as ACC10 for ACC1.
            byte[] raw=payload(reply,"*90 128 ");
            return ScaniaRecordedIdentity.acc(address,reply) && raw[101]==0x10 ?
                    new Profile(ACC1_TITLE,id.tag) : null;
        }
        if(i>=TITLE.length || !match(i,reply))return null;
        // Retain the additional part/model checks in the field fingerprints.
        String title=ScaniaRecordedIdentity.label(address,reply,TITLE[i]);
        return TITLE[i].equals(title) ? null : new Profile(title,id.tag);
    }
    private static void expect(String actual,String expected){
        if(!expected.equals(actual))throw new IllegalStateException("UNEXPECTED_REPLY");
    }
    static String outcome(String id,List<String> codes,boolean identified){
        return "S6_"+id+"_"+(!identified?"ID_UNCONFIRMED":codes==null?"DTC_UNREAD":
                codes.isEmpty()?"ZERO_DTC":"DTC_COUNT_"+codes.size());
    }
    // Bound to one connection. The serial is metadata, never a vehicle selector.
    static final class AdapterIdentity {
        private String serial;
        boolean accepts(String reply){
            if(reply==null || !reply.matches("\\*(?:[01] )?[0-9]{1,12}"))return false;
            String value=reply.substring(Math.max(1,reply.indexOf(' ')+1));
            if(value.matches("0+") || value.equals("255"))return false;
            if(serial==null)serial=value;
            return serial.equals(value);
        }
    }
    static boolean acceptsAddress(String address){return Arrays.asList(ADDR).contains(address);}
    static List<String> addresses(){return Collections.unmodifiableList(Arrays.asList(ADDR));}
    static String candidateTitle(String address){
        int i=addresses().indexOf(address);
        if(i<0)throw new IllegalArgumentException("UNKNOWN_ADDRESS");
        if(i<TITLE.length)return TITLE[i]+" · "+address;
        // Only a picker hint from 6A_1_250, SIM 1, full 18DAFAxx IDs.
        // Never use the hint as a decoded identity or a selector of commands.
        String hint;
        switch(address){
            case "03": hint="Коробка GMS OPC4 / OPC5"; break;
            case "10": hint="Замедлитель GMS RET"; break;
            case "19": hint="Климат ACC"; break;
            case "1D": hint="LAS / LAS2"; break;
            case "21": hint="BCS"; break;
            case "28": hint="AHS CTS"; break;
            case "2A": hint="DIS2"; break;
            case "2C": hint="AUSM1"; break;
            case "2E": hint="BWS"; break;
            case "44": hint="AHS ATA"; break;
            case "45": hint="AHS WTA"; break;
            case "64": hint="CSS"; break;
            case "04": hint="Полный привод AWD"; break;
            case "01": hint="OCS Euro 6"; break;
            case "DC": hint="Коробка GMS TMS"; break;
            case "E6": hint="BWE BCI"; break;
            case "E8": hint="FLC"; break;
            case "F0": hint="MGU"; break;
            case "F3": hint="BMU5"; break;
            case "FB": hint="RTI"; break;
            default: throw new IllegalArgumentException("UNKNOWN_ADDRESS");
        }
        return "По каталогу · "+hint+" · "+address;
    }
    static void scan(Link link,Sink sink){scan(null,link,sink);}
    interface Progress {
        void starting(String address);
        void closed(String address);
        default void identified(String address,Profile profile) {}
        // Forward only exact no-data marker, never an identity payload.
        default void noData(String address) {}
        default boolean tryVisReserve(){return false;}
    }
    static void scan(String only,Link link,Sink sink){scan(only,link,null,sink);}
    static void scan(String only,Link link,Progress progress,Sink sink){
        scanPass(only,Pass.ARCHIVE,link,progress,sink);
    }
    static void scanPass(String only,Pass pass,Link link,Progress progress,Sink sink){
        AdapterIdentity adapter=new AdapterIdentity();
        for(String addr:targets(only,pass)){
            int i=addresses().indexOf(addr);
            if(progress!=null)progress.starting(addr);
            String ready=CdpPreparation.run(link::ask,adapter);
            if(!"READY".equals(ready))throw new IllegalStateException("BUSY".equals(ready)?"NOT_IDLE":"UNEXPECTED_REPLY");
            String opened=link.ask(opening(i));
            if("*!".equals(opened)){
                sink.result(addr,"ЭБУ "+addr+" · отказ открытия",null,false);
                for(int n=0;n<2;n++)
                    if(!link.ask("*203").matches("\\*0 [0-9]{4}"))throw new IllegalStateException("NOT_IDLE");
                continue;
            }
            expect(opened,"*256");
            if(pass==Pass.DIRECT){
                // Explicit single-address read. Never reached as an automatic fallback.
                // No ECU identity is inferred, including when a valid list is returned.
                List<String> raw=null;
                boolean active=link.ask("*203").matches("\\*1 [0-9]{4}");
                if(active){
                    String reply=link.ask("*608_17_FF_FF");
                    if("*255".equals(reply) && progress!=null)progress.noData(addr);
                    raw=decode(reply);
                }
                sink.result(addr,"ЭБУ "+addr+" · без идентификации",raw,raw!=null);
                expect(link.ask("*607"),"*1");
                if(!active)throw new IllegalStateException("UNEXPECTED_REPLY");
                if(progress!=null)progress.closed(addr);
                continue;
            }
            String first=link.ask("*608_1A_80");
            boolean visReserve="1E".equals(addr) && pass==Pass.TRUCK && "*255".equals(first)
                && progress!=null && progress.tryVisReserve();
            if(visReserve){
                expect(link.ask("*607"),"*1");
                // The first command of preparation checks that the CDP is idle.
                // Both serial checks must match the adapter on the original route.
                String reserveReady=CdpPreparation.run(link::ask,adapter);
                if(!"READY".equals(reserveReady))throw new IllegalStateException("BUSY".equals(reserveReady)?"NOT_IDLE":"UNEXPECTED_REPLY");
                String second=link.ask(VIS_RESERVE);
                if("*!".equals(second)){
                    sink.result(addr,"ЭБУ "+addr+" · отказ открытия",null,false);
                    for(int n=0;n<2;n++)if(!KnorrRead.idle(link::ask))throw new IllegalStateException("NOT_IDLE");
                    continue;
                }
                expect(second,"*256");
                first=link.ask("*608_1A_80");
            }
            if("*255".equals(first) && progress!=null)progress.noData(addr);
            boolean identified=hasIdentity(first);
            boolean known=identified && match(i,first);
            Profile profile=identified ? recordedProfile(addr,first) : null;
            if(identified && progress!=null)progress.identified(addr,profile);
            boolean valid=identified;
            // Last identified session before DTC read; earlier probes not replayed.
            int repeat=i<TITLE.length ? new int[]{3,3,1,1,1,4,1}[i] : 1;
            for(int n=1;n<repeat && valid;n++)
                valid=first.equals(link.ask("*608_1A_80"));
            if(valid && known && addr.equals("30")){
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
            List<String> codes=null;
            if(valid){
                String response=link.ask("*608_17_FF_FF");
                if("*255".equals(response) && progress!=null)progress.noData(addr);
                codes=decode(response);
            }
            String label=known ? TITLE[i] : "ЭБУ "+addr+(identified?" · другая версия":" · нет идентификации");
            if(profile!=null && valid) label=profile.title;
            else if(known && valid) label=ScaniaRecordedIdentity.label(addr,first,label);
            else if(valid && ScaniaRecordedIdentity.acc(addr,first)) label="Климат ACC";
            sink.result(addr,label,codes,identified);
            expect(link.ask("*607"),"*1");
            if(visReserve && !KnorrRead.idle(link::ask))throw new IllegalStateException("NOT_IDLE");
            if(progress!=null)progress.closed(addr);
        }
    }
}
