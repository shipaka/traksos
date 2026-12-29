package ru.traksos.minidiagnostic;

import java.util.List;

/** Only the captured 66C / ISO 7638 variant. No unlock, write, clear or pin search. */
final class KnorrRead {
    interface Live {
        void pause(int millis,boolean identifying);
        void row(int index,int value);
        default void identity(String hex){}
    }
    interface Link { String ask(String command); }
    private static final String OPEN="*66C_6E_125_0_4F0_4F1";
    private static final String ID="*608_22_00_00";
    private static final String CLOSE="*607_82";
    static List<String> searchCommands(){
        return java.util.Arrays.asList(OPEN,"*605_P_FF","*605_E_FA",
            "*605_K_100_4F0_FA_3E_FF_FF_FF_FF_FF_FF","*606_T",ID,"*608_10_01",
            listCommand(1),listCommand(2),listCommand(3),listCommand(4),listCommand(5),listCommand(6));
    }
    private static String listCommand(int n){
        if(n<1 || n>6)throw new IllegalArgumentException();
        return "*606_1_A1_0"+n;
    }
    private static String setup(Link link){
        if(!"*2".equals(link.ask(OPEN)))return "SETUP_UNCONFIRMED";
        boolean ready="*255".equals(link.ask("*605_P_FF")) &&
            "*250".equals(link.ask("*605_E_FA")) &&
            "*100".equals(link.ask("*605_K_100_4F0_FA_3E_FF_FF_FF_FF_FF_FF")) &&
            "*2".equals(link.ask("*606_T"));
        if(ready)return "READY";
        // A complete reply rejected a setting after a confirmed opening.
        // Release just that channel. No further commands on I/O failure.
        return "*1".equals(link.ask(CLOSE)) ? "SETUP_UNCONFIRMED" : "CLOSE_UNCONFIRMED";
    }
    static boolean idle(Link link){return link.ask("*203").matches("\\*0 [0-9]{4}");}
    // A compatible envelope is a candidate only. Do not assign a model from its suffix.
    static boolean candidate(String reply){
        byte[] suffix=ScaniaS6.payload(reply,"*98 0 0 9 2 ");
        return suffix!=null && suffix.length==2 && (suffix[0]&255)!=255 && (suffix[1]&255)!=255
                && (suffix[0]!=0 || suffix[1]!=0);
    }
    static String read(Link link,List<Integer> values){
        return read(link,values,()->{});
    }
    static String read(Link link,List<Integer> values,Runnable variant){
        return read(link,values,variant,null);
    }
    static String read(Link link,List<Integer> values,Runnable variant,Live live){
        return read(link,values,variant,live,false);
    }
    static String read(Link link,List<Integer> values,Runnable variant,Live live,boolean identityOnly){
        if(!values.isEmpty())throw new IllegalArgumentException();
        String ready=TrailerIso7638.prepare(link);
        if(!"READY".equals(ready))return ready;
        ready=setup(link);
        if(!"READY".equals(ready))return ready;
        // pricep1 USB frames 26866→27248 (3048.666 ms) and 27580→27664
        // (651.302 ms). Observed pacing only, not a protocol minimum.
        if(live!=null)live.pause(3049,true);
        String id=link.ask(ID);
        if(!"*1".equals(link.ask(CLOSE)))return "CLOSE_UNCONFIRMED";
        if(!candidate(id))return "ID_UNKNOWN";
        MiniEcuIdentity.Result observed=MiniEcuIdentity.check("KN",OPEN,ID,id);
        boolean exact=observed.status==MiniEcuIdentity.Status.SIGNATURE;
        if(live!=null){
            byte[] data=ScaniaS6.payload(id,"*98 0 0 ");
            live.identity(exact ? observed.tag :
                String.format(java.util.Locale.ROOT,"%02X %02X %02X %02X",data[0],data[1],data[2],data[3]));
        }
        if(!exact)variant.run();
        if(!idle(link))return "BUSY";
        if(live!=null)live.pause(652,false);
        if(!idle(link))return "BUSY";
        if(identityOnly)return "IDENTIFIED";
        ready=setup(link);
        if(!"READY".equals(ready))return ready;
        String result="SESSION_REFUSED";
        if("*80 1 255 255 255 255 255".equals(link.ask("*608_10_01")) &&
           link.ask("*203").matches("\\*1 [0-9]{4}"))result=list(link,values,live);
        return "*1".equals(link.ask(CLOSE))?result:"CLOSE_UNCONFIRMED";
    }
    static String list(Link link,List<Integer> values){
        return list(link,values,null);
    }
    private static String list(Link link,List<Integer> values,Live live){
        for(int n=1;n<=6;n++){
            String s=link.ask(listCommand(n));
            if(s.equals("*225 255 255 255 255 255 255"))return n==1?"EMPTY_MARKER":"COMPLETE";
            if(s.startsWith("*127 161 51")||s.startsWith("*127 161 52"))return "ACCESS_DENIED";
            if(s.startsWith("*!")||s.startsWith("*127 "))return "REFUSED";
            byte[] b=ScaniaS6.payload(s,"*");
            if(b==null||b.length!=14||(b[0]&255)!=225||(b[1]&255)!=254||
               (b[6]&255)!=255||b[7]!=b[0]||b[8]!=n||b[2]!=b[9]||b[3]!=b[10]||
               (b[13]&255)!=255||b[5]!=0)return "UNKNOWN_FORMAT";
            values.add(b[4]&255);
            if(live!=null)live.row(n,b[4]&255);
        }
        return "PARTIAL";
    }
}
