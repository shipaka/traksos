package ru.traksos.minidiagnostic;

import java.util.*;
import java.io.*;
import org.junit.Test;
import static org.junit.Assert.*;

public class PhoneCatalogIndexTest {
    private final List<String[]> rows=Arrays.asList(
      new String[]{"052","A8","test_door","1","","MR","","1","HD"},
      new String[]{"003","A8","other","1","","MR","","2","other"},
      new String[]{"053","18DAFAA8","scaems","1","","","","3","HD"});
    @Test public void exactIdsAndScope(){
        assertEquals(1,PhoneCatalogIndex.search(rows,"a8",true).size());
        assertEquals(2,PhoneCatalogIndex.search(rows,"A8",false).size());
        assertTrue(PhoneCatalogIndex.search(rows,"A8",true).get(0).contains("MR"));
        assertTrue(PhoneCatalogIndex.search(rows,"053 A8",true).isEmpty());
        assertEquals(1,PhoneCatalogIndex.search(rows,"053 SCAEMS",true).size());
    }
    @Test(expected=IOException.class) public void truncated() throws Exception {
        PhoneCatalogIndex.load(new ByteArrayInputStream(new byte[8]));
    }
    @Test(expected=IOException.class) public void wrongContent() throws Exception {
        PhoneCatalogIndex.load(new ByteArrayInputStream(new byte[209548]));
    }

    @Test public void groupOnlyExactProfilesAndPreserveAmbiguity() {
        List<String[]> data = Arrays.asList(
            new String[]{"053","00","9hdscaems","1","6A_1_250_*","","","10","HD"},
            new String[]{"069","00","9hdscaems","1","6A_1_250_*","","","11","HD"},
            new String[]{"069","00","9hdscaems","1","6A_1_500_*","","","12","HD"},
            new String[]{"069","00","9hdscaems","2","6A_1_250_*","","","13","HD"},
            new String[]{"049","18DAF10101","8hdmb_ngt","1","*","","","14","HD"});
        assertEquals(4, PhoneCatalogIndex.search(data,"",true).size());
        List<String> matches = PhoneCatalogIndex.search(data,"Скания 250 EMS sim=1",true);
        assertEquals(1,matches.size());
        assertTrue(matches.get(0).contains("№ 10"));
        assertTrue(matches.get(0).contains("№ 11"));
        assertTrue(matches.get(0).contains("до поиска · 3"));
        assertEquals(1,PhoneCatalogIndex.search(data,"sec=053 id=00",true).size());
        assertTrue(PhoneCatalogIndex.search(data,"sec=053 500",true).isEmpty());
        assertTrue(PhoneCatalogIndex.search(data,"id=18DAF101",true).isEmpty());
        assertTrue(PhoneCatalogIndex.search(data,"мерседес ?",true).get(0).contains("CAN ID"));
    }
    @Test public void searchBySignalKeepsConflicts(){
        List<String[]> data=Arrays.asList(
            new String[]{"053","00","8hdscaems_emd1_1","1","68_1_500_x","","","10","HD"},
            new String[]{"053","00","8hdscagmsopc4_1","1","68_1_500_x","","","11","HD"});
        List<String> hits=PhoneCatalogIndex.search(data,"Скания 500 EMS spn=190",true);
        assertEquals(1,hits.size());
        assertTrue(hits.get(0).contains("PGN 61444"));
        assertTrue(hits.get(0).contains("до поиска · 2"));
        assertTrue(PhoneCatalogIndex.search(data,"block=gear spn=190",false).isEmpty());
    }
    private static String[] hd(String section,String id,String name,String sim,String row) {
        return new String[]{section,id,name,sim,"*","","",row,"HD"};
    }
    private final List<String[]> suspension=Arrays.asList(
        hd("111","96","9hdvolvomid150_pid","1","1783832"),
        hd("050","96","9hdvolvomid150_pid","1","1783831"),
        hd("111","96","9hdvolvo_fe_rear_air_1sensor","1","1783886"));
    @Test public void hiddenMidStillLimitsCommonFields() {
        List<String> hits=PhoneCatalogIndex.search(suspension,"sec=111 id=96 sim=1 MID=150",true);
        assertEquals(1,hits.size());
        String summary=hits.get(0).split("Ниже")[0];
        assertTrue(summary.contains("HD · 2 · показано 1"));
        assertTrue(summary.contains("PGN 65114 · SPN 1736, 1754"));
        assertFalse(summary.contains("65112"));
        assertFalse(summary.contains("1737"));
    }
    @Test public void exactManualProtocolAndSectionAreDifferentFromSearch() {
        assertTrue(PhoneCatalogIndex.search(suspension,"id=96 proto=9hdvolvo",true).isEmpty());
        assertTrue(PhoneCatalogIndex.search(suspension,"id=96 proto=9HDVOLVOMID150_PID",true)
            .get(0).contains("HD · 1 · показано 1"));
        assertTrue(PhoneCatalogIndex.search(suspension,"id=96 sec=050",true)
            .get(0).contains("HD · 1 · показано 1"));
        assertTrue(PhoneCatalogIndex.search(suspension,"id=096",true).isEmpty());
        assertTrue(PhoneCatalogIndex.search(suspension,"id=96",true)
            .get(0).contains("HD · 2 · показано 2"));
    }
    @Test public void unclassifiedServiceBlocksSharedSignals() {
        List<String[]> data=Arrays.asList(hd("051","B9","9hdren_mid185_1","1","1784172"),
            hd("051","B9","9hdren_service_magnum_premium","1","1784183"));
        String row=PhoneCatalogIndex.search(data,"sec=051 id=b9 sim=1 mid=185",true).get(0);
        assertTrue(row.contains("HD · 2 · показано 1"));
        assertTrue(row.contains("Общие параметры не установлены"));
    }
    @Test public void midIsAnExplicitThreeDigitNameOnly() {
        List<String[]> data=Arrays.asList(hd("050","96","9hdvolvomid1500_pid","1","1"),
            hd("050","96","9hdvolvo_air","1","2"),
            new String[]{"050","96","mid150","1","*","","","3","other"});
        assertTrue(PhoneCatalogIndex.search(data,"mid=150",false).isEmpty());
        assertTrue(PhoneCatalogIndex.search(suspension,"mid=15",true).isEmpty());
        assertTrue(PhoneCatalogIndex.search(suspension,"mid=1.0",true).isEmpty());
    }
    @Test public void signalSearchKeepsUnfilteredIntersection() {
        String row=PhoneCatalogIndex.search(suspension,"id=96 spn=1725",true).get(0);
        assertTrue(row.contains("HD · 2 · показано 1"));
        assertTrue(row.split("Ниже")[0].contains("1736, 1754"));
        assertTrue(row.contains("SPN 1725"));
    }
}
