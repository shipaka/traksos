package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesBatterySensorReferenceTest {
    @Test fun exactGenerationAndCockpit(){
        val r=MercedesBatterySensorReference
        assertEquals("LIN 2",r.route(963,setOf("V2A"))!!.bus)
        assertEquals("A7 SCA",r.route(964,setOf("V3K"))!!.controller)
        assertEquals("LIN 16 (ASAM LIN 2)",r.route(963,setOf("V2B","J6A"))!!.bus)
        assertEquals("A151 IC",r.route(964,setOf("V2J","J6B"))!!.display)
        assertEquals("A151 IC",r.route(963,setOf("V2F","J6C"))!!.display)
        assertNull(r.route(963,setOf("V2A","Z3L")))
        assertNull(r.route(963,setOf("V2A","V2B")))
        assertNull(r.route(964,setOf("V2A")))
        assertNull(r.route(963,setOf("V2B")))
        assertNull(r.route(963,setOf("V2B","J6A","J6B")))
        assertNull(r.route(930,setOf("V2A")))
    }
    @Test fun distinctSensorAndFastenerScopes(){
        val r=MercedesBatterySensorReference
        val kro=r.sensorVariant(963,setOf("E0C"))!!
        val hella=r.sensorVariant(964,setOf("E0D"))!!
        assertTrue(kro.replaceTogether)
        assertFalse(hella.replaceTogether)
        assertEquals(listOf(7,15),kro.fasteners.map{it.torqueNm})
        assertEquals(listOf(7,12,12),hella.fasteners.map{it.torqueNm})
        assertNull(r.sensorVariant(963,emptySet()))
        assertNull(r.sensorVariant(963,setOf("E0C","E0D")))
        assertNull(r.sensorVariant(930,setOf("E0C")))
    }
    @Test fun exactScaDtcCards(){
        val r=MercedesBatterySensorReference
        assertEquals(9,r.scaIbsCodes.size)
        val family=BulletinFamily.MB_WIS_SCA_BM963_964
        for(code in r.scaIbsCodes){
            assertNotNull(TruckBulletinCatalog.lookup(family,code))
            val card=MiniFullRepairCatalog.bulletin(family,code)!!
            assertTrue(card.checks.any{it.contains("G1a")&&it.contains("LIN 2")})
            assertTrue(card.checks.any{it.contains("20 пусков")})
            assertTrue(card.wiring!!.contains("VIN"))
            assertFalse(card.originalPageReviewed)
        }
        assertTrue(r.scaChecks("78F2F3").any{it.contains("осциллограмм")})
        assertTrue(r.scaChecks("77F2E3").any{it.contains("мультиметр")})
        assertTrue(r.scaChecks("C0F2E3").isEmpty())
    }
}
