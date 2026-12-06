package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesAcmServiceReferenceTest {
    @Test fun exactServiceCodesAndScope(){
        val f=BulletinFamily.MB_WIS_ACM_BM963_964
        assertEquals(194,TruckBulletinCatalog.count(f))
        assertEquals(2,MercedesAcmServiceReference.entries.size)
        assertTrue(TruckBulletinCatalog.lookup(f,"B30C14")!!.source.endsWith("si4920w0032a"))
        assertTrue(TruckBulletinCatalog.lookup(f,"B30C1F")!!.source.endsWith("si4920w0032a"))
        assertNull(TruckBulletinCatalog.lookup(f,"B30C1"))
        assertFalse(MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Actros 5").contains("bulletin:"+f.name))
        TruckBulletinCatalog.entries.filter{it.family==f}.forEach{
            val card=MiniFullRepairCatalog.bulletin(f,it.code)!!
            assertFalse(card.originalPageReviewed)
            assertTrue(card.checks.isNotEmpty())
            assertTrue(card.measurements.isNotEmpty())
        }
    }
    @Test fun repairRoutingAndPartSpecificValues(){
        val f=BulletinFamily.MB_WIS_ACM_BM963_964
        fun card(code:String)=MiniFullRepairCatalog.bulletin(f,code)!!
        assertTrue(card("E40D01").location.contains("Дизельный"))
        assertFalse(card("E40D01").measurements.any{it.contains("около 10 бар")})
        assertTrue(card("58F0E4").measurements.any{it.contains("около 10 бар")})
        assertTrue(card("61F0E5").measurements.any{it.contains("190 мкм")})
        assertTrue(card("230D07").measurements.any{it.contains("65 °C")})
        assertTrue(card("D70B03").measurements.any{it.contains("NTC")})
        assertTrue(card("1A0E03").checks.any{it.contains("перед DPF")})
        assertTrue(card("AE0C00").checks.any{it.contains("остановиться")})
        assertTrue(card("900C0D").checks.any{it.contains("CAN-сообщения")})
        assertTrue(card("770E1F").location.contains("S943"))
        assertTrue(card("870E00").checks.any{it.contains("мастерской")})
        assertTrue(card("900C07").checks.any{it.contains("не отключать")})
        val e=MercedesAcmServiceReference
        assertEquals("A0114489954",e.expectedRecord("A 000 140 23 39")!!.data)
        assertEquals("A0124480354",e.expectedRecord("A0001405339")!!.data)
        assertNull(e.expectedRecord("A0001405439"))
        assertFalse(e.knownPump("A0001407178"))
        assertTrue(e.knownPump("A0001405378"))
        assertTrue(card("7BF0FF").materials.any{it.url.endsWith("si1440w0030a")})
    }
}
