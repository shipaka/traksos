package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class TruckCatalogTest {
    @Test fun requestedBrandsArePresent() {
        val names = TruckCatalog.candidates.map { it.maker }
        assertTrue(names.containsAll(listOf("Volvo","MAN","Scania","Mercedes-Benz","Renault Trucks","DAF","IVECO","КамАЗ","МАЗ")))
        assertEquals(names.size, names.distinct().size)
        assertTrue(TruckCatalog.candidates.all { it.families.isNotEmpty() })
    }
    @Test fun transportIsNotPermissionToRead() {
        assertFalse(TruckCatalog.liveReadAllowed())
        assertEquals(2, VehicleKind.entries.size)
    }
}
