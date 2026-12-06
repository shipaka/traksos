package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class VolvoCabRetarderReferenceTest {
    @Test fun exactScopedRows(){
        val rows=VolvoCabRetarderReference.entries
        assertEquals(186,rows.size)
        assertEquals(rows.size,rows.map{it.family to it.code}.distinct().size)
        for(row in rows){
            assertEquals(row,TruckBulletinCatalog.lookup(row.family,row.code))
            val card=MiniFullRepairCatalog.bulletin(row.family,row.code)!!
            assertEquals(row.family==BulletinFamily.VOLVO_MID140_GROUP28_NA,card.originalPageReviewed)
            assertNull(card.wiring)
        }
        assertEquals(24,rows.count{it.family==BulletinFamily.VOLVO_MID140_GROUP28_NA})
        assertEquals(64,rows.count{it.family==BulletinFamily.VOLVO_MID144_FH_SECONDARY})
        assertEquals(55,rows.count{it.family==BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY})
        assertEquals(43,rows.count{it.family==BulletinFamily.VOLVO_MID222_RETARDER_SECONDARY})
        assertEquals(TruckSystem.INSTRUMENTS,MiniModelWorkshopIndex.systemFor("bulletin:VOLVO_MID140_GROUP28_NA"))
        assertEquals(TruckSystem.VEHICLE_CONTROL,MiniModelWorkshopIndex.systemFor("bulletin:VOLVO_MID144_FH_SECONDARY"))
        assertEquals(TruckSystem.BODY,MiniModelWorkshopIndex.systemFor("bulletin:VOLVO_MID216_LAMPS_SECONDARY"))
        assertEquals(TruckSystem.RETARDER,MiniModelWorkshopIndex.systemFor("bulletin:VOLVO_MID222_RETARDER_SECONDARY"))
    }
    @Test fun thresholdsAndNamespace(){
        val d=MiniFullRepairCatalog.bulletin(BulletinFamily.VOLVO_MID140_GROUP28_NA,"MID 140 PID 158 FMI 4")!!
        assertTrue(d.measurements.any{it.contains("11 В")})
        assertTrue(d.scope.contains("12 В"))
        val r=MiniFullRepairCatalog.bulletin(BulletinFamily.VOLVO_MID222_RETARDER_SECONDARY,"MID 222 PID 158 FMI 1")!!
        assertTrue(r.measurements.any{it.contains("18 В")&&it.contains("Не рабочий допуск")})
        val l=MiniFullRepairCatalog.bulletin(BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY,"MID 216 PSID 12 FMI 6")!!
        assertTrue(l.measurements.any{it.contains("10,5 А")})
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY,"MID 216 PSID 12 FMI 3"))
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.VOLVO_MID140_GROUP28_NA,"MID 140 PID 96 FMI 3"))
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.VOLVO_MID222_RETARDER_SECONDARY,"MID 222 SID 2 FMI 2"))
    }
}
