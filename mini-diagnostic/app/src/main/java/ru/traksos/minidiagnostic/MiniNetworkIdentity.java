package ru.traksos.minidiagnostic;

import java.nio.charset.StandardCharsets;

/**
 * Strict subset of already reassembled identification messages.
 * Keep channel, source address and ignition session outside this stateless reader.
 * No raw CAN, USB framing, J1939 TP, J1587 checksum or section assembly here.
 * Dedicated serial, unit, VIN and NAME identity number fields are omitted.
 * Do not publish location or vendor-defined software strings in the report.
 */
public final class MiniNetworkIdentity {
    private MiniNetworkIdentity() {}
    public static final class Seen {
        public final String protocol,kind;
        public final int source,subject;
        public final String[] fields;
        private Seen(String protocol,int source,int subject,String kind,String... fields) {
            this.protocol=protocol;this.source=source;this.subject=subject;
            this.kind=kind;this.fields=fields.clone();
        }
    }
    private static String ascii(byte[] b,int offset) {
        if(offset<0 || offset>=b.length)return null;
        for(int i=offset;i<b.length;i++) if((b[i]&255)<32 || (b[i]&255)>126)return null;
        return new String(b,offset,b.length-offset,StandardCharsets.US_ASCII);
    }
    private static String[] split(byte[] b,int offset,int expected) {
        String value=ascii(b,offset);
        if(value==null || !value.endsWith("*") || expected<1)return null;
        String[] parts=value.substring(0,value.length()-1).split("\\*",-1);
        if(parts.length!=expected)return null;
        for(int i=0;i<parts.length;i++){
            if(parts[i].length()>200)return null;
            parts[i]=parts[i].trim();
        }
        return parts;
    }
    private static boolean empty(String... parts) {
        for(String p:parts)if(!p.isEmpty())return false;
        return true;
    }
    public static Seen j1939(int sa,int pgn,byte[] payload) {
        if(sa<0||sa>253||payload==null||payload.length==0||payload.length>1785)return null;
        byte[] b=payload.clone();
        String[] p;
        switch(pgn) {
            case 60928:
                if(b.length!=8)return null;
                boolean zeros=true,ones=true;
                for(byte v:b){zeros&=v==0;ones&=v==-1;}
                if(zeros||ones||(b[6]&1)!=0)return null;
                int maker=((b[2]&255)>>>5)|((b[3]&255)<<3);
                return new Seen("J1939",sa,sa,"NAME",Integer.toString(maker),Integer.toString(b[5]&255));
            case 64965:
                p=split(b,0,5);
                if(p==null||empty(p[0],p[2],p[3],p[4]))return null;
                return new Seen("J1939",sa,sa,"ECUID",p[0],p[2],p[3],p[4]);
            case 65242:
                if((b[0]&255)>32)return null;
                p=split(b,1,b[0]&255);
                if(p==null||empty(p))return null;
                return new Seen("J1939",sa,sa,"SOFT",p);
            case 65259:
                p=split(b,0,4);
                // The optional fifth field does not change make/model.
                if(p==null)p=split(b,0,5);
                if(p==null||p[0].length()>5||empty(p[0],p[1]))return null;
                return new Seen("J1939",sa,sa,"CI",p[0],p[1]);
            case 65260:
                String vin=ascii(b,0);
                if(vin==null||!vin.matches("[A-HJ-NPR-Z0-9]{17}\\*?")||vin.startsWith("00000000000000000"))return null;
                return new Seen("J1939",sa,sa,"VIN_PRESENT");
            default:return null;
        }
    }
    /** Data begins at PID 243 and includes the count byte. No checksum or MID envelope. */
    public static Seen j1587Component(int mid,byte[] data) {
        if(mid<128||mid>255||data==null||data.length<6||data.length>257)return null;
        byte[] b=data.clone();
        if((b[0]&255)!=243 || (b[1]&255)!=b.length-2 || (b[2]&255)<128)return null;
        String value=ascii(b,3);
        if(value==null)return null;
        String[] p=value.split("\\*",-1);
        // J1587 FEB2002 A.243. Allow a trimmed VMRS make code, at most
        // five characters. The model and serial both follow delimiters.
        if(p.length!=3||p[0].length()>5||empty(p[0].trim(),p[1].trim()))return null;
        return new Seen("J1587",mid,b[2]&255,"COMPONENT",p[0].trim(),p[1].trim());
    }
}
