package ru.traksos.minidiagnostic;

import static ru.traksos.minidiagnostic.MiniEcuIdentity.Status.*;
import static ru.traksos.minidiagnostic.MiniEcuIdentity.*;
import static ru.traksos.minidiagnostic.MiniNetworkIdentity.*;
import java.nio.charset.StandardCharsets;

import java.util.Arrays;

public final class IdentityKitTest {
    private static int n;
    private static void test(boolean v){++n;if(!v)throw new AssertionError("case "+n);}
    private static byte[] bytes(String s){return s.getBytes(StandardCharsets.US_ASCII);}
    private static String rep(int[] p){
        StringBuilder s=new StringBuilder("*");
        for(int i=0;i<p.length;i++){if(i>0)s.append(' ');s.append(p[i]);}
        return s.toString();
    }
    @org.junit.Test public void replay(){
        n=0;
        String sc="*66A_1_250_18DA19FA_18DAFA19_000_0",q="*608_1A_80";
        int[] acc=new int[119];acc[0]=90;acc[1]=128;
        byte[] tag=bytes("ACC ACC1");
        for(int i=0;i<tag.length;i++)acc[i+95]=tag[i];
        test(check("SC",sc,q,rep(acc)).tag.equals("ACC1"));
        test(check("SC",sc,q,rep(acc)+"\r").status==SIGNATURE);
        test(check("SC",sc.replace("250","500"),q,rep(acc)).status==UNKNOWN_PROFILE);
        test(check("SC",sc,q,rep(Arrays.copyOf(acc,118))).status==UNRECOGNIZED);
        test(check("SC",sc,q,"*255").status==NO_DATA);
        test(check("SC",sc,q,"*256").status==INVALID);
        test(check("SC",sc,q,"*127 26 49").status==NEGATIVE);
        test(check("SC",sc,q,"*90 128").status==INVALID);
        test(check("SC",sc,q,"*90 129 10").status==WRONG_ECHO);
        test(check("SC",sc,q,"*90 128 5\r*90 128 7").status==INVALID);
        test(check("SC",sc,q,"*90 128 -1").status==INVALID);
        test(check("SC",sc,q,"*90  128 1").status==INVALID);
        String mp="*644_07_81_BA_F2_3E",mreq="*608_83_BA_F2_22_F1_86";
        int[] p={98,241,134,0,20,70,18,88,0,0,0,0,0,0,0,0,0,0,0};
        test(check("MP3",mp,mreq,rep(p)).status==PART_CONFLICT);
        test(check("MP3",mp,mreq.replace("BA","98"),rep(p)).status==UNKNOWN_PROFILE);
        test(check("MP3",mp,mreq,"*98 241 134 1").status==INVALID);
        p[4]=250;test(check("MP3",mp,mreq,rep(p)).status==INVALID);
        String kn="*66C_6E_125_0_4F0_4F1",ki="*608_22_00_00";
        test(check("KN",kn,ki,"*98 0 0 9 2 17 10").status==SIGNATURE);
        test(check("KN",kn,ki,"*98 0 0 9 2 1 1").status==UNRECOGNIZED);
        test(check("KN",kn,ki,"*2").status==INVALID);
        String pr="9hd_isuzu_abs_esc_1",query="*608_80_28_F1_02_1A_9A";
        test(checkIsuzuField(pr,query,"*90 154 1 2").status==ECHO_ONLY);
        test(checkIsuzuField(pr,query,"*90 145 1 2").status==WRONG_ECHO);
        test(checkIsuzuField(pr,query,"*127 26 49").status==NEGATIVE);
        test(checkIsuzuField(pr,query.replace("28","18"),"*90 154 1 2").status==UNKNOWN_PROFILE);
        test(checkIsuzuField("9isuzu4hk1tc_1","*608_1A_97","*90 151 52 72 75 49").status==ECHO_ONLY);
        test(checkIsuzuField("9hd_isuzu_camera_vat_1","*608_22_F1_97","*98 241 151 1").status==ECHO_ONLY);
        test(checkIsuzuField(pr,query,"*90 154 255 255").status==UNRECOGNIZED);
        test(j1939(0,64965,bytes("PART*SAMPLE*CAB*MODULE*MAKE*")).fields.length==4);
        test(j1939(0,64965,bytes("PART*SAMPLE*CAB*MODULE*MAKE"))==null);
        test(j1939(0,65242,bytes("\002A*B*")).fields.length==2);
        test(j1939(0,65242,bytes("\003A*B*"))==null);
        test(j1939(0,65259,bytes("MAK*MODEL*PRIVATE*ID*")).fields[1].equals("MODEL"));
        test(j1939(0,65259,bytes("****"))==null);
        test(j1939(1,65260,bytes("ABCDEF12345678901*")).fields.length==0);
        test(j1939(1,65260,bytes("ABCDEF1234567890"))==null);
        test(j1939(1,60928,new byte[]{0,0,32,1,0,15,0,0}).fields[0].equals("9"));
        test(j1939(1,60928,new byte[8])==null);
        test(j1939(255,65242,bytes("\001A*"))==null);
        test(j1939(0,999,bytes("A"))==null);
        byte[] pid={(byte)243,6,(byte)136,65,42,66,42,67};
        test(j1587Component(144,pid).source==144 && j1587Component(144,pid).subject==136);
        test(j1587Component(144,pid).fields.length==2);
        pid[1]--;test(j1587Component(144,pid)==null);
        org.junit.Assert.assertEquals(41,n);
    }
}
