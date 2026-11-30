package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class TruckFamilyReferenceCatalogTest {
    @Test fun allRowsAreUniqueAndSourced() {
        val all=TruckFamilyReferenceCatalog.entries+TruckFamilyReferenceCatalog.northAmericaVolvoExamples
        assertEquals(14,all.size)
        assertEquals(all.size,all.map { it.id }.distinct().size)
        assertTrue(all.all { it.source.startsWith("https://") && it.scope.isNotBlank() })
    }
    @Test fun documentedFamiliesAreExactCatalogEntries() {
        for(row in TruckFamilyReferenceCatalog.entries) {
            val maker=TruckCatalog.candidates.single { it.maker==row.maker }
            assertTrue(row.families.all { it in maker.families })
        }
    }
    @Test fun noCrossModelOrSystemMatches() {
        val c=TruckFamilyReferenceCatalog
        assertTrue(c.modelReferences("Volvo","FH",TruckSystem.TRANSMISSION).any { it.name=="I-Shift" })
        assertTrue(c.modelReferences("Volvo","FL",TruckSystem.TRANSMISSION).isEmpty())
        assertTrue(c.modelReferences("DAF","XF",TruckSystem.BRAKES).isEmpty())
    }
    @Test fun generalReferencesAreSeparateFromModelMatches() {
        val c=TruckFamilyReferenceCatalog
        assertTrue(c.modelReferences("Renault Trucks","T",TruckSystem.TRANSMISSION).isEmpty())
        assertEquals(setOf("renault-tecu","renault-gcu"),
            c.manufacturerReferences("Renault Trucks",TruckSystem.TRANSMISSION).map { it.id }.toSet())
    }
    @Test fun northAmericanCodesNeverAppearInEuropeanSelection() {
        val c=TruckFamilyReferenceCatalog
        assertEquals(2,c.northAmericaVolvoExamples.size)
        assertTrue(c.manufacturerReferences("Volvo",TruckSystem.ENGINE).isEmpty())
        assertTrue(c.modelReferences("Volvo","FH",TruckSystem.BRAKES).isEmpty())
        assertFalse(TruckCatalog.liveReadAllowed())
    }
}
