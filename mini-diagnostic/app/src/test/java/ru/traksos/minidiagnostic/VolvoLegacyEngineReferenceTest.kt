package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test

class VolvoLegacyEngineReferenceTest {
    private val f=BulletinFamily.VOLVO_EECU_D9A_D12D_D16C
    @Test fun exactIndexAndCoverage() {
        val rows=VolvoLegacyEngineReference.entries
        assertEquals(135,rows.size)
        assertEquals(rows.size,rows.map{it.code}.distinct().size)
        rows.forEach { row ->
            assertEquals(row,TruckBulletinCatalog.lookup(f,row.code))
            val card=MiniFullRepairCatalog.bulletin(f,row.code)!!
            assertFalse(card.originalPageReviewed)
            assertTrue(card.checks.size>=4)
            assertTrue(card.materials.isNotEmpty())
        }
        assertNull(TruckBulletinCatalog.lookup(f,"MID 128 PID 94 FMI 1"))
        assertNull(TruckBulletinCatalog.lookup(f,"SPN 94 FMI 7"))
        assertNull(TruckBulletinCatalog.lookup(f,"MID 144 PID 94 FMI 7"))
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.VOLVO_VECU_2007_NA,"MID 128 PID 94 FMI 7"))
        assertEquals(135,TruckReferenceExport.rows().count{it.family=="bulletin:"+f.name})
    }
    @Test fun injectorAndInformationCodesNotGeneric() {
        for(i in 1..6){
            val a=TruckBulletinCatalog.lookup(f,"MID 128 SID $i FMI 2")!!
            assertTrue(a.description.contains("высоковольтной"))
            assertTrue(a.description.contains("цилиндра $i"))
        }
        assertTrue(TruckBulletinCatalog.lookup(f,"MID 128 PID 97 FMI 14")!!.description.contains("информационный"))
    }
    @Test fun measurementsHaveConditions() {
        val fuel=MiniFullRepairCatalog.bulletin(f,"MID 128 PID 94 FMI 7")!!
        assertTrue(fuel.measurements.any{it.contains("300 кПа") && it.contains("Не норматив")})
        val supply=MiniFullRepairCatalog.bulletin(f,"MID 128 SID 232 FMI 4")!!
        assertTrue(supply.measurements.any{it.contains("4,8–5,15 В")})
        assertFalse(supply.originalPageReviewed)
    }
}
