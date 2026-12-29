package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniSourceHintsTest {
    @Test fun noRoutingOrIdentityFromHint(){
        for(sa in 0..97)assertNotEquals("Блок №$sa",miniSourceTitle(sa))
        for(sa in listOf(98,127,128,249,254,255))assertEquals("Блок №$sa",miniSourceTitle(sa))
        assertEquals(TruckSystem.AFTERTREATMENT,miniScanSystem(61))
        for(sa in listOf(32,47,51,62,80,81,82,85,97)){
            assertEquals(TruckSystem.UNKNOWN,miniScanSystem(sa))
            assertTrue(miniSourceTitle(sa).contains("вероятно"))
        }
    }
    @Test fun sourceByteIsHexAndAddressStaysDecimal(){
        val line=CdpJ1939Route.CAN_6_14_250
        val reply=CdpJ1939Envelope.parseLogical("51 00 FF 6E 00 03 02")
        val row=miniScanRows(line,reply,null,false,true).single()
        assertEquals(line.name+"/81",row.id)
        assertTrue(row.title.contains("вход газов"))
        assertTrue(row.codes.isNotEmpty())
    }
}
