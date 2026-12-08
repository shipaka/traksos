package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniRussiaModelReferenceR7Test {
    @Test fun allR7RowsAreUniqueAndScoped() {
        val rows=RussiaTruckReferencesR7.entries
        assertEquals(283,rows.size)
        assertEquals(rows.size,rows.map{it.id}.distinct().size)
        assertEquals(rows.size,rows.map{listOf(it.maker,it.families.single(),it.system.name,it.name)}.distinct().size)
        assertEquals(157,rows.flatMap{r->r.families.map{r.maker to it}}.distinct().size)
        assertTrue(rows.all{it.id.startsWith("ru-r7-") && it.type==TruckReferenceType.POWERTRAIN_FAMILY && it.families.size==1 && it.source.startsWith("https://") && it.scope.isNotBlank()})
        assertTrue(rows.none{it.maker in setOf("PACCAR","Navistar","Detroit","Detroit Diesel")})
        for (r in rows) {
            val model=r.families.single()
            assertTrue(model in TruckCatalog.candidates.single{it.maker==r.maker}.families)
            assertTrue(r in TruckFamilyReferenceCatalog.modelReferences(r.maker,model,r.system))
            assertTrue(MiniModelCoverageIndex.forTruck(r.maker,model).hasLinkedEvidence)
        }
        assertFalse(TruckCatalog.liveReadAllowed())
    }
}
