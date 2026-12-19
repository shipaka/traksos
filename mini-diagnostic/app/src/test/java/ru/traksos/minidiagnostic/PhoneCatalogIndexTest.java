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
}
