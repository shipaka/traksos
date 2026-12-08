package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class Volvo2008EngineReferenceTest {
    private val family=BulletinFamily.VOLVO_EECU_284_102_08
    @Test fun exactRowsAndSystemNavigation(){
        val rows=Volvo2008EngineReference.entries
        assertEquals(183,rows.size)
        assertEquals(rows.size,rows.map{it.code}.distinct().size)
        rows.forEach{row->
            assertEquals(row,TruckBulletinCatalog.lookup(family,row.code))
            val repair=MiniFullRepairCatalog.bulletin(family,row.code)!!
            assertFalse(repair.originalPageReviewed)
            assertTrue(repair.checks.size>=4)
        }
        assertEquals(TruckSystem.ENGINE,MiniModelWorkshopIndex.systemFor("bulletin:"+family.name))
        assertEquals(183,MiniModelWorkshopIndex.bundled.single{it.key=="bulletin:"+family.name}.rows.size)
        assertNull(TruckBulletinCatalog.lookup(family,"MID 128 PID 94 FMI 4"))
        assertNull(TruckBulletinCatalog.lookup(family,"SPN 94 FMI 5"))
        assertNull(TruckBulletinCatalog.lookup(family,"MID 233 PPID 270 FMI 9"))
    }
    @Test fun measurementScope(){
        val fuel=MiniFullRepairCatalog.bulletin(family,"MID 128 PID 94 FMI 5")!!
        assertTrue(fuel.measurements.any{it.contains("EB16–EB18")&&it.contains("0,5 В")})
        assertTrue(fuel.measurements.any{it.contains("двигатель остановлен")})
        val supply=MiniFullRepairCatalog.bulletin(family,"MID 128 SID 232 FMI 4")!!
        assertTrue(supply.measurements.none{it.contains("EA7")})
        val old=MiniFullRepairCatalog.bulletin(BulletinFamily.VOLVO_EECU_D9A_D12D_D16C,"MID 128 PID 94 FMI 3")!!
        assertTrue(old.measurements.any{it.contains("EA27")})
    }
}
