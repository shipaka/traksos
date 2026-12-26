package ru.traksos.minidiagnostic;

import org.junit.Test;
import static org.junit.Assert.*;

public class ScaniaRecordedIdentityTest {
    private static String packet(int length, Object... fields) {
        char[] bytes = new char[length];
        for (int i=0;i<fields.length;i+=2) {
            String text=(String)fields[i+1];
            text.getChars(0,text.length(),bytes,(Integer)fields[i]);
        }
        StringBuilder s=new StringBuilder("*90 128");
        for (char b:bytes) s.append(' ').append((int)b);
        return s.toString();
    }
    private void check(String addr,String marker,String rx) {
        String title=ScaniaRecordedIdentity.label(addr,rx,"base");
        assertTrue(title.endsWith(marker));
        assertEquals("base",ScaniaRecordedIdentity.label(addr,rx+" 0","base"));
        assertEquals("base",ScaniaRecordedIdentity.label(addr,rx.substring(0,rx.lastIndexOf(' ')),"base"));
        assertEquals("base",ScaniaRecordedIdentity.label("03",rx,"base"));
    }
    @Test public void recognizedLayouts() {
        check("00","DC1224 HPI",packet(360,121,"EMS S6",129,"DC1224 ",179,"HPI "));
        check("0B","BMS EBS5",packet(193,34,"Knorr-Bremse",169,"BMS EBS5"));
        check("17","ICL2 C",packet(263,66,"ICL ICL2 C"));
        check("2F","ECAS CAN2",packet(224,18,"WABCO",121,"ECAS CAN2"));
        check("30","WABCO",packet(212,18,"WABCO",153,"APS"));
        check("1E","CUV 1.00",packet(130,24,"Hella",91,"CUV 1.00"));
        check("27","COO7x",packet(161,52,"Scania CV AB",119,"COO7x"));
    }
    @Test public void fieldG2011DisplaysOnlyFixedObservedMarkers() {
        check("00","DC13103 PDE",packet(376,121,"EMS S6",129,"DC13103",179,"PDE",360,"DC13103"));
        check("27","COO7x",packet(154,52,"Scania CV AB",119,"COO7x"));
        assertEquals("base",ScaniaRecordedIdentity.label("00",
                packet(376,121,"EMS S6",129,"DC13103",179,"PDE",360,"DC13104"),"base"));
        assertEquals("base",ScaniaRecordedIdentity.label("00",
                packet(376,121,"EMS S6",129,"DC13103",179,"HPI",360,"DC13103"),"base"));
        assertEquals("base",ScaniaRecordedIdentity.label("00",
                packet(376,121,"OTHER",129,"DC13103",179,"PDE",360,"DC13103"),"base"));
        assertEquals("base",ScaniaRecordedIdentity.label("27",
                packet(154,52,"Scania CV AB",119,"COO8x"),"base"));
    }
    @Test public void fieldAccIdentityRequiresExactAddressLengthAndBoundary() {
        String exact=packet(117,92," ACC ");
        assertTrue(ScaniaRecordedIdentity.acc("19",exact));
        assertEquals("ACC · климат",MiniRecordedGroups.identity("19",exact));
        assertFalse(ScaniaRecordedIdentity.acc("17",exact));
        assertFalse(ScaniaRecordedIdentity.acc("19",packet(116,92," ACC ")));
        assertFalse(ScaniaRecordedIdentity.acc("19",packet(118,92," ACC ")));
        assertFalse(ScaniaRecordedIdentity.acc("19",packet(117,93,"ACCX")));
        assertFalse(ScaniaRecordedIdentity.acc("19",packet(117,90," ACC ")));
        assertFalse(ScaniaRecordedIdentity.acc("19","*255"));
        assertFalse(ScaniaRecordedIdentity.acc("19",null));
        assertEquals("",MiniRecordedGroups.identity("19",packet(117,92," XYZ ")));
    }
    @Test public void differentVersionsAndMalformedFrames() {
        for (String rx:new String[]{null,"*!", "*90 128 256",packet(161,119,"COO7x"),
                packet(161,52,"Scania CV AB",119,"COO6x")})
            assertEquals("base",ScaniaRecordedIdentity.label("27",rx,"base"));
        assertEquals("base",ScaniaRecordedIdentity.label("00",
                packet(360,121,"EMS S6",129,"DC1224 ",179,"XPI "),"base"));
    }
}
