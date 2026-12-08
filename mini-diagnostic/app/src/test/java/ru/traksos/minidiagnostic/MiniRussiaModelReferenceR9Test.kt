package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniRussiaModelReferenceR9Test {
    @Test fun allR9RowsAreScopedAndNoExactDuplicates() {
        val rows=RussiaTruckReferencesR9.entries
        val older=TruckFamilyReferenceCatalog.entries.filterNot{it.id.startsWith("ru-r9-")}
        val oldKeys=older.flatMap{r->r.families.map{r.maker to it}}.toSet()
        val r9Keys=rows.flatMap{r->r.families.map{r.maker to it}}.toSet()
        val special=r9Keys.filter{(maker,model)->maker=="КамАЗ" && KamazModelReference.documentedModelCandidates(model).isNotEmpty()}.toSet()
        assertEquals(173,rows.size)
        assertEquals(44,rows.count{it.type==TruckReferenceType.CONTROL_UNIT_NAME})
        assertEquals(129,rows.count{it.type==TruckReferenceType.POWERTRAIN_FAMILY})
        assertEquals(43,r9Keys.size)
        assertEquals(31,(r9Keys-oldKeys-special).size)
        assertEquals(rows.size,rows.map{it.id}.distinct().size)
        assertEquals(rows.size,rows.map{listOf(it.maker,it.families.single(),it.system.name,it.name)}.distinct().size)
        assertTrue(rows.all{it.id.startsWith("ru-r9-")&&it.families.size==1&&it.source.startsWith("https://")&&it.scope.isNotBlank()})
        assertTrue(rows.none{it.maker in setOf("PACCAR","Navistar","Detroit","Detroit Diesel")})
        for(r in rows) {
            val model=r.families.single()
            assertTrue(model in TruckCatalog.candidates.single{it.maker==r.maker}.families)
            assertFalse(older.any{it.maker==r.maker&&model in it.families&&it.system==r.system&&it.name.equals(r.name,true)})
            assertTrue(r in TruckFamilyReferenceCatalog.modelReferences(r.maker,model,r.system))
            assertTrue(MiniModelCoverageIndex.forTruck(r.maker,model).hasLinkedEvidence)
            assertFalse(MiniModelCoverageIndex.forTruck(r.maker,model).liveVerified)
        }
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun generationsAndIsuzuMainMergeRemainScoped() {
        val c=TruckFamilyReferenceCatalog
        fun names(maker:String,model:String,system:TruckSystem)=c.modelReferences(maker,model,system).map{it.name}
        assertTrue(names("КамАЗ","65659",TruckSystem.TRANSMISSION).contains("F12JZ24DD"))
        assertTrue(names("КамАЗ","65657",TruckSystem.ENGINE).contains("КАМАЗ 689.510-400"))
        assertTrue(names("IVECO","Trakker",TruckSystem.BRAKES).contains("EBS 2 SMART"))
        assertTrue(names("IVECO","EuroTech",TruckSystem.ENGINE).contains("EDC MS6.2"))
        assertFalse(names("IVECO","EuroTech",TruckSystem.ENGINE).contains("EDC 17 CV41 + Denox 2.2"))
        assertEquals(11,c.entries.count{it.id.startsWith("isuzu-na-")||it.id.startsWith("isuzu-ph-")})
        assertEquals(33,IsuzuNReference.entries.size)
    }
}
