package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class KamazM240AuxReferenceTest {
    @Test fun lampCodesAreSeparateAndComplete(){
        val rows=KamazM240AuxReference.blink
        assertEquals(32,rows.size)
        assertEquals(32,rows.map{it.code}.distinct().size)
        assertEquals("Цепь форсунки 10",KamazM240AuxReference.blink("151")?.label)
        assertNull(KamazM240AuxReference.blink("150"))
        assertNull(KamazM240AuxReference.blink("SPN 112"))
        assertTrue(rows.all{it.page in 18..19 && it.check.isNotBlank()})
    }
    @Test fun freezeFrameScalesAndGroupsAreExact(){
        val fields=KamazM240AuxReference.freeze
        assertEquals(12,fields.size)
        assertEquals(12,fields.map{it.id}.distinct().size)
        val rail=fields.single{it.id=="16"}
        assertEquals(2,rail.bytes)
        assertEquals(1.0/256,rail.scale,0.0)
        assertEquals("12",rail.groups)
        val oil=fields.single{it.id=="19"}
        assertEquals(-273.0,oil.offset,0.0)
        assertEquals("1",oil.groups)
        assertEquals("2",fields.single{it.id=="1B"}.groups)
        assertEquals(-40.0,fields.single{it.id=="11"}.offset,0.0)
    }
}
