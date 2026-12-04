package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniModelReferenceR3Test {
    @Test fun allNewRowsScopedAndSourced(){
        val rows=TruckFamilyReferenceCatalog.entries.filter{it.id.startsWith("r3-")}
        assertEquals(157,rows.size)
        assertEquals(rows.size,rows.map{it.id}.distinct().size)
        assertTrue(rows.all{it.scope.isNotBlank()&&it.source.startsWith("https://")&&it.families.isNotEmpty()})
        assertTrue(TruckFamilyReferenceCatalog.modelReferences("МАЗ","6501",TruckSystem.ENGINE).any{it.name=="EDC 7 C32"})
        assertFalse(TruckFamilyReferenceCatalog.modelReferences("МАЗ","6430",TruckSystem.ENGINE).any{it.name=="EDC 7 C32"})
        assertTrue(TruckFamilyReferenceCatalog.modelReferences("Shacman","H3000",TruckSystem.BRAKES).any{it.name=="EBS 5.X (UDS)"})
        assertTrue(TruckFamilyReferenceCatalog.modelReferences("Foton","Auman EST",TruckSystem.ENGINE).any{it.name=="ECM Cummins SAE J1939"})
        assertFalse(TruckFamilyReferenceCatalog.modelReferences("Foton","Aumark",TruckSystem.ENGINE).any{it.name=="ECM Cummins SAE J1939"})
        assertTrue(TruckFamilyReferenceCatalog.modelReferences("Hino","500",TruckSystem.ENGINE).any{it.name=="ECM J08E (K-line)"})
        assertFalse(TruckFamilyReferenceCatalog.modelReferences("Hino","300",TruckSystem.ENGINE).any{it.name=="ECM J08E (K-line)"})
        assertFalse(TruckCatalog.liveReadAllowed())
    }
}
