package ru.traksos.minidiagnostic;

import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;

/**
 * Offline interpreter for complete CDP+ logical replies. Never opens a connection.
 * The caller must pass the selected bus, the exact opening and request of the SAME
 * confirmed session, and exactly one complete reply. No inference across reconnects.
 * A signature is evidence about the data, not permission to transmit or act.
 */
public final class MiniEcuIdentity {
    private MiniEcuIdentity() {}
    public enum Status { SIGNATURE, PART, PART_CONFLICT, ECHO_ONLY, NO_DATA, NEGATIVE,
                         UNKNOWN_PROFILE, UNRECOGNIZED, WRONG_ECHO, INVALID }
    public static final class Result {
        public final Status status;
        public final String tag;
        private Result(Status status,String tag){this.status=status;this.tag=tag;}
    }
    private static Result of(Status s){return new Result(s,"");}
    private static final Map<String,String> mb = new HashMap<>();
    private static final Map<String,String> fields = new HashMap<>();
    static {
        mb.put(key("*644_07_81_13_F2_3E","*608_83_13_F2_22_F1_86"),"0004463519");
        mb.put(key("*644_07_81_15_F2_3E","*608_83_15_F2_22_F1_86"),"0054463621");
        mb.put(key("*644_07_81_20_F2_3E","*608_83_20_F2_22_F1_86"),"0004463232");
        mb.put(key("*644_07_80_32_F2_02_3E_01","*608_80_32_F2_03_22_F1_86"),"0014461258");
        mb.put(key("*644_07_81_3D_F2_3E","*608_83_3D_F2_22_F1_86"),"0004462761");
        mb.put(key("*644_07_80_40_F2_01_3E","*608_80_40_F2_03_22_F1_86"),"0004461664");
        mb.put(key("*644_07_80_91_F2_02_3E_01","*608_80_91_F2_03_22_F1_86"),"0014462717");
        mb.put(key("*644_07_81_91_F2_3E","*608_83_91_F2_22_F1_86"),"0014462717");
        mb.put(key("*644_07_81_97_F2_3E","*608_83_97_F2_22_F1_86"),"9434460523");
        mb.put(key("*644_07_81_98_F2_3E","*608_83_98_F2_22_F1_86"),"0014461258");
        mb.put(key("*644_07_81_9D_F2_3E","*608_83_9D_F2_22_F1_86"),"0004469429");
        mb.put(key("*644_07_81_BA_F2_3E","*608_83_BA_F2_22_F1_86"),"0014461258");
        fields.put(key("9isuzu4hk1tc_1","*608_1A_9A"),"5A 9A");
        fields.put(key("9isuzusmoother_easyshift_1","*608_1A_9A"),"5A 9A");
        fields.put(key("9isuzu4hk1tc_1","*608_1A_90"),"5A 90");
        fields.put(key("9isuzusmoother_easyshift_1","*608_1A_90"),"5A 90");
        fields.put(key("9isuzu4hk1tc_1","*608_1A_C1"),"5A C1");
        fields.put(key("9isuzu4hk1tc_1","*608_1A_95"),"5A 95");
        fields.put(key("9isuzu4hk1tc_1","*608_1A_97"),"5A 97");
        fields.put(key("9isuzusmoother_1","*608_80_18_F1_02_1A_80"),"5A 80");
        fields.put(key("9hd_isuzu_abs_esc_1","*608_80_28_F1_02_1A_94"),"5A 94");
        fields.put(key("9hd_isuzu_abs_esc_1","*608_80_28_F1_02_1A_91"),"5A 91");
        fields.put(key("9hd_isuzu_abs_esc_1","*608_80_28_F1_02_1A_95"),"5A 95");
        fields.put(key("9hd_isuzu_abs_esc_1","*608_80_28_F1_02_1A_9A"),"5A 9A");
        fields.put(key("9hd_isuzu_abs_esc_1","*608_80_28_F1_02_1A_90"),"5A 90");
        fields.put(key("9hd_isuzu_abs_esc_1","*608_80_28_F1_02_1A_92"),"5A 92");
        fields.put(key("9hd_isuzu_abs_esc_1","*608_80_28_F1_02_1A_9B"),"5A 9B");
        fields.put(key("9hd_isuzu_abs_esc_1","*608_80_28_F1_02_1A_9C"),"5A 9C");
        fields.put(key("9hd_isuzu_srs_denso_nf_serie_1","*608_1A_82"),"5A 82");
        fields.put(key("9hd_isuzu_srs_denso_nf_serie_1","*608_1A_90"),"5A 90");
        fields.put(key("9hd_isuzu_camera_vat_1","*608_22_F1_88"),"62 F1 88");
        fields.put(key("9hd_isuzu_camera_vat_1","*608_22_F1_89"),"62 F1 89");
        fields.put(key("9hd_isuzu_vat_ldws_1","*608_22_F1_89"),"62 F1 89");
        fields.put(key("9hd_isuzu_camera_vat_1","*608_22_F1_90"),"62 F1 90");
        fields.put(key("9hd_isuzu_vat_ldws_1","*608_22_F1_90"),"62 F1 90");
        fields.put(key("9hd_isuzu_camera_vat_1","*608_22_F1_97"),"62 F1 97");
        fields.put(key("9hd_isuzu_camera_vat_1","*608_22_F1_9A"),"62 F1 9A");
        fields.put(key("9hd_isuzu_camera_vat_1","*608_22_F1_D0"),"62 F1 D0");
        fields.put(key("9hd_isuzu_camera_vat_1","*608_22_F1_D1"),"62 F1 D1");
        fields.put(key("9hd_isuzu_camera_vat_1","*608_22_F1_D2"),"62 F1 D2");
        fields.put(key("9hd_isuzu_vat_ldws_1","*608_22_F1_88"),"62 F1 88");
        fields.put(key("9hd_isuzu_vat_ldws_1","*608_22_F1_95"),"62 F1 95");
        fields.put(key("9hd_isuzu_vat_ldws_1","*608_22_F1_97"),"62 F1 97");
    }
    private static String key(String a,String b){return a+"\n"+b;}
    private static byte[] decimal(String s){
        if(s==null || s.length()<2 || s.length()>8192 || s.charAt(0)!='*')return null;
        if(s.endsWith("\r"))s=s.substring(0,s.length()-1);
        String[] parts=s.substring(1).split(" ",-1);
        if(parts.length>2048)return null;
        byte[] out=new byte[parts.length];
        for(int i=0;i<parts.length;i++){
            String tok=parts[i];
            if(tok.length()==0||tok.length()>3)return null;
            int value=0;
            for(int j=0;j<tok.length();j++){
                char c=tok.charAt(j);
                if(c<'0'||c>'9')return null;
                value=value*10+c-'0';
            }
            if(value>255)return null;
            out[i]=(byte)value;
        }
        return out;
    }
    private static boolean starts(byte[] p,int offset,String tag){
        if(offset<0||p.length<offset+tag.length())return false;
        for(int i=0;i<tag.length();i++)if((p[i+offset]&255)!=tag.charAt(i))return false;
        return true;
    }
    private static boolean meaningful(byte[] p,int offset){
        for(int i=offset;i<p.length;i++) if(p[i]!=0 && p[i]!=-1 && p[i]!=32)return true;
        return false;
    }
    private static boolean plain(String s){
        return s!=null && s.length()<=256 && !s.contains("\r") && !s.contains("\n");
    }
    private static Status transport(String s){
        if(s==null||s.length()>8192)return Status.INVALID;
        if(s.endsWith("\r"))s=s.substring(0,s.length()-1);
        if(s.equals("*255")||s.equals("*!")||s.equals("*! 0x02")||s.equals("*No respons")
             ||s.equals("*Wrong cable!")||s.equals("*No answer to 5baud init!"))return Status.NO_DATA;
        return null;
    }
    private static Result echo(byte[] p,String expected){
        if(p==null)return of(Status.INVALID);
        String[] exp=expected.split(" ");
        if(p.length==3 && (p[0]&255)==127 && (p[1]&255)==Integer.parseInt(exp[0],16)-64)
            return of(Status.NEGATIVE);
        if(p.length<=exp.length)return of(Status.INVALID);
        for(int i=0;i<exp.length;i++)if((p[i]&255)!=Integer.parseInt(exp[i],16))return of(Status.WRONG_ECHO);
        return of(meaningful(p,exp.length) ? Status.ECHO_ONLY : Status.UNRECOGNIZED);
    }
    /** Verifies the echoed bytes only. No Isuzu profile or field value is inferred. */
    public static Result checkIsuzuField(String profile,String request,String reply){
        if(!plain(profile)||!plain(request))return of(Status.INVALID);
        String prefix=fields.get(key(profile,request));
        if(prefix==null)return of(Status.UNKNOWN_PROFILE);
        Status t=transport(reply);
        if(t!=null)return of(t);
        return echo(decimal(reply),prefix);
    }
    /** 'SC' = Scania 250, 'MP3' = Actros K7, 'KN' = recorded Knorr session. */
    public static Result check(String bus,String opening,String request,String reply){
        if(!plain(opening)||!plain(request)||!plain(bus))return of(Status.INVALID);
        Status t=transport(reply);
        if(t!=null)return of(t);
        byte[] p=decimal(reply);
        if(p==null)return of(Status.INVALID);
        if(bus.equals("SC")){
            if(!request.equals("*608_1A_80"))return of(Status.UNKNOWN_PROFILE);
            Result r=echo(p,"5A 80");
            if(r.status!=Status.ECHO_ONLY)return r;
            switch(opening) {
            case "*66A_1_250_18DA00FA_18DAFA00_000_0":
                if((p.length==378) && starts(p,123,"EMS S6") && starts(p,181,"PDE"))return new Result(Status.SIGNATURE,"EMS S6 PDE");
                if((p.length==362) && starts(p,123,"EMS S6") && starts(p,181,"HPI"))return new Result(Status.SIGNATURE,"EMS S6 HPI");
                break;
            case "*66A_1_250_18DA0BFA_18DAFA0B_000_0":
                if((p.length==195) && starts(p,171,"BMS EBS5"))return new Result(Status.SIGNATURE,"BMS EBS5");
                break;
            case "*66A_1_250_18DA17FA_18DAFA17_000_0":
                if((p.length==265) && starts(p,68,"ICL ICL2"))return new Result(Status.SIGNATURE,"ICL2");
                break;
            case "*66A_1_250_18DA2FFA_18DAFA2F_000_0":
                if((p.length==226) && starts(p,123,"ECAS CAN2"))return new Result(Status.SIGNATURE,"ECAS CAN2");
                break;
            case "*66A_1_250_18DA30FA_18DAFA30_000_0":
                if((p.length==214) && starts(p,155,"APS"))return new Result(Status.SIGNATURE,"APS");
                break;
            case "*66A_1_250_18DA1EFA_18DAFA1E_000_0":
                if((p.length==132) && starts(p,93,"CUV 1.00"))return new Result(Status.SIGNATURE,"CUV");
                break;
            case "*66A_1_250_18DA27FA_18DAFA27_000_0":
                if((p.length==156 || p.length==163) && starts(p,117,"COO COO7x"))return new Result(Status.SIGNATURE,"COO7x");
                break;
            case "*66A_1_250_18DA19FA_18DAFA19_000_0":
                if((p.length==119) && starts(p,95,"ACC ACC1"))return new Result(Status.SIGNATURE,"ACC1");
                break;
            default:return of(Status.UNKNOWN_PROFILE);
            }
            return of(Status.UNRECOGNIZED);
        }
        if(bus.equals("MP3")){
            String expected=mb.get(key(opening,request));
            if(expected==null)return of(Status.UNKNOWN_PROFILE);
            Result r=echo(p,"62 F1 86");
            if(r.status!=Status.ECHO_ONLY)return r;
            if(p.length!=19)return of(Status.INVALID);
            StringBuilder n=new StringBuilder(10);
            for(int i=3;i<8;i++){
                int v=p[i]&255;
                if((v>>>4)>9||(v&15)>9)return of(Status.INVALID);
                n.append(v>>>4).append(v&15);
            }
            if(!expected.equals(n.toString()))return of(Status.UNRECOGNIZED);
            // 91 conflicts with a menu label. BA, 32 and 98 share the same part.
            return new Result(expected.equals("0014462717")||expected.equals("0014461258")
                ?Status.PART_CONFLICT:Status.PART,expected);
        }
        if(bus.equals("KN")&&opening.equals("*66C_6E_125_0_4F0_4F1")&&request.equals("*608_22_00_00")){
            Result r=echo(p,"62 00 00");
            if(r.status!=Status.ECHO_ONLY)return r;
            return Arrays.equals(p,new byte[]{98,0,0,9,2,17,10})?
              new Result(Status.SIGNATURE,"09 02 11 0A"):of(Status.UNRECOGNIZED);
        }
        return of(Status.UNKNOWN_PROFILE);
    }
}
