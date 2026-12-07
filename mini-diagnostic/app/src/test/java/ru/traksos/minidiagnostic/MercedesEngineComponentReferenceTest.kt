package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesEngineComponentReferenceTest {
    @Test fun exactSerialVariants(){
        val e=MercedesEngineComponentReference
        assertEquals(13,e.entries.size)
        assertEquals(11,e.entries.map{it.id}.distinct().size)
        assertEquals("gf4750w4100h",e.fuelVariant("B602","471.9",32690)!!.document)
        assertEquals("gf4750w4100hc",e.fuelVariant("B602","471.9",32691)!!.document)
        assertEquals("gf4750w4110h",e.fuelVariant("B638","471.9",32690)!!.document)
        assertEquals("gf4750w4110hc",e.fuelVariant("B638","471.9",32691)!!.document)
        assertNull(e.fuelVariant("B602","471.9",null))
        assertNull(e.fuelVariant("B602","471.9",0))
        assertNull(e.fuelVariant("B602","936.9",12345))
        assertEquals("gf4750w4100hc",e.fuelVariant("B602","470.9",null)!!.document)
        assertNull(e.fuelVariant("B622","471.9",32691))
    }
    @Test fun componentFactsStayScoped(){
        val e=MercedesEngineComponentReference
        val m=BulletinFamily.MB_MP4_MCM
        val sync=MiniFullRepairCatalog.bulletin(m,"7C0202")!!
        assertTrue(sync.measurements.any{it.contains("18°")&&it.contains("не допуск фаз")})
        assertTrue(sync.measurements.any{it.contains("Активный Hall")})
        val fuel=MiniFullRepairCatalog.bulletin(m,"5E0003")!!
        assertTrue(fuel.measurements.any{it.contains("5 В DC")})
        assertTrue(fuel.checks.any{it.contains("032690")})
        assertTrue(fuel.checks.any{it.contains("032691")})
        assertTrue(MiniFullRepairCatalog.bulletin(m,"460A03")!!.measurements.any{it.contains("Два электрически независимых")})
        val pedal=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_WIS_CPC_2012,"5B0002")!!
        assertTrue(pedal.measurements.any{it.contains("противофазными PWM")})
        assertTrue(e.forRow(TruckBulletinCatalog.lookup(BulletinFamily.MB_LEGACY_MR,"0308")!!).isEmpty())
        assertFalse(e.candidate("Mercedes-Benz","Atego 3"))
        assertFalse(e.networkCandidate("Mercedes-Benz","Actros 4"))
        assertTrue(e.networkCandidate("Mercedes-Benz","Actros 5"))
        assertTrue(e.entries.single{it.id=="B611"}.scope.contains("M5Z"))
        assertFalse(sync.originalPageReviewed)
        assertEquals(0,MiniModelCoverageIndex.forTruck("Mercedes-Benz","Actros 5").scopedManualCodes)
    }
}
