package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class VolvoAuxiliaryReferenceTest {
    @Test fun exactRowsAndSystemNavigation(){
        val rows=VolvoAuxiliaryReference.entries
        assertEquals(166,rows.size)
        assertEquals(rows.size,rows.map{it.family to it.code}.distinct().size)
        for(row in rows){
            assertEquals(row,TruckBulletinCatalog.lookup(row.family,row.code))
            val card=MiniFullRepairCatalog.bulletin(row.family,row.code)!!
            assertFalse(card.originalPageReviewed)
            assertTrue(card.checks.size>=4)
            assertNull(card.wiring)
        }
        assertEquals(23,rows.count{it.family==BulletinFamily.VOLVO_MID146_GROUP87_NA})
        assertNotNull(MiniModelWorkshopIndex.systemFor("bulletin:VOLVO_MID146_GROUP87_NA"))
        assertEquals(63,rows.count{it.family==BulletinFamily.VOLVO_MID185_APM_SECONDARY})
        assertNotNull(MiniModelWorkshopIndex.systemFor("bulletin:VOLVO_MID185_APM_SECONDARY"))
        assertEquals(9,rows.count{it.family==BulletinFamily.VOLVO_MID163_IMMO_SECONDARY})
        assertNotNull(MiniModelWorkshopIndex.systemFor("bulletin:VOLVO_MID163_IMMO_SECONDARY"))
        assertEquals(34,rows.count{it.family==BulletinFamily.VOLVO_MID220_TACHO_SECONDARY})
        assertNotNull(MiniModelWorkshopIndex.systemFor("bulletin:VOLVO_MID220_TACHO_SECONDARY"))
        assertEquals(37,rows.count{it.family==BulletinFamily.VOLVO_MID249_BBM_SECONDARY})
        assertNotNull(MiniModelWorkshopIndex.systemFor("bulletin:VOLVO_MID249_BBM_SECONDARY"))
    }
    @Test fun safeMeasurementsAndEvents(){
        val climate=MiniFullRepairCatalog.bulletin(BulletinFamily.VOLVO_MID146_GROUP87_NA,"MID 146 SID 2 FMI 3")!!
        assertTrue(climate.measurements.any{it.contains("3,37–3,53 кОм")&&it.contains("обесточенного")})
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.VOLVO_MID146_GROUP87_NA,"MID 146 SID 5 FMI 3"))
        val air=MiniFullRepairCatalog.bulletin(BulletinFamily.VOLVO_MID185_APM_SECONDARY,"MID 185 PPID 305 FMI 12")!!
        assertTrue(air.measurements.any{it.contains("4,5 бар")&&it.contains("не воспроизводить")})
        assertTrue(air.checks.any{it.contains("прекратить эксплуатацию")})
        val event=TruckBulletinCatalog.lookup(BulletinFamily.VOLVO_MID220_TACHO_SECONDARY,"MID 220 PSID 26 FMI 14")!!
        assertTrue(event.description.contains("не отказ"))
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.VOLVO_MID220_TACHO_SECONDARY,"MID 220 PSID 26 FMI 3"))
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.VOLVO_MID249_BBM_SECONDARY,"MID 249 PPID 29 FMI 5"))
    }
}
