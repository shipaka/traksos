package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class VolvoIShiftServiceReferenceTest {
    @Test fun exactServiceRows(){
        val rows=VolvoIShiftServiceReference.entries
        assertEquals(25,rows.size)
        assertEquals(rows.size,rows.map{it.family to it.code}.distinct().size)
        for(row in rows){
            assertEquals(row,TruckBulletinCatalog.lookup(row.family,row.code))
            val card=MiniFullRepairCatalog.bulletin(row.family,row.code)!!
            assertEquals(row.family!=BulletinFamily.VOLVO_ISHIFT_IMPACT_2025_SECONDARY,card.originalPageReviewed)
            assertEquals(TruckSystem.TRANSMISSION,MiniModelWorkshopIndex.systemFor("bulletin:"+row.family.name))
            assertNull(card.wiring)
        }
    }
    @Test fun separateCalibrationAndCodeFormats(){
        val cal=MiniFullRepairCatalog.bulletin(BulletinFamily.VOLVO_ISHIFT_AMTF_CAL_2022,"P1061-54")!!
        assertTrue(cal.measurements.any{it.contains("30 с")})
        assertTrue(cal.checks.any{it.contains("Пустой TECU")})
        val h=MiniFullRepairCatalog.bulletin(BulletinFamily.VOLVO_ISHIFT_TECU_HARNESS_2022,"P10AE-81")!!
        assertTrue(h.checks.any{it.contains("одновременной")&&it.contains("ленточного жгута")})
        val sensor=MiniFullRepairCatalog.bulletin(BulletinFamily.VOLVO_ISHIFT_IMPACT_2025_SECONDARY,"P105262")!!
        assertFalse(sensor.originalPageReviewed)
        assertTrue(sensor.measurements.any{it.contains("ниже 4,5 В")})
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.VOLVO_ISHIFT_IMPACT_2025_SECONDARY,"P1052-62"))
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.VOLVO_ISHIFT_AMTF_CAL_2022,"P1052-54"))
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.VOLVO_ISHIFT_TECU_HARNESS_2022,"P10AE-00"))
    }
}
