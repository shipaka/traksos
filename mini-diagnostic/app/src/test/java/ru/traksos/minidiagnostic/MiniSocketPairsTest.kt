package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniSocketPairsTest {
    private fun line(scope:String,route:CdpJ1939Route)=MiniDriverStep.Network(route,scope)
    @Test fun physicalHarnessIsNotTheAdapterOutput(){
        val low=CdpJ1939Route.CAN_6_14_250
        assertEquals("2/10",MiniSocketPairs.pair(line("SHACMAN_X6",low)))
        assertEquals("1/9",MiniSocketPairs.pair(line("SHACMAN_X3",low)))
        assertNull(MiniSocketPairs.pair(line("CM2150C_TYPE1",low)))
        assertNull(MiniSocketPairs.pair(line(MiniServiceNetwork.scope,low)))
        assertNull(MiniSocketPairs.pair(MiniDriverStep.Scania))
        assertEquals("6/14",MiniSocketPairs.pair(line("YMZ530_DLC",low)))
    }
    @Test fun missingSecondPairLeavesEngineAvailable(){
        val primary=listOf(MiniDriverStep.Engine(MiniObdVehicle.FIELD_AUTO))
        val second=listOf(line("DOCUMENTED_OFFER",CdpJ1939Route.CAN_3_11_250))
        assertFalse(MiniSocketPairs.blocked(primary,setOf("3/11")))
        assertTrue(MiniSocketPairs.blocked(second,setOf("3/11")))
        assertTrue(MiniSocketPairs.blocked(primary,setOf("6/14")))
        assertFalse(MiniSocketPairs.blocked(primary+second,emptySet()))
    }
}
