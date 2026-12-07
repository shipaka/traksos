package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniRussiaModelReferenceR6Test {
    @Test fun allR6RowsAreExactScopedAndSourced() {
        val rows=RussiaTruckReferencesR6.entries
        assertEquals(351,rows.size)
        assertEquals(210,rows.flatMap{r->r.families.map{r.maker to it}}.distinct().size)
        assertEquals(rows.size,rows.map{it.id}.distinct().size)
        assertEquals(rows.size,rows.map{listOf(it.maker,it.families.single(),it.system.name,it.name)}.distinct().size)
        // The R6 historical delta predates the independent Scania R1–R13 workshop package.
        // Current membership and uniqueness are still checked below.
        val old=TruckFamilyReferenceCatalog.entries.filterNot{it.id.startsWith("ru-r6-") || it.id.startsWith("ru-r7-") || it.id.startsWith("ru-r8-") || it.id.startsWith("ru-r9-") || it.id.startsWith("scania-r")}
        val oldKeys=old.flatMap{r->r.families.map{r.maker to it}}.toSet()
        val r6Keys=rows.flatMap{r->r.families.map{r.maker to it}}.toSet()
        val specialKeys=r6Keys.filter{(maker,model)->maker=="КамАЗ" && KamazModelReference.documentedModelCandidates(model).isNotEmpty()}.toSet()
        assertEquals(205,(r6Keys-oldKeys-specialKeys).size)
        assertTrue(rows.all{it.id.startsWith("ru-r6-")&&it.families.size==1&&it.scope.isNotBlank()&&it.source.startsWith("https://")&&it.type==TruckReferenceType.POWERTRAIN_FAMILY})
        for (r in rows) {
            val model=r.families.single()
            assertTrue(model in TruckCatalog.candidates.single{it.maker==r.maker}.families)
            assertTrue(r in TruckFamilyReferenceCatalog.modelReferences(r.maker,model,r.system))
            assertTrue(MiniModelCoverageIndex.forTruck(r.maker,model).hasLinkedEvidence)
        }
    }

    @Test fun generationsAndMechanicalSystemsDoNotBecomeEcuProfiles() {
        val c=TruckFamilyReferenceCatalog
        fun names(maker:String,model:String,system:TruckSystem)=c.modelReferences(maker,model,system).map{it.name}
        assertTrue(names("Scania","R450",TruckSystem.ENGINE).any{it.contains("DC13")})
        assertFalse(names("Scania","R450",TruckSystem.ENGINE).any{it.contains("DC16")})
        assertTrue(names("Mercedes-Benz","1840",TruckSystem.ENGINE).any{it.contains("OM 457 LA (Axor I")})
        assertTrue(names("Mercedes-Benz","1840",TruckSystem.ENGINE).any{it.contains("OM 541 LA (Actros I")})
        assertTrue(names("КамАЗ","4310",TruckSystem.ENGINE).contains("740 (Euro-0)"))
        assertTrue(names("Урал","9593",TruckSystem.TRANSMISSION).contains("16JS200T"))
        assertTrue(RussiaTruckReferencesR6.entries.none{it.maker in setOf("PACCAR","Navistar","Detroit","Detroit Diesel")})
        assertFalse(TruckCatalog.liveReadAllowed())
    }
}
