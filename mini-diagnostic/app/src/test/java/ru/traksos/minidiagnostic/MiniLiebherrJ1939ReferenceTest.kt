package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniLiebherrJ1939ReferenceTest {
    @Test fun eightCivilEquipmentRowsAreSearchableAndNeverAnOffer() {
        val rows=MiniSpecialEquipmentReference.search("Liebherr")
        assertEquals(8,rows.size)
        assertTrue(rows.all { it.evidence==SpecialEquipmentEvidence.REFERENCE &&
            it.source.startsWith("https://") && it.details.contains("DM1/DM2") })
        assertEquals(8,rows.map { it.model }.distinct().size)
        assertTrue(MiniSpecialEquipmentReference.search("Liebherr D936").any { it.details.contains("ISO9141") })
        assertTrue(MiniSpecialEquipmentReference.search("Liebherr D936").any { it.details.contains("SCR") })
        assertTrue(MiniSpecialEquipmentReference.search("Liebherr ECU3").any { it.details.contains("CAN3 диагностика 500") })
        assertTrue(MiniSpecialEquipmentReference.search("Liebherr D9508").any { it.details.contains("CAN датчиков DEF") })
        assertTrue(MiniSpecialEquipmentReference.search("Liebherr HS8100").single().details.contains("CAN-G3 OBD"))
        assertTrue(MiniSpecialEquipmentReference.search("Liebherr LH150").single().details.contains("X47"))
    }

    @Test fun newK5ReferencesDoNotTransferAcrossModels() {
        for(model in listOf("54901","К5")) {
            val rows=MiniJ1939CivilReference.forModel("КамАЗ",model)
            val added=rows.filter{it.configuration.contains("910.10") || it.configuration.contains("A13 10884367")}
            assertEquals(2,added.size)
            assertTrue(added.all{it.limitation.contains("DM1/DM2") && it.period.contains("не MY")})
            val wiring=added.single{it.configuration.contains("A13")}
            assertTrue(wiring.finding.contains("W544/W545 через X210"))
            assertTrue(wiring.limitation.contains("не распиновка OBD16"))
            assertEquals(" · SAE: справка",MiniJ1939CivilReference.selectionNote("КамАЗ",model))
            assertTrue(MiniJ1939CivilReference.text("КамАЗ",model).contains("не подтверждает подключение"))
        }
        assertFalse(MiniJ1939CivilReference.text("КамАЗ","5490").contains("A13 10884367"))
        assertFalse(MiniJ1939CivilReference.text("КамАЗ","Компас 9").contains("W544/W545"))
        assertTrue(MiniJ1939CivilReference.forModel("Liebherr","D936").isEmpty())
        assertFalse(MiniJ1939CivilReference.additions.any{it.maker=="Liebherr"})
    }
}
