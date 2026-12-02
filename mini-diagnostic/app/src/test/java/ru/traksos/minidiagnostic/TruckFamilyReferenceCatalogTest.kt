package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class TruckFamilyReferenceCatalogTest {
    @Test fun allRowsAreUniqueAndSourced() {
        val all=TruckFamilyReferenceCatalog.entries+TruckFamilyReferenceCatalog.northAmericaVolvoExamples
        assertEquals(37,all.size)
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
    @Test fun newMarketReferencesDoNotGeneralizeAcrossFamilies() {
        val c=TruckFamilyReferenceCatalog
        assertEquals(listOf("КАМАЗ-910"),c.modelReferences("КамАЗ","К5",TruckSystem.ENGINE).map { it.name })
        assertTrue(c.modelReferences("КамАЗ","К3",TruckSystem.ENGINE).isEmpty())
        assertEquals(3,c.modelReferences("FAW","J6",TruckSystem.ENGINE).size)
        assertTrue(c.modelReferences("FAW","J7",TruckSystem.ENGINE).isEmpty())
        assertTrue(c.modelReferences("SITRAK","C9H",TruckSystem.ENGINE).isEmpty())
        assertTrue(c.modelReferences("Shacman","X3000",TruckSystem.BRAKES).isEmpty())
    }
    @Test fun chinesePowertrainVariantsStayModelScoped(){
        val c=TruckFamilyReferenceCatalog
        assertEquals(setOf("CA12TAX160M","CA12TAX210M","CA12TAX230M"),
            c.modelReferences("FAW","J6",TruckSystem.TRANSMISSION).map{it.name}.toSet())
        assertTrue(c.modelReferences("FAW","J7",TruckSystem.TRANSMISSION).isEmpty())
        for(f in listOf("F3000","X5000","X6000")){
            assertEquals("Weichai / Cummins",c.modelReferences("Shacman",f,TruckSystem.ENGINE).single().name)
            assertTrue(c.modelReferences("Shacman",f,TruckSystem.BRAKES).isEmpty())
        }
        assertEquals("FAST MT (10/12)",c.modelReferences("Shacman","F3000",TruckSystem.TRANSMISSION).single().name)
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun newMarketReferencesAreNotEcuSignatures() {
        val ids=setOf("КамАЗ","МАЗ","IVECO","SITRAK","HOWO","FAW","Shacman")
        val rows=TruckFamilyReferenceCatalog.entries.filter { it.maker in ids }
        assertEquals(23,rows.size)
        assertTrue(rows.all { it.type==TruckReferenceType.POWERTRAIN_FAMILY })
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun northAmericanCodesNeverAppearInEuropeanSelection() {
        val c=TruckFamilyReferenceCatalog
        assertEquals(2,c.northAmericaVolvoExamples.size)
        assertTrue(c.manufacturerReferences("Volvo",TruckSystem.ENGINE).isEmpty())
        assertTrue(c.modelReferences("Volvo","FH",TruckSystem.BRAKES).isEmpty())
        assertFalse(TruckCatalog.liveReadAllowed())
    }
}
