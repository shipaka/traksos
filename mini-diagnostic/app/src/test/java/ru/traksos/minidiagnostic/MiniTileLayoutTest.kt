package ru.traksos.minidiagnostic

import org.junit.Assert.assertEquals
import org.junit.Test

class MiniTileLayoutTest {
    @Test fun narrowWindowsUseSingleColumn(){
        assertEquals(1,miniTileColumns(320,1f))
        assertEquals(1,miniTileColumns(349,1f))
        assertEquals(2,miniTileColumns(350,1f))
    }
    @Test fun largeFontUsesSingleColumn(){
        assertEquals(1,miniTileColumns(430,1.3f))
        assertEquals(1,miniTileColumns(720,2f))
        assertEquals(2,miniTileColumns(390,1.15f))
    }
}
