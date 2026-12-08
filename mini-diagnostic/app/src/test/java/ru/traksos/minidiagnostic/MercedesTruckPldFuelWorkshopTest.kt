package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesTruckPldFuelWorkshopTest {
    private val ref=MercedesTruckPldFuelWorkshop
    @Test fun tcLimitsRequireExactApplicableModelAndEngine() {
        assertEquals(5,ref.limits("934.241","457.926").size)
        assertEquals(5,ref.limits("934.251","460.984").size)
        assertEquals(5,ref.limits("938.142","460.984").size)
        assertEquals(5,ref.limits("958.431","457.926").size)
        assertTrue(ref.limits("934","457.926").isEmpty())
        assertTrue(ref.limits("934.241","541.926").isEmpty())
        assertTrue(ref.limits("938.142","457.926").isEmpty())
        assertTrue(ref.limits("958.431","460.984").isEmpty())
        assertTrue(ref.limits("000.001","457.926").isEmpty())
        assertTrue(ref.limits("934.241",null).isEmpty())
        assertTrue(ref.limits("934.241","457.9").isEmpty())
        assertEquals(-0.30,ref.limits("934.241","460.984").single { it.id=="SUCTION" }.min,0.0)
        assertEquals(0.0,ref.limits("934.241","460.984").single { it.id=="LEAK_DROP" }.max,0.0)
        assertEquals(3,ref.torques("934.241","460.984").size)
        assertTrue(ref.torques("940","457.926").isEmpty())
        assertTrue(ref.returnFlowObservation.limitation.contains("не использовать для автоматической оценки"))
    }
    @Test fun overflowEditionAndVehicleGatesDoNotLeak() {
        assertEquals(22,ref.trainingComponents(934,"541.926").size)
        assertTrue(ref.trainingComponents(933,"542.926").isEmpty())
        assertNull(ref.trainingOverflow(934,"541.926",92407,false))
        assertNull(ref.trainingOverflow(934,"541.926",null,true))
        assertNull(ref.trainingOverflow(940,"457.926",92407,true))
        assertEquals(2.0,ref.trainingOverflow(934,"541.926",92407,true)!!.nominalBar,0.0)
        assertEquals(2.65,ref.trainingOverflow(934,"541.926",92408,true)!!.nominalBar,0.0)
    }
    @Test fun symptomsAndSourcesStaySeparated() {
        val tc=ref.truckCards("934.241","460.984")
        val actros=ref.actrosCards(934,"542.926")
        val bt=ref.emissionCards(940,"457.926","MS5")
        assertEquals(10,tc.size)
        assertEquals(8,actros.size)
        assertEquals(3,bt.size)
        assertTrue(ref.emissionCards(940,"457.926","MS3").isEmpty())
        assertTrue(ref.emissionCards(933,"542.926","MS5").isEmpty())
        assertTrue(ref.truckCards("934.241","542.926").isEmpty())
        val cards=tc+actros+bt
        assertEquals(21,cards.map { it.id }.distinct().size)
        assertTrue(cards.all { c->c.documents.all { ref.sourceUrl(it)!=null } })
    }
}
