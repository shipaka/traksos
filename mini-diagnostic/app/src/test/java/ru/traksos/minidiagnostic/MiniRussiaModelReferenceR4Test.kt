package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniRussiaModelReferenceR4Test {
    @Test fun sourcesAndExactModelLinks() {
        val rows=TruckFamilyReferenceCatalog.entries.filter{it.id.startsWith("ru-r4-")}
        assertEquals(55,rows.size)
        assertEquals(11,rows.count{it.type==TruckReferenceType.CONTROL_UNIT_NAME})
        assertEquals(29,rows.flatMap{r->r.families.map{r.maker to it}}.distinct().size)
        assertEquals(rows.size,rows.map{it.id}.distinct().size)
        assertTrue(rows.all{it.scope.isNotBlank()&&it.source.startsWith("https://")&&it.families.isNotEmpty()})
        for (r in rows) for (model in r.families) {
            assertTrue(TruckCatalog.candidates.single{it.maker==r.maker}.families.contains(model))
            assertTrue(MiniModelCoverageIndex.forTruck(r.maker,model).hasLinkedEvidence)
        }
    }
    @Test fun variantsNeverInheritOtherModelControllers() {
        val c=TruckFamilyReferenceCatalog
        assertTrue(c.modelReferences("ГАЗ","ГАЗель NN",TruckSystem.BODY).any{it.name=="BCM A31R33.3765100"})
        assertTrue(c.modelReferences("ГАЗ","Соболь NN",TruckSystem.BODY).any{it.name=="UHM A31R33.3765X10"})
        assertTrue(c.modelReferences("ГАЗ","ГАЗель NEXT",TruckSystem.BODY).isEmpty())
        assertTrue(c.modelReferences("ГАЗ","Валдай",TruckSystem.BRAKES).any{it.name=="Bosch ABS 8.1"})
        assertTrue(c.modelReferences("Валдай","12",TruckSystem.BRAKES).isEmpty())
        assertTrue(c.modelReferences("Forland","8",TruckSystem.ENGINE).any{it.name=="ISF3.8s5154"})
        assertFalse(c.modelReferences("Forland","8",TruckSystem.ENGINE).any{it.name=="4F25TC"})
        assertTrue(c.modelReferences("Sollers","TR120",TruckSystem.TRANSMISSION).all{it.type==TruckReferenceType.POWERTRAIN_FAMILY})
        assertFalse(TruckCatalog.liveReadAllowed())
    }
}
