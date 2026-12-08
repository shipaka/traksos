package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniAdaptiveLayoutTest {
    @Test fun compactHeaderPreservesSpaceForTitle(){
        assertFalse(miniCompactDialogBack(360f,1f))
        assertTrue(miniCompactDialogBack(320f,1.3f))
        assertTrue(miniCompactDialogBack(393f,1.5f))
        assertFalse(miniCompactDialogBack(600f,1.5f))
    }
    @Test fun heroRespectsShortWindowsAndLargeText(){
        assertEquals(132,miniHomeHeroHeight(720,1f))
        assertEquals(80,miniHomeHeroHeight(360,1f))
        assertEquals(80,miniHomeHeroHeight(540,1.5f))
        assertEquals(132,miniHomeHeroHeight(720,1.5f))
    }
}
