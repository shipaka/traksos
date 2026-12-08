package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class TruckFamilyReferenceCatalogTest {
    @Test fun allRowsAreUniqueAndSourced() {
        val all=TruckFamilyReferenceCatalog.entries+TruckFamilyReferenceCatalog.northAmericaVolvoExamples
        assertEquals(1722,all.size)
        assertEquals(all.size,all.map { it.id }.distinct().size)
        assertTrue(all.all { it.source.startsWith("https://") && it.scope.isNotBlank() })
    }
    @Test fun scaniaReferenceScopeAndCatalog() {
        val c=TruckFamilyReferenceCatalog
        assertEquals(19,c.entries.count{it.id.startsWith("scania-r1-")})
        assertTrue(c.modelReferences("Scania","124",TruckSystem.ENGINE).any{it.name=="EDC S6 HPI"})
        assertTrue(c.modelReferences("Scania","R Euro 6 2024+",TruckSystem.ENGINE).any{it.name=="EMS10"})
        assertTrue(MiniModelCoverageIndex.forTruck("Scania","124").scopedCodes.none{it.title==BulletinFamily.SCANIA_EMS_S6.title})
        assertTrue(c.modelReferences("Scania","124",TruckSystem.BRAKES).any{it.name=="EBS 2.2"})
        assertTrue(MiniModelCoverageIndex.forTruck("Scania","4 series").scopedCodes.any{it.title==BulletinFamily.SCANIA_RET_4_BLINK.title && it.count==17})
        assertTrue(MiniModelCoverageIndex.forTruck("Scania","R Euro 6 2024+").scopedCodes.none{it.title==BulletinFamily.SCANIA_RET_4_BLINK.title})
        assertTrue(MiniModelCoverageIndex.forTruck("Scania","124").scopedCodes.any{it.title==BulletinFamily.SCANIA_EBS2_BLINK.title && it.count==72})
        assertTrue(MiniModelCoverageIndex.forTruck("Scania","R Euro 6 2024+").scopedCodes.none{it.title==BulletinFamily.SCANIA_EBS2_BLINK.title})
        assertTrue(c.modelReferences("Scania","124",TruckSystem.SUSPENSION).any{it.name=="ELC gen 2.1"})
        assertTrue(c.modelReferences("Scania","R Euro 6 2024+",TruckSystem.BRAKES).none{it.name=="EBS 2.2"})
        assertTrue(MiniModelCoverageIndex.forTruck("Scania","R Euro 6 2024+").scopedCodes.none{it.title==BulletinFamily.SCANIA_EMS_S6.title})
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun scaniaR7ModernReferencesRemainCandidates() {
        val c=TruckFamilyReferenceCatalog
        assertEquals(86,c.entries.count{it.id.startsWith("scania-r7-")})
        assertTrue(c.modelReferences("Scania","R Euro 6 2024+",TruckSystem.TRANSMISSION).any{it.name=="TMS3"})
        assertTrue(c.modelReferences("Scania","G Euro 6 2024+",TruckSystem.TRANSMISSION).map{it.name}.containsAll(listOf("TMS2","TMS3")))
        assertTrue(c.modelReferences("Scania","G Super Euro 6 2024+",TruckSystem.BRAKES).map{it.name}.containsAll(listOf("BMS EBS7","BMS EBS9")))
        assertTrue(c.modelReferences("Scania","S Super Euro 6 2024+",TruckSystem.SUSPENSION).any{it.name=="SMS - ELC4"})
        assertTrue(c.modelReferences("Scania","124",TruckSystem.TRANSMISSION).none{it.name=="TMS3"})
        assertTrue(MiniModelCoverageIndex.forTruck("Scania","S Super Euro 6 2024+").scopedCodes.isEmpty())
        assertFalse(TruckCatalog.liveReadAllowed())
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
        assertEquals(setOf("CA6DM3-55E52","CA6SM4B51E61N (LNG)"),c.modelReferences("FAW","J7",TruckSystem.ENGINE).map{it.name}.toSet())
        assertEquals(listOf("MC13A"),c.modelReferences("SITRAK","C9H",TruckSystem.ENGINE).map{it.name})
        assertEquals(setOf("EBS 5.X (KWP)","EBS 5.X (UDS)"),c.modelReferences("Shacman","X3000",TruckSystem.BRAKES).map{it.name}.toSet())
    }
    @Test fun chinesePowertrainVariantsStayModelScoped(){
        val c=TruckFamilyReferenceCatalog
        assertEquals(setOf("CA12TAX160M","CA12TAX210M","CA12TAX230M"),
            c.modelReferences("FAW","J6",TruckSystem.TRANSMISSION).map{it.name}.toSet())
        assertEquals(setOf("CA12TAX265AR","ZF 12TX2621TD"),c.modelReferences("FAW","J7",TruckSystem.TRANSMISSION).map{it.name}.toSet())
        for(f in listOf("F3000","X5000","X6000")){
            assertEquals("Weichai / Cummins",c.modelReferences("Shacman",f,TruckSystem.ENGINE).single{it.type==TruckReferenceType.POWERTRAIN_FAMILY}.name)
            assertTrue(c.modelReferences("Shacman",f,TruckSystem.BRAKES).isEmpty())
        }
        assertEquals("FAST MT (10/12)",c.modelReferences("Shacman","F3000",TruckSystem.TRANSMISSION).single().name)
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun newMarketReferencesAreNotEcuSignatures() {
        val ids=setOf("КамАЗ","МАЗ","IVECO","SITRAK","HOWO","FAW","Shacman")
        val rows=TruckFamilyReferenceCatalog.entries.filter { it.maker in ids && !it.id.startsWith("r3-") && !it.id.startsWith("ru-r") && !it.id.startsWith("iveco-r1-") && !it.id.startsWith("iveco-r2-") && !it.id.startsWith("iveco-r3-") && it.id !in setOf("sitrak-c7h-edc17","sitrak-c7h-md1","sitrak-c7h-ebs3","sitrak-c7h-cbcu","sitrak-c7h-ecas","sitrak-c7h-traxon","shacman-x3000-edc7","shacman-x3000-edc17","shacman-x3000-ebs-kwp","shacman-x3000-ebs-uds","shacman-x3000-ecas2") }
        assertEquals(23,rows.size)
        assertTrue(rows.all { it.type==TruckReferenceType.POWERTRAIN_FAMILY })
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun expandedReferencesAreScopedAndNotLiveRoutes(){
        val c=TruckFamilyReferenceCatalog
        assertTrue(c.modelReferences("Dongfeng","DFL",TruckSystem.ENGINE).any{it.name=="EDC17 CV54"})
        assertTrue(c.modelReferences("Dongfeng","KL",TruckSystem.ENGINE).isEmpty())
        assertTrue(c.modelReferences("Ford Trucks","Cargo",TruckSystem.BRAKES).isEmpty())
        assertTrue(c.modelReferences("Hino","500",TruckSystem.ENGINE).any{it.name=="ECM J08E (CAN)"})
        assertTrue(c.modelReferences("Isuzu","F series",TruckSystem.ENGINE).any{it.name=="4HK1-TC"})
        assertTrue(c.modelReferences("Foton","Auman",TruckSystem.ENGINE).any{it.name.contains("J1708")})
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
