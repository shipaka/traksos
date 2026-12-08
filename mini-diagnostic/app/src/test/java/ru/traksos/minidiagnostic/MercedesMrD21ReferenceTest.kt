package ru.traksos.minidiagnostic

import org.junit.Test
import org.junit.Assert.*

class MercedesMrD21ReferenceTest {
    private val ref=MercedesMrD21Reference
    @Test fun exactNumberingAndRevision(){
        val pins=ref.forRevision("D2.1")
        assertEquals(71,pins.size)
        assertEquals((0..54).toList(),pins.filter{it.socket=="X55"}.map{it.pin})
        assertEquals((1..16).toList(),pins.filter{it.socket=="X16"}.map{it.pin})
        assertEquals(71,pins.map{it.socket to it.pin}.distinct().size)
        assertTrue(ref.forRevision(null).isEmpty())
        assertTrue(ref.forRevision("C").isEmpty())
        assertEquals("CAN-H",pins.single{it.socket=="X16"&&it.pin==1}.function)
        assertEquals("CAN-L",pins.single{it.socket=="X16"&&it.pin==2}.function)
        assertTrue(pins.single{it.socket=="X55"&&it.pin==2}.function.endsWith("(−)"))
        assertTrue(pins.single{it.socket=="X55"&&it.pin==19}.function.endsWith("(+)"))
    }
    @Test fun measurementsAreScoped(){
        assertEquals(11,ref.measurements.size)
        assertEquals(11,ref.measurements.map{it.id}.distinct().size)
        assertNull(ref.timing(null))
        assertNull(ref.timing("0001538221"))
        assertTrue(ref.timing("0001538220")!!.value.contains("1000–1385"))
        assertTrue(ref.measurements.single{it.id=="pullCoolant"}.condition.contains("подтяжка"))
    }
    @Test fun actualLegacyAndFullCodeCards(){
        val card=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_LEGACY_MR,"0308")!!
        assertTrue(card.checks.any{it.contains("X55/2")})
        assertTrue(card.measurements.any{it.contains("1000–1385")})
        assertTrue(card.materials.any{it.url.endsWith("#page=55")})
        assertFalse(card.originalPageReviewed)
        val power=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_LEGACY_MR,"2219")!!
        assertTrue(power.checks.any{it.contains("X16/5,6")})
        assertTrue(power.measurements.any{it.contains("22–30")})
        val full=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_PLD_SKN_1996,"0 25 09")!!
        assertTrue(full.measurements.any{it.contains("22,3 Ом")})
        val unrelated=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_LEGACY_BS,"0260")!!
        assertFalse(unrelated.materials.any{it.url.contains("PLD-MR_1.1")})
    }
}
