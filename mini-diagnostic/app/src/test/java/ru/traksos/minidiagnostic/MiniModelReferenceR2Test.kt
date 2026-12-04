package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniModelReferenceR2Test {
    @Test fun sourceScopedRowsAreUniqueAndPresent(){
        val rows=TruckFamilyReferenceCatalog.entries.filter{it.id.startsWith("r2-")}
        assertEquals(90,rows.size)
        assertEquals(rows.size,rows.map{it.id}.distinct().size)
        assertTrue(rows.all{it.scope.isNotBlank()&&it.source.startsWith("https://")})
        assertTrue(TruckFamilyReferenceCatalog.modelReferences("MAN","TGA",TruckSystem.ENGINE).any{it.name=="EDC MS 6.1"})
        assertTrue(TruckFamilyReferenceCatalog.modelReferences("DAF","LF55",TruckSystem.VEHICLE_CONTROL).any{it.name=="VIC-3 Lite"})
        assertTrue(TruckFamilyReferenceCatalog.modelReferences("Volvo","FH12",TruckSystem.ENGINE).any{it.name=="D12D"})
        assertFalse(TruckFamilyReferenceCatalog.modelReferences("Volvo","FH16",TruckSystem.ENGINE).any{it.name=="D12D"})
        assertTrue(TruckFamilyReferenceCatalog.modelReferences("Renault Trucks","Midlum",TruckSystem.TRANSMISSION).any{it.name=="WTEC III Allison"})
        assertFalse(TruckCatalog.liveReadAllowed())
    }
}
