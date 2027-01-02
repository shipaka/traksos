package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniVehicleEvidenceTest {
    private val vehicle=MiniGarageVehicle("v1","Scania","G","Plate",2011)
    private val card=MiniGarageCard("acct",false,vehicle)
    @Test fun neverTransferEquipmentByModelOrPlate(){
        val key=MiniVehicleEvidence.key(card,"acct")!!
        assertFalse("Plate" in key)
        assertNull(MiniVehicleEvidence.key(card,"other"))
        assertNull(MiniVehicleEvidence.key(null,"acct"))
        assertNull(MiniVehicleEvidence.key(card.copy(trailer=true),"acct"))
        assertNull(MiniVehicleEvidence.key(card.copy(vehicle=vehicle.copy(id="")),"acct"))
        assertNotEquals(key,MiniVehicleEvidence.key(card.copy(owner="other"),"other"))
        for(v in listOf(vehicle.copy(id="v2"),vehicle.copy(year=2012),vehicle.copy(model="R")))
            assertNotEquals(key,MiniVehicleEvidence.key(card.copy(vehicle=v),"acct"))
    }
    @Test fun onlyConfirmedIndividualListsCanBecomeEvidence(){
        val row=MiniScanBlock("S6_44","Отопитель",emptyList(),true)
        val input=listOf(row,row.copy(id="S6_03",complete=false),row.copy(id="S6_19",refused=true),
            row.copy(id="S6_45",linkOnly=true),row.copy(id="S6_17",responded=false),row.copy(id="NETWORK/00"))
        assertEquals(setOf("S6_44"),MiniVehicleEvidence.observed(input))
        assertTrue(MiniVehicleEvidence.observed(emptyList()).isEmpty())
    }
}
