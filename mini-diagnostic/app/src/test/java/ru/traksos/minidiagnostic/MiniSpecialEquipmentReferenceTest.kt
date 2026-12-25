package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniSpecialEquipmentReferenceTest {
    @Test fun exactSourceRowsStayReferenceOnly(){
        val rows=MiniSpecialEquipmentReference.entries
        assertEquals(19,rows.size)
        assertEquals(rows.size,rows.map{it.make to it.model}.distinct().size)
        assertTrue(rows.all{it.source.startsWith("https://") && it.scope.isNotBlank()})
        assertTrue(rows.none{it.make.contains("bus",ignoreCase=true)})
        assertEquals(3,rows.count{it.evidence==SpecialEquipmentEvidence.SPECIAL})
        val fields=SpecialEquipmentEntry::class.java.declaredFields.map{it.name}.toSet()
        assertTrue(fields.intersect(setOf("route","tx","year","canRead","command","allowed")).isEmpty())
    }

    @Test fun searchesExactModelsAndEngineWithoutSelectingTruck(){
        assertEquals(19,MiniSpecialEquipmentReference.search("").size)
        assertEquals(1,MiniSpecialEquipmentReference.search("CatERpillar C7.1").size)
        assertEquals(1,MiniSpecialEquipmentReference.search("  perkins 1106D ").size)
        assertEquals(1,MiniSpecialEquipmentReference.search("Develon dx225lc-3").size)
        assertEquals(1,MiniSpecialEquipmentReference.search("PC200-10M0").size)
        assertEquals(1,MiniSpecialEquipmentReference.search("Volvo L180E").size)
        assertEquals(0,MiniSpecialEquipmentReference.search("unsupported equipment 999999").size)
    }

    @Test fun specialConnectorWarningsCannotBeSilentlyLost(){
        MiniSpecialEquipmentReference.entries.filter{it.evidence==SpecialEquipmentEvidence.SPECIAL}.forEach{
            assertTrue(it.details.contains("Не truck кабель!"))
            assertTrue(it.details.contains("G=CAN-H"))
            assertTrue(it.details.contains("F=CAN-L"))
            assertTrue(it.details.contains("250 кбит/с"))
        }
    }
}
