package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class ReeferAlarmReferenceTest{
    @Test fun namespacesAndLeadingZeros(){
        val t=DisplayReferenceEdition.THERMO_KING_ALARMS_NA
        val a=DisplayReferenceEdition.CARRIER_ADVANCE_REV_D
        assertTrue(DisplayReferenceLookup.find(t,"02")!!.condition!!.contains("испарителя"))
        assertTrue(DisplayReferenceLookup.find(a,"00002")!!.condition!!.contains("моторного масла"))
        assertNull(DisplayReferenceLookup.find(t,"00002"))
        assertNull(DisplayReferenceLookup.find(a,"02"))
        assertNull(DisplayReferenceLookup.find(t,"00"))
        assertNull(DisplayReferenceLookup.find(a,"00005"))
        assertNull(DisplayReferenceLookup.find(t,"SPN 02 FMI 0"))
        assertNotNull(DisplayReferenceLookup.find(t,"p2e"))
        assertNotNull(DisplayReferenceLookup.find(t,"- C -"))
        assertNull(DisplayReferenceLookup.find(a,"P2E"))
        assertEquals(DisplayBatchSourceClass.AUXILIARY,DisplayReferenceBatch.sourceClass(t))
        assertEquals(DisplayBatchSourceClass.AUXILIARY,DisplayReferenceBatch.sourceClass(a))
        assertTrue(DisplayReferenceBatch.review(t,"02","zf-tebs-e")!!.outsideSelectedFamily)
    }
    @Test fun deterministicExport(){
        val rows=ReeferAlarmReference.exportRows()
        assertEquals(143,rows.size)
        assertEquals(84,rows.count{it.family=="auxiliary:THERMO_KING_ALARMS_NA"})
        assertEquals(59,rows.count{it.family=="auxiliary:CARRIER_ADVANCE_REV_D"})
        assertEquals(rows.size,rows.distinctBy{Triple(it.family,it.format,it.code)}.size)
        assertTrue(rows.all{it.scope.isNotBlank()&&it.source.startsWith("https://")&&it.format=="display_alarm"})
        assertEquals(rows,ReeferAlarmReference.exportRows())
    }
}
