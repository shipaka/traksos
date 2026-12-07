package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniRussiaModelReferenceR8Test {
    @Test fun allR8RowsAreUniqueScopedAndLinked() {
        val rows=RussiaTruckReferencesR8.entries
        assertEquals(109,rows.size)
        assertEquals(47,rows.count{it.type==TruckReferenceType.CONTROL_UNIT_NAME})
        assertEquals(62,rows.count{it.type==TruckReferenceType.POWERTRAIN_FAMILY})
        assertEquals(rows.size,rows.map{it.id}.distinct().size)
        assertEquals(rows.size,rows.map{listOf(it.maker,it.families.single(),it.system.name,it.name)}.distinct().size)
        val keys=rows.flatMap{r->r.families.map{r.maker to it}}.toSet()
        assertEquals(46,keys.size)
        // Compare with the original R8 baseline, before independent Volvo workshop stages.
        // Later scoped references can legitimately enrich these same four Volvo model keys.
        val priorKeys=TruckFamilyReferenceCatalog.entries.filterNot{it.id.startsWith("ru-r8-") || it.id.startsWith("ru-r9-") || it.id.startsWith("volvo-current-") || it.id.startsWith("volvo-historic-") || it.id.startsWith("volvo-regional-")}
            .flatMap{r->r.families.map{r.maker to it}}.toSet()
        assertTrue(keys.intersect(priorKeys).isEmpty())
        assertTrue(rows.all{it.id.startsWith("ru-r8-") && it.families.size==1 &&
            it.source.startsWith("https://") && it.scope.isNotBlank()})
        assertTrue(rows.none{it.maker in setOf("PACCAR","Navistar","Detroit","Detroit Diesel")})
        for(r in rows) {
            val model=r.families.single()
            assertTrue(model in TruckCatalog.candidates.single{it.maker==r.maker}.families)
            assertTrue(r in TruckFamilyReferenceCatalog.modelReferences(r.maker,model,r.system))
            assertTrue(MiniModelCoverageIndex.forTruck(r.maker,model).hasLinkedEvidence)
            assertFalse(MiniModelCoverageIndex.forTruck(r.maker,model).liveVerified)
        }
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun exactSystemAndVariantScopeIsPreserved() {
        val c=TruckFamilyReferenceCatalog
        fun names(maker:String,model:String,system:TruckSystem)=c.modelReferences(maker,model,system).map{it.name}
        assertTrue(names("HOWO","NX",TruckSystem.ENGINE).contains("EDC MD1 CE868"))
        assertTrue(names("SITRAK","C5H",TruckSystem.ENGINE).contains("EDC 17 CV44"))
        assertTrue(names("FAW","CA3310",TruckSystem.BRAKES).contains("WABCO ABS"))
        assertFalse(RussiaTruckReferencesR8.entries.any{it.maker=="SITRAK" && "T7H" in it.families})
        assertTrue(c.modelReferences("Foton","M12",TruckSystem.TRANSMISSION)
            .all{it.type==TruckReferenceType.POWERTRAIN_FAMILY})
    }
}
