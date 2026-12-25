package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class J1939ExtraObservationsTest {
    private val voltage = "21 FF FF FF FF F4 01 E0 01"

    @Test fun wholeGroupIsValidatedBeforePublishingTypedValues() {
        val events = mutableListOf<List<MiniJ1939Observation>>()
        val p = ExtraSnapshot.POWER
        for (invalid in listOf("$voltage&FF", "$voltage&$voltage", "$voltage&FE FF FF FF FF 00 00 00 00")) {
            assertNull(p.decode(65271,invalid,setOf(33),onObservations={events.add(it)}))
        }
        assertTrue(events.isEmpty())
        assertNotNull(p.decode(65271,"$voltage&22 FF FF FF FF 00 00 00 00",setOf(33),onObservations={events.add(it)}))
        val obs=events.single().single()
        assertEquals(33,obs.source)
        assertEquals(65271,obs.pgn)
        assertEquals(25.0,obs.values["battery_potential"]!!,0.00001)
        assertEquals(24.0,obs.values["ecu_voltage"]!!,0.00001)
        assertNotNull(p.decode(65271,"#",setOf(33),onObservations={events.add(it)}))
        assertTrue(events.last().isEmpty())
        assertNotNull(p.decode(65271,"21 FF FF FF FF FF FF FF FF",setOf(33),onObservations={events.add(it)}))
        assertNull(events.last().single().values["battery_potential"])
    }

    @Test fun fuelAndAirReuseTheExactExistingStandardPassAndSeparateSources() {
        val sent = mutableListOf<String>()
        val events = mutableListOf<Pair<Int,List<MiniJ1939Observation>>>()
        val full=ExtraSnapshot.FULL
        val result=CdpJ1939ReferenceSession.run({b, _ ->
            val cmd=String(b).trim(); sent.add(cmd)
            when(cmd) {
                "*607" -> "1"
                "*65B_6E_250" -> "2"
                "*608V00_FE_CA" -> "00 00 FF 00 00 00 00&21 00 FF 00 00 00 00"
                full.request(65266) -> "00 64 00 FF FF FF FF FF FF"
                full.request(65270) -> "21 FF 32 64 FF FF FF FF FF"
                else -> "#"
            }
        },activeDm1Only=true,includeParameters=true,extra=full,
            onExtraParameter={pgn,obs->events.add(pgn to obs)})
        assertNull(result.failure); assertTrue(result.closeConfirmed)
        assertEquals(listOf("*607","*65B_6E_250","*608V00_FE_CA")+full.keys.map(full::request)+"*607",sent)
        assertEquals(full.keys,events.map{it.first})
        val fuel=events.single{it.first==65266}.second.single()
        val air=events.single{it.first==65270}.second.single()
        assertEquals(0,fuel.source); assertEquals(33,air.source)
        assertEquals(5.0,fuel.values["fuel_rate"]!!,0.00001)
        assertEquals(100.0,air.values["boost_gauge"]!!,0.00001)
        assertNull(air.values["air_filter_delta"])
    }

    @Test fun uiFailureDoesNotChangeWireSequenceAndInvalidGroupNeverPublishes() {
        val full=ExtraSnapshot.FULL
        val events=mutableListOf<Int>()
        val sent=mutableListOf<String>()
        val result=CdpJ1939ReferenceSession.run({b,_->
            val cmd=String(b).trim(); sent.add(cmd)
            when(cmd){
                "*607"->"1"
                "*65B_6E_250"->"2"
                "*608V00_FE_CA"->"00 00 FF 00 00 00 00"
                full.request(61444)->"00 FF FF FF 00 19 FF FF FF"
                full.request(65262)->"00 64 FF FF FF FF FF FF FF&FF"
                else->error(cmd)
            }
        },activeDm1Only=true,includeParameters=true,extra=full,onExtraParameter={pgn,_->events.add(pgn); error("UI")})
        assertEquals(listOf(61444),events)
        assertEquals("EXTRA_INVALID",result.failure); assertTrue(result.closeConfirmed)
        assertEquals(listOf("*607","*65B_6E_250","*608V00_FE_CA",full.request(61444),full.request(65262),"*607"),sent)
    }
}
