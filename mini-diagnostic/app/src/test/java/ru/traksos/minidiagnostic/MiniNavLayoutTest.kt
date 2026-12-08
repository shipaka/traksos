package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniNavLayoutTest {
    @Test fun preservesFourTabsAndAdaptsToLargeText(){
        assertEquals(4,miniNavColumns(360,1f))
        assertEquals(4,miniNavColumns(320,1f))
        assertEquals(2,miniNavColumns(320,1.4f))
        assertEquals(2,miniNavColumns(360,2f))
        assertEquals(4,miniNavColumns(600,1.4f))
        assertEquals(listOf("Главная","Диагностика","История","Настройки"),MiniMobileTab.entries.map{it.title})
    }

    @Test fun compactHomePrioritizesControlsWithoutRemovingArtwork(){
        assertTrue(miniHomeCompact(400,1f))
        assertTrue(miniHomeCompact(600,1.8f))
        assertFalse(miniHomeCompact(800,1f))
        assertEquals(80,miniHomeHeroHeight(400,1f))
        assertEquals(132,miniHomeHeroHeight(800,1f))
    }
}
