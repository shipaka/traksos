package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniRussiaModelReferenceR5Test {
    @Test fun exactScopedReferencesAreAvailable() {
        val rows=TruckFamilyReferenceCatalog.entries.filter{it.id.startsWith("ru-r5-")}
        assertEquals(56,rows.size)
        assertEquals(6,rows.count{it.type==TruckReferenceType.CONTROL_UNIT_NAME})
        assertEquals(26,rows.flatMap{r->r.families.map{r.maker to it}}.distinct().size)
        assertEquals(rows.size,rows.map{it.id}.distinct().size)
        assertTrue(rows.all{it.scope.isNotBlank()&&it.source.startsWith("https://")&&it.families.size==1})
        for(r in rows) for(m in r.families) {
            assertTrue(m in TruckCatalog.candidates.single{it.maker==r.maker}.families)
            assertTrue(MiniModelCoverageIndex.forTruck(r.maker,m).hasLinkedEvidence)
        }
    }
    @Test fun avoidCrossModelAndUnsupportedControllerClaims() {
        val c=TruckFamilyReferenceCatalog
        fun has(maker:String,model:String,system:TruckSystem,name:String)=c.modelReferences(maker,model,system).any{it.name==name}
        assertTrue(has("JAC","N350",TruckSystem.ENGINE,"WP10.350E53"))
        assertFalse(has("JAC","N410",TruckSystem.ENGINE,"WP10.350E53"))
        assertTrue(has("Dongfeng","C120",TruckSystem.TRANSMISSION,"8JS75TC"))
        assertTrue(has("Dongfeng","C120L",TruckSystem.TRANSMISSION,"C6J55T"))
        assertFalse(has("Dongfeng","C120L",TruckSystem.TRANSMISSION,"8JS75TC"))
        assertTrue(has("FAW","J7",TruckSystem.ENGINE,"CA6SM4B51E61N (LNG)"))
        assertFalse(has("FAW","J6P",TruckSystem.ENGINE,"CA6SM4B51E61N (LNG)"))
        assertTrue(has("Hyundai","Xcient",TruckSystem.ENGINE,"EDC D6CL"))
        assertFalse(has("Hyundai","Mighty",TruckSystem.ENGINE,"EDC D6CL"))
        assertTrue(c.modelReferences("JAC","N350",TruckSystem.TRANSMISSION).all{it.type==TruckReferenceType.POWERTRAIN_FAMILY})
        assertFalse(TruckCatalog.liveReadAllowed())
    }
}
