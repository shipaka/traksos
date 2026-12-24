package ru.traksos.minidiagnostic;

import org.junit.Test;
import static org.junit.Assert.*;

public class MiniParameterArchiveTest {
    private MiniParameterArchive.Field field(String spec) {
        return MiniParameterArchive.parse("MINI-PARAM-1\nlab\tExample\tD 0 "+spec+
            " 0 0 0 0 999 0 0 0 0 0\n").get(0);
    }
    @Test public void scaleAndBoundaries(){
        MiniParameterArchive.Field f=field("08_21_01 0 1 1 97 3 1 0,5 -40");
        assertTrue(f.review("*608_21_01","*97 1 100").endsWith("→ 10"));
        for(String bad:new String[]{"*97 2 100","*97 1","*97 1 256","*127 1 100","*!","*97 1 -1"})
            assertFalse(f.review("*608_21_01",bad).contains("→"));
        assertFalse(f.review("*608_21_02","*97 1 100").contains("→"));
    }
    @Test public void textAndBits(){
        assertTrue(field("08_22_F1_88 0 1 1 98 4-5 26 0 0")
            .review("*608_22_F1_88","*98 241 136 65 66").endsWith("AB"));
        assertTrue(field("08_21_01 0 1 1 97 3 46 8=U1:x=U2 0")
            .review("*608_21_01","*97 1 9").endsWith("→ 1"));
        assertTrue(field("08_AA_01_FD 0 1 1 253 2 3 1 0")
            .review("*608_AA_01_FD","*253 1 2").contains("BE 258 · LE 513"));
    }
    @Test public void differentEnvelope(){
        assertTrue(field("08_22_F1_90 0 1 1 98 4-5 26 0 0")
            .review("*608_80_91_F2_03_22_F1_90","*98 241 144 65 66").contains("пересчёт исключён"));
    }
    @Test(expected=IllegalArgumentException.class) public void rejectPartial(){
        MiniParameterArchive.parse("MINI-PARAM-1\na\tb\tD 0 08_21_01");
    }

    @Test public void scaniaHeaderAndLimits(){
        String tx="08_80_2A_F0_10_30_45_01_00_00_00_00_00_00_00_00_00_00_00_00_00";
        MiniParameterArchive.Field f=field(tx+" 0 1 1 112 3 1 1 0");
        assertTrue(f.review("*6"+tx,"*112 69 99").endsWith("→ 99"));
        assertFalse(f.review("*6"+tx,"*112 68 99").contains("→"));
        String row="MINI-PARAM-1\na\tb\tD 0 08_01 0 1 3 254 4 1 0,5 0 0 0 0 0 42 0 0 0:237 0 0";
        f=MiniParameterArchive.parse(row).get(0);
        assertTrue(f.review("*608_01","*1 2 254 237").endsWith("118.5"));
        assertFalse(f.review("*608_01","*1 2 254 238").contains("→"));
        String states=row.replace("4 1 0,5","4 175 0").replace("0:237","[64:255/10][0:63/11]");
        f=MiniParameterArchive.parse(states).get(0);
        assertTrue(f.review("*608_01","*1 2 254 63").endsWith("ID состояния 11"));
        assertTrue(f.review("*608_01","*1 2 254 64").endsWith("ID состояния 10"));
        assertFalse(MiniParameterArchive.parse(states.replace("63/","64/")).get(0)
            .review("*608_01","*1 2 254 64").contains("→"));
    }
}
