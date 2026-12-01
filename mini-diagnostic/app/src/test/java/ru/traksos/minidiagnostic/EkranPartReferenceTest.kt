package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class EkranPartReferenceTest{
    @Test fun exactPrintedCatalogScope(){
        assertEquals(13,EkranPartReference.entries.size)
        val a=MiniPartCatalog.lookup(VehicleKind.TRUCK,"адюи.453633.016-04").single()
        assertEquals("Экран",a.maker)
        assertTrue(a.variant.contains("CAN"))
        assertTrue(EkranPartReference.notes(a).any{it.contains("не доказывает CAN-диагностику")})
        assertTrue(MiniPartCatalog.lookup(VehicleKind.TRAILER,a.part).isEmpty())
        assertTrue(MiniPartCatalog.lookup(VehicleKind.TRUCK,"АДЮИ.453633.016-99").isEmpty())
        assertTrue(MiniPartCatalog.lookup(VehicleKind.TRUCK,"ADUI.453633.016").isEmpty())
        assertTrue(MiniPartCatalog.lookup(VehicleKind.TRUCK,"АДЮИ.453633.016-07").isEmpty())
        val b=MiniPartCatalog.lookup(VehicleKind.TRAILER,"АДЮИ.453633.024").single()
        assertTrue(b.variant.contains("4S/4M"))
        assertTrue(MiniPartCatalog.lookup(VehicleKind.TRUCK,b.part).isEmpty())
        assertTrue(EkranPartReference.notes(b).none{it.contains("9141")})
    }
    @Test fun sorlSuspensionAndTruckAbsSeparate(){
        val e=MiniPartCatalog.lookup(VehicleKind.TRUCK,"36290300350").single()
        assertEquals("ECAS",e.family)
        assertEquals("ABS",MiniPartCatalog.lookup(VehicleKind.TRUCK,"CM-0351200").single().family)
        assertTrue(MiniPartCatalog.lookup(VehicleKind.TRAILER,e.part).isEmpty())
    }
}
