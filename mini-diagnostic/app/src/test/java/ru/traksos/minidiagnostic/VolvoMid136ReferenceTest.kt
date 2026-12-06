package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class VolvoMid136ReferenceTest {
    @Test fun allRowsAreExactAndVisibleInBrakeCatalog(){
        val rows=VolvoMid136Reference.entries
        assertEquals(382,rows.size)
        assertEquals(rows.size,rows.map{it.family to it.code}.distinct().size)
        for(row in rows){
            assertEquals(row,TruckBulletinCatalog.lookup(row.family,row.code))
            val card=MiniFullRepairCatalog.bulletin(row.family,row.code)!!
            assertFalse(card.originalPageReviewed)
            assertTrue(card.checks.any{it.contains("прекратить эксплуатацию")})
            assertNull(card.wiring)
        }
        assertEquals(90,rows.count{it.family==BulletinFamily.VOLVO_MID136_WHEEL_ACU})
        assertEquals(TruckSystem.BRAKES,MiniModelWorkshopIndex.systemFor("bulletin:VOLVO_MID136_WHEEL_ACU"))
        assertEquals(30,rows.count{it.family==BulletinFamily.VOLVO_MID136_ABS_ACU})
        assertEquals(TruckSystem.BRAKES,MiniModelWorkshopIndex.systemFor("bulletin:VOLVO_MID136_ABS_ACU"))
        assertEquals(262,rows.count{it.family==BulletinFamily.VOLVO_MID136_EBS_ACU})
        assertEquals(TruckSystem.BRAKES,MiniModelWorkshopIndex.systemFor("bulletin:VOLVO_MID136_EBS_ACU"))
    }
    @Test fun absAndEbsNeverCollapse(){
        val abs=BulletinFamily.VOLVO_MID136_ABS_ACU;val ebs=BulletinFamily.VOLVO_MID136_EBS_ACU;val wheel=BulletinFamily.VOLVO_MID136_WHEEL_ACU
        val code="MID 136 SID 7 FMI 3"
        assertTrue(TruckBulletinCatalog.lookup(abs,code)!!.description.contains("Клапан ABS"))
        assertTrue(TruckBulletinCatalog.lookup(ebs,code)!!.description.contains("Модулятор EBS"))
        assertNull(TruckBulletinCatalog.lookup(abs,"MID 136 SID 7 FMI 14"))
        assertNull(TruckBulletinCatalog.lookup(ebs,"MID 136 SID 1 FMI 2"))
        assertNull(TruckBulletinCatalog.lookup(wheel,"SPN 789 FMI 2"))
        assertNull(TruckBulletinCatalog.lookup(ebs,"MID 136 PSID 30 FMI 3"))
        val sensor=MiniFullRepairCatalog.bulletin(wheel,"MID 136 SID 1 FMI 2")!!
        assertTrue(sensor.measurements.any{it.contains("1100–1250")&&it.contains("1500–1700")})
        val pressure=MiniFullRepairCatalog.bulletin(ebs,"MID 136 PSID 30 FMI 1")!!
        assertTrue(pressure.measurements.any{it.contains("не давление готовности")})
    }
}
