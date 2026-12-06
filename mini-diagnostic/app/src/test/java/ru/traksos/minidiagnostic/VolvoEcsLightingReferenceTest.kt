package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class VolvoEcsLightingReferenceTest {
    @Test fun exactRowsAndSystemNavigation(){
        val rows=VolvoEcsLightingReference.entries
        assertEquals(122,rows.size)
        assertEquals(rows.size,rows.map{it.family to it.code}.distinct().size)
        for(row in rows){
            assertEquals(row,TruckBulletinCatalog.lookup(row.family,row.code))
            assertNotNull(MiniFullRepairCatalog.bulletin(row.family,row.code))
        }
        assertEquals(117,rows.count{it.family==BulletinFamily.VOLVO_ECS_MID150_SECONDARY})
        assertEquals(TruckSystem.SUSPENSION,MiniModelWorkshopIndex.systemFor("bulletin:VOLVO_ECS_MID150_SECONDARY"))
        assertEquals(TruckSystem.BODY,MiniModelWorkshopIndex.systemFor("bulletin:VOLVO_LCM_23078912_NA"))
        assertEquals(TruckSystem.BODY,MiniModelWorkshopIndex.systemFor("bulletin:VOLVO_VHD_LCM_2021_NA"))
    }
    @Test fun ambiguousCodesAndThresholds(){
        val f=BulletinFamily.VOLVO_ECS_MID150_SECONDARY
        assertNull(TruckBulletinCatalog.lookup(f,"MID 150 SID 8 FMI 5"))
        assertNull(TruckBulletinCatalog.lookup(f,"MID 150 SID 10 FMI 5"))
        val h=MiniFullRepairCatalog.bulletin(f,"MID 150 SID 17 FMI 3")!!
        assertFalse(h.originalPageReviewed)
        assertEquals(listOf(VolvoSafetyReferenceAudit.NOTICE),h.measurements)
        val conflict=MiniFullRepairCatalog.bulletin(f,"MID 150 SID 25 FMI 3")!!
        assertTrue(conflict.location.contains("противоречие"))
        assertTrue(conflict.checks.any{it.contains("двум разным компонентам")})
        assertTrue(h.checks.any{it.contains("механические опоры")})
        assertNull(h.wiring)
        val l=MiniFullRepairCatalog.bulletin(BulletinFamily.VOLVO_LCM_23078912_NA,"MID 216 PSID 97 FMI 3")!!
        assertTrue(l.originalPageReviewed)
        assertTrue(l.checks.any{it.contains("23254466")})
        assertNull(MiniFullRepairCatalog.bulletin(BulletinFamily.VOLVO_VHD_LCM_2021_NA,"MID 216 PSID 97 FMI 3"))
    }
}
