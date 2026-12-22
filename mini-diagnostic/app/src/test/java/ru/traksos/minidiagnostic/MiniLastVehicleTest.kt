package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniLastVehicleTest{
    private val truck=mapOf("Mercedes-Benz" to listOf("Actros MP3","Actros MP4"))
    private val trailer=mapOf("Trailer" to listOf("Model A"))
    @Test fun exactCatalogueAndLocalIdentityOnly(){
        val last=MiniLastVehicle(VehicleKind.TRUCK,"Mercedes-Benz","Actros MP3","Тягач 1")
        assertTrue(MiniLastVehiclePolicy.valid(last,truck,trailer))
        assertTrue(MiniLastVehiclePolicy.valid(last.copy(localAlias=""),truck,trailer))
        assertFalse(MiniLastVehiclePolicy.valid(last.copy(model="Actros"),truck,trailer))
        assertFalse(MiniLastVehiclePolicy.valid(last.copy(localAlias="x|other"),truck,trailer))
        assertFalse(MiniLastVehiclePolicy.valid(last.copy(localAlias="x".repeat(49)),truck,trailer))
        assertTrue(MiniLastVehiclePolicy.valid(last.copy(year=2013),truck,trailer))
        assertFalse(MiniLastVehiclePolicy.valid(last.copy(year=1989),truck,trailer))
        val t=MiniLastVehicle(VehicleKind.TRAILER,"Trailer","Model A","")
        assertTrue(MiniLastVehiclePolicy.valid(t,truck,trailer))
        assertFalse(MiniLastVehiclePolicy.valid(t.copy(year=2013),truck,trailer))
        assertFalse(MiniLastVehiclePolicy.valid(t.copy(localAlias="Тягач 1"),truck,trailer))
        assertFalse(MiniLastVehiclePolicy.valid(t.copy(kind=VehicleKind.TRUCK),truck,trailer))
    }
}
