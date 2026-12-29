package ru.traksos.minidiagnostic

import org.junit.Test
import org.junit.Assert.*

class MiniProfileIndexTest {
    private val all=MiniProfileIndex.rows
    @Test fun variantInventoryAndAddressBoundaries(){
        assertEquals(640,all.size)
        assertEquals(528,all.map{it.name}.distinct().size)
        assertEquals(640,all.distinctBy{listOf(it.name,it.sim,it.key,it.pattern)}.size)
        assertEquals(603,MiniProfileIndex.find("").size)
        assertEquals(155,all.count{it.state=="mid"})
        assertEquals(16,all.count{it.state=="k3"})
        assertEquals(46,all.count{it.state=="match"})
        assertTrue(MiniProfileIndex.find("TGX 9C").any{it.role.contains("Airtronic")})
        assertTrue(MiniProfileIndex.find("Renault MID 128").any{it.key=="80"})
        assertTrue(MiniProfileIndex.find("servicereset").isEmpty())
        assertTrue(all.filter{it.excluded || it.sim!="1" || it.state!="match"}.all{it.opening.isEmpty()})
        for(v in all.filter{it.opening.isNotEmpty()}){
            assertEquals(v.key,v.opening.split('_')[4])
            assertTrue(v.opening.startsWith("*6"+v.pattern.removeSuffix("*")))
            assertTrue(v in MiniProfileIndex.matches(v.make,v.opening))
            assertNull(MiniProfileIndex.event("Renault Trucks",v.opening))
            assertNull(MiniProfileIndex.event(v.make,v.opening+"_00"))
            assertTrue(requireNotNull(MiniProfileIndex.event(v.make,v.opening)).length<=64)
        }
    }

    @Test fun sameAddressDoesNotSelectOneEngine(){
        val p=CdpBtBenchProfile.VOLVO_FH4_ENGINE
        val rows=MiniProfileIndex.matches(p.make,p.opening)
        assertEquals(4,rows.size)
        assertTrue(rows.all{it.key=="18DAF210" && it.sim=="1"})
        assertNull(MiniProfileIndex.event(p.make,p.opening.replace("_500_","_250_")))
        assertNull(MiniProfileIndex.event(null,p.opening))
        assertTrue(MiniProfileIndex.matches("Volvo",CdpBtBenchProfile.VOLVO_FH4_EBS.opening).single().key=="18DAF228")
        assertNull(MiniProfileIndex.event("Scania",CdpBtBenchProfile.SCANIA_S_ENGINE_1C.opening))
        assertNotNull(MiniProfileIndex.event("Scania",CdpBtBenchProfile.SCANIA_S_ENGINE_18.opening))
    }
}
