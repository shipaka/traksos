package ru.traksos.minidiagnostic;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/** Offline CDP+ transcript. Single ordered channel per instance, no transport.
 * Supply one fully paired ASCII command / decimal reply per call.
 * On loss of association discard the session and retain earlier results separately.
 * D4 outside V498 is a candidate layout only. No fault-clear operations.
 */
public final class VolvoJ1708 {
    public enum Phase { OPEN, SET_T, SET_R, ID, STATUS, BASIC, DETAILS, CLOSED, STOPPED }
    private static final int[] MIDS={128,130,136,140,141,142,144,146,150,163,166,171,179,184,185,203,
        204,206,214,216,219,220,222,223,231,232,233,234,238,248,249,250};
    public static final class Fault {
        public final int number, fmi, count, rawFlag;
        public final boolean inactive, d4;
        public final String kind, asciiCommand, extraCommand;
        private final int low, code;
        private byte[] ascii, detail;
        private Fault(String address, boolean privateTable, int b, int flag, int occurrences) {
            d4=privateTable; rawFlag=flag; code=b; low=flag&63;
            number=b+((flag&32)==0 ? 256:0);
            kind=(d4?"P":"")+((flag&16)==0?"PID":"SID");
            count=occurrences; fmi=flag&15; inactive=(flag&64)!=0;
            asciiCommand=d4? null : "*608F_"+hex(b)+"_"+hex(low);
            extraCommand=(d4?"*608P00_06_D4_C3_03_"+address+"_":"*608F_")
                +hex(b)+"_"+hex(192|low)+(d4?"_$AC_04_C4":"");
        }
        public boolean matchesRecordedEbsForm(int mid) {
            return d4 && mid==136 && rawFlag==249 && (number==200||number==202||number==208);
        }
        public byte[] asciiData() { return ascii==null?null:ascii.clone(); }
        public byte[] extraData() { return detail==null?null:detail.clone(); }
        @Override public String toString() {
            return (d4?"D4? ":"")+kind+" "+number+" FMI "+fmi+(inactive?" inactive":" active")
                +(count<0?"":" x"+count)+(ascii==null?"":" ASCII")+(detail==null?"":" EXTRA");
        }
    }
    private final String addr;
    public final int mid;
    private final boolean standard;
    private Phase phase=Phase.OPEN;
    private String basic="NOT_READ", extended="NOT_READ", last="WAIT";
    private final List<Fault> codes=new ArrayList<>();
    private boolean triedD4;
    /** A separate user-selected read of PID 194 without a positive identity.
     * The MID refers to the request only. No extended requests in this mode. */
    void basicWithoutIdentity() {
        if(standard||phase!=Phase.ID)throw new IllegalStateException("Unexpected phase");
        phase=Phase.BASIC;
    }
    private static String hex(int x) { return String.format(Locale.ROOT,"%02X",x); }
    public VolvoJ1708(int target) { this(target,false); }
    VolvoJ1708(int target,boolean standard) {
        this.standard=standard;
        boolean allowed=false;
        if(standard) {
            for(Routes15.Path p:Routes15.SAE) if(target==p.mid) allowed=true;
        } else {
            for(int i:MIDS) if(target==i) allowed=true;
        }
        if(!allowed)throw new IllegalArgumentException("Unknown MID");
        mid=target; addr=hex(target);
    }
    public String basicState(){return basic;}
    public String extensionState(){return extended;}
    public Phase phase(){return phase;}
    public String last(){return last;}
    public List<Fault> faults(){return Collections.unmodifiableList(codes);}
    public String expectedInit() {
        switch(phase) {
            case OPEN:return "*66F_"+addr;
            case SET_T:return "*605T215";
            case SET_R:return "*605R03";
            case ID:return "*608_00_F3";
            case STATUS:return "*203";
            case BASIC:return "*608_00_C2";
            default:return null;
        }
    }
    private static void need(boolean ok) {
        if(!ok) throw new IllegalArgumentException("Malformed or out of sequence");
    }
    private static int[] values(String line) {
        String[] parts=line.split("[ \\t]+");
        need(parts.length>0&&parts.length<260);
        int[] a=new int[parts.length];
        for(int i=0;i<parts.length;i++){
            need(parts[i].matches("[0-9]{1,3}"));
            a[i]=Integer.parseInt(parts[i]); need(a[i]<=255);
        }
        return a;
    }
    private int table(int[] r,boolean d4) {
        int i=d4?6:2;
        if(d4)need(r.length>=6&&r[0]==254&&r[1]==172&&r[2]==r.length-3&&
                 r[3]==212&&r[4]==194&&r[5]==r.length-6);
        else need(r.length>=2&&r[0]==194&&r[1]==r.length-2);
        List<Fault> add=new ArrayList<>();
        Set<Integer> ids=new HashSet<>();
        while(i<r.length) {
            need(i+2<=r.length);
            int b=r[i++],flag=r[i++], count=-1;
            if((flag&128)!=0) { need(i<r.length); count=r[i++]; }
            // J1587 page 2 is specified only for PID. No inferred page for D4.
            if((flag&32)==0)need(!d4&&(flag&16)==0);
            need(ids.add((b<<6)|(flag&63)));
            add.add(new Fault(addr,d4,b,flag,count));
        }
        codes.addAll(add);
        return add.size();
    }
    private String detail(String cmd,int[] r) {
        for(Fault f:codes) {
            boolean text=cmd.equals(f.asciiCommand);
            if(!text&&!cmd.equals(f.extraCommand))continue;
            need(text?f.ascii==null:f.detail==null);
            if(r.length==1&&r[0]==255)return "DETAIL_TIMEOUT";
            if(f.d4){
                need(r.length>=9&&r[0]==254&&r[1]==r.length-2&&r[2]==172&&r[3]==r.length-4
                    &&r[4]==212&&r[5]==196&&r[6]==r.length-7);
            } else need(r.length>=4&&r[0]==196&&r[1]==r.length-2);
            int i=f.d4?7:2;
            need(r[i++]==f.code&&r[i++]==(text?f.low:f.low|192));
            if(i==r.length)return "DETAIL_UNAVAILABLE";
            if(!text) {
                need(r.length-i>=5);
                for(int j=0;j<5;j++) {
                    if(f.d4)need(r[i+j]=="VOLVO".charAt(j));
                    else need(r[i+j]>=32&&r[i+j]<=126);
                }
            }
            byte[] data=new byte[r.length-i];
            for(int j=0;j<data.length;j++) {
                if(text)need(r[i+j]<128);
                data[j]=(byte)r[i+j];
            }
            if(text)f.ascii=data;else f.detail=data;
            return text?"DESCRIPTION":"EXTRA";
        }
        return stop("UNPAIRED");
    }
    private String stop(String why){phase=Phase.STOPPED;return why;}
    public String accept(String tx,String rx){
        try { last=pair(tx,rx); }
        catch(IllegalArgumentException ex) { last=stop("REJECTED"); }
        return last;
    }
    private String pair(String tx,String rx) {
        need(phase!=Phase.CLOSED&&phase!=Phase.STOPPED);
        need(tx!=null&&tx.length()<120&&rx!=null&&rx.length()<1500);
        tx=tx.trim();rx=rx.trim();
        if(rx.startsWith("*"))rx=rx.substring(1);
        if(phase==Phase.DETAILS&&tx.equals("*607")) {
            need(rx.equals("1"));phase=Phase.CLOSED;return "CLOSED";
        }
        if(phase!=Phase.DETAILS)need(tx.equals(expectedInit()));
        switch(phase) {
            case OPEN:
                if(rx.equals("Wrong cable!"))return stop("WRONG_CABLE");
                need(rx.equals("1"));phase=Phase.SET_T;return "OPEN";
            case SET_T:need(rx.equals("215"));phase=Phase.SET_R;return "T_OK";
            case SET_R:need(rx.equals("3"));phase=Phase.ID;return "R_OK";
            case ID:
                if(rx.equals("255"))return stop("ID_TIMEOUT");
                int[] id=values(rx);
                need(id.length>=4&&id[0]==243&&id[1]==id.length-2&&id[2]==mid);
                if(standard){
                    // J1587 A.243: a matching MID and a non-blank component,
                    // not just the requested address or an all-padding reply.
                    boolean hasComponent=false;
                    for(int i=3;i<id.length;i++) {
                        need(id[i]>=32&&id[i]<127);
                        if(id[i]!=32&&id[i]!=42)hasComponent=true;
                    }
                    need(hasComponent);
                }
                phase=Phase.STATUS;return "ID_MATCH";
            case STATUS:need(rx.matches("1([ \\t]+[0-9]{1,5})?"));phase=Phase.BASIC;return "READY";
            case BASIC:
                if(rx.equals("255")){basic="TIMEOUT";return stop("C2_TIMEOUT");}
                basic=table(values(rx),false)==0?"EMPTY_194":"CODES";
                phase=Phase.DETAILS;return basic;
            case DETAILS:
                need(!standard);
                if(tx.equals("*608C00_04_D4_80_C2_"+addr+"_$AC_04_C2")){
                    need(!triedD4);triedD4=true;
                    extended=rx.equals("255")?"TIMEOUT":(table(values(rx),true)==0?"EMPTY_D4":"CODES_D4");
                    return extended;
                }
                if(mid==136&&triedD4&&tx.equals("*608C00_04_D4_80_C2_88_$7F_04_C2"))
                    return rx.equals("255")?"ALT_TIMEOUT":stop("ALT_UNSUPPORTED");
                return detail(tx,values(rx));
            default: return stop("ORDER");
        }
    }
}
