package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class VolvoIShift2012ReferenceTest {
    private val f=BulletinFamily.VOLVO_ISHIFT_430_13_01_NA
    @Test fun exactVerifiedRows(){
        val rows=VolvoIShift2012Reference.entries
        assertEquals(84,rows.size)
        assertEquals(rows.size,rows.map{it.code}.distinct().size)
        for(row in rows){
            assertEquals(row,TruckBulletinCatalog.lookup(f,row.code))
            val card=MiniFullRepairCatalog.bulletin(f,row.code)!!
            assertTrue(card.originalPageReviewed)
            assertNull(card.wiring)
            assertTrue(row.source.contains("#page="))
        }
        assertEquals(TruckSystem.TRANSMISSION,MiniModelWorkshopIndex.systemFor("bulletin:"+f.name))
        assertEquals(84,TruckReferenceExport.rows().count{it.family=="bulletin:"+f.name})
        assertNull(TruckBulletinCatalog.lookup(f,"P1068-18"))
        assertNull(TruckBulletinCatalog.lookup(f,"P1062-16"))
        assertNull(TruckBulletinCatalog.lookup(f,"MID 130 PID 37 FMI 1"))
    }
    @Test fun thresholdsAndSafety(){
        val air=MiniFullRepairCatalog.bulletin(f,"P1054-21")!!
        assertTrue(air.measurements.any{it.contains("5,0 бар")})
        val power=MiniFullRepairCatalog.bulletin(f,"U3003-16")!!
        assertTrue(power.scope.contains("12 В"))
        assertTrue(power.measurements.any{it.contains("9 В")&&it.contains("5 секунд")})
        val brake=MiniFullRepairCatalog.bulletin(f,"P1070-17")!!
        assertTrue(brake.checks.any{it.contains("не продолжать движение")})
        assertNotNull(TruckBulletinCatalog.lookup(f,"U3000-4B"))
        assertNull(TruckBulletinCatalog.lookup(f,"U3000-75"))
    }
}
