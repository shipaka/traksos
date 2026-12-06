package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class RussiaTruckSelectionTest {
    @Test fun russianMarketMakesAndModelsAppearInActualSelector() {
        val examples = mapOf(
            "КамАЗ" to listOf("54901", "Компас 9", "5320"),
            "МАЗ" to listOf("5440", "6312", "54322"),
            "Урал" to listOf("4320", "С35510"),
            "ГАЗ" to listOf("ГАЗон NEXT", "3309"),
            "Валдай" to listOf("45", "12"),
            "Sollers" to listOf("TR80", "TR120"),
            "Shacman" to listOf("F3000", "X6000", "SX32586V384"),
            "SITRAK" to listOf("C7H", "C7H MAX"),
            "HOWO" to listOf("T5G", "A7"),
            "FAW" to listOf("J6L", "J7"),
            "Dongfeng" to listOf("GX", "C120N"),
            "JAC" to listOf("N120", "N350X"),
            "Foton" to listOf("Auman EST-A", "S120"),
            "Volvo" to listOf("FH", "FH4"),
            "Scania" to listOf("R", "4 series"),
            "MAN" to listOf("TGX", "F2000"),
            "Mercedes-Benz" to listOf("Actros", "Actros MP4"),
            "Renault Trucks" to listOf("Premium", "Kerax"),
            "DAF" to listOf("XF", "XF 106"),
            "IVECO" to listOf("Stralis", "Eurocargo"),
            "Isuzu" to listOf("Elf", "Forward"),
            "Hino" to listOf("300", "Ranger"),
            "Mitsubishi Fuso" to listOf("Canter", "Fighter"),
            "Hyundai" to listOf("HD78", "Xcient"),
            "Daewoo" to listOf("Novus"),
            "JMC" to listOf("Carrying"),
            "Forland" to listOf("8"),
            "Ambertruck" to listOf("JL")
        )
        for ((make, models) in examples) {
            val actual = TruckCatalog.candidates.single { it.maker == make }
            for (model in models) {
                assertTrue("$make $model missing", actual.families.any { it.equals(model, true) })
            }
        }
    }

    @Test fun selectionExpansionPreservesAllPreviouslyAvailableLabels() {
        val previous = MiniTruckRegistry.merge(TruckCatalog.curatedCandidates)
        for (make in previous) {
            val actual = TruckCatalog.candidates.single { it.maker == make.maker }
            for (model in make.families) {
                assertTrue("${make.maker}: previous exact label $model lost", model in actual.families)
            }
        }
        assertTrue(TruckCatalog.candidates.size > previous.size)
    }

    @Test fun newEntriesAreUniqueAndDoNotEnableLiveRead() {
        assertEquals(TruckCatalog.candidates.size, TruckCatalog.candidates.map { it.maker }.distinct().size)
        for (entry in TruckCatalog.candidates) {
            assertEquals(entry.families.size, entry.families.map { it.lowercase(java.util.Locale.ROOT) }.distinct().size)
        }
        val excluded = setOf("paccar", "navistar", "detroit", "detroit diesel", "international", "kenworth", "peterbilt")
        assertTrue(RussiaTruckSelection.candidates.none { it.maker.lowercase(java.util.Locale.ROOT) in excluded })
        assertFalse(TruckCatalog.liveReadAllowed())
    }
}
