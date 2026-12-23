package ru.traksos.minidiagnostic;

import org.junit.Test;
import static org.junit.Assert.*;

public class MiniDemoReferenceTest {
    @Test public void demoFieldIsNotAnIdentity() {
        for (String id : new String[]{"88", "A3", "E8"}) {
            String cmd = "*66F_" + id;
            assertTrue(MiniDemoReference.legacy(cmd, "*1").contains("не определены"));
            assertEquals("", MiniDemoReference.legacy(cmd, "*Wrong cable!"));
        }
        for (String cmd : new String[]{"*66FN88", "*66F_88_1C", "*66F_80"})
            assertEquals("", MiniDemoReference.legacy(cmd, "*1"));
    }

    @Test public void catalogCountsRemainCandidates() {
        assertTrue(MiniDemoReference.scania("17", 3).contains("ICL"));
        assertTrue(MiniDemoReference.scania("27", 4).contains("вариантов: 4"));
        assertTrue(MiniDemoReference.scania("2F", 5).contains("SMS"));
        assertTrue(MiniDemoReference.scania("30", 1).contains("не определена"));
        assertEquals("", MiniDemoReference.scania("27", 0));
        assertEquals("", MiniDemoReference.scania("00", 1));
    }
}
