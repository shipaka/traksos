package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesCoolingReferenceTest {
    @Test fun shuttersSeparateGenerations(){
        val r=MercedesCoolingReference
        assertEquals("LIN 5",r.shutter(963,setOf("V2A","M7K"))!!.bus)
        assertEquals("A54/A55",r.shutter(964,setOf("V3K","M7K"))!!.controllers)
        assertEquals("LIN 17 (ASAM LIN 3)",r.shutter(963,setOf("V2B","M7K"))!!.bus)
        assertEquals("A54",r.shutter(964,setOf("V3L","M7K"))!!.controllers)
        assertNull(r.shutter(963,setOf("V2A")))
        assertNull(r.shutter(963,setOf("V2A","V2B","M7K")))
        assertNull(r.shutter(964,setOf("V2A","M7K")))
    }
    @Test fun exactEngineAndIntake(){
        val r=MercedesCoolingReference
        assertEquals("AR20.40-W-5614HA",r.fanRemovalDocument(963,"471.9",true))
        assertEquals("AR20.40-W-5614H",r.fanRemovalDocument(964,"473.9",false))
        assertNull(r.fanRemovalDocument(963,"473.9",true))
        assertNull(r.fanRemovalDocument(963,"471.9",null))
        assertEquals("AR20.40-W-5614MD",r.fanRemovalDocument(963,"936.9",null))
        assertNull(r.fanRemovalDocument(930,"471.9",false))
    }
    @Test fun existingCodesHaveSpecificChecks(){
        val r=MercedesCoolingReference
        val engine=BulletinFamily.MB_MP4_MCM
        val cpc=BulletinFamily.MB_WIS_CPC_2012
        assertEquals(8,r.fanCodes.size)
        assertEquals(3,r.pumpCodes.size)
        assertEquals(25,r.shutterCodes.size)
        for(code in r.fanCodes){
            assertNotNull(TruckBulletinCatalog.lookup(engine,code))
            assertTrue(MiniFullRepairCatalog.bulletin(engine,code)!!.checks.any{it.contains("максимальному охлаждению")})
        }
        for(code in r.pumpCodes){
            assertNotNull(TruckBulletinCatalog.lookup(engine,code))
            assertTrue(MiniFullRepairCatalog.bulletin(engine,code)!!.checks.any{it.contains("Y644")&&it.contains("Y631")})
        }
        for(code in r.shutterCodes){
            assertNotNull(TruckBulletinCatalog.lookup(cpc,code))
            assertTrue(MiniFullRepairCatalog.bulletin(cpc,code)!!.checks.any{it.contains("LIN 5")})
        }
    }
}
