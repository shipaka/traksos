package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniPartModuleIndexTest {
    @Test fun everyPartLinkIsReversibleAndScoped(){
        MiniPartCatalog.entries.forEach { row ->
            val linked=MiniPartModuleIndex.targetsFor(row)
            if(row.vehicle!=VehicleKind.TRAILER || row.role in setOf(PartRole.SLAVE,PartRole.KIT))assertTrue(linked.isEmpty())
            linked.forEach { target ->
                assertEquals(row.maker,target.maker)
                assertTrue(MiniPartModuleIndex.partsFor(target.id).contains(row))
                assertTrue(row.family==target.model || target.id in CatalogModuleParts.targetIds(row.part))
            }
        }
        CoverageRoadmap.targets.forEach { target ->
            MiniPartModuleIndex.partsFor(target.id).forEach { row ->
                assertTrue(MiniPartModuleIndex.targetsFor(row).contains(target))
            }
            assertTrue(MiniPartModuleIndex.catalogNumbers(target.id).all{it.targetId==target.id})
        }
    }
    @Test fun generationsAreNotInterchangeable(){
        val row=MiniPartCatalog.lookup(VehicleKind.TRAILER,"820023001").single()
        assertTrue(MiniPartModuleIndex.targetsFor(row).any{it.id=="haldex-eb2"})
        assertFalse(MiniPartModuleIndex.targetsFor(row).any{it.id=="haldex-eb1"})
        assertTrue(MiniPartModuleIndex.partsFor("haldex-eb2").contains(row))
        assertTrue(MiniPartModuleIndex.partsFor("not-a-target").isEmpty())
        assertTrue(MiniPartModuleIndex.catalogNumbers("not-a-target").isEmpty())
        val slave=MiniPartCatalog.lookup(VehicleKind.TRAILER,"810011001").single()
        assertTrue(MiniPartModuleIndex.targetsFor(slave).isEmpty())
    }
}
