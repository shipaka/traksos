package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class VolvoFuelEmsReferenceTest {
    @Test fun exactRecords(){
        val rows=VolvoFuelEmsReference.entries
        assertEquals(100,rows.size)
        assertEquals(rows.size,rows.map{it.family to it.code}.distinct().size)
        for(row in rows){
            assertEquals(row,TruckBulletinCatalog.lookup(row.family,row.code))
            val card=MiniFullRepairCatalog.bulletin(row.family,row.code)!!
            assertEquals(row.family!=BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,card.originalPageReviewed)
            assertNotNull(MiniModelWorkshopIndex.systemFor("bulletin:"+row.family.name))
            assertNull(card.wiring)
        }
    }
    @Test fun exactNamespacesAndSafety(){
        val s=BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS
        assertTrue(MiniFullRepairCatalog.bulletin(s,"P020613")!!.location.contains("6"))
        assertTrue(MiniFullRepairCatalog.bulletin(s,"P101618")!!.location.contains("6"))
        assertNull(TruckBulletinCatalog.lookup(s,"P0206-13"))
        assertNull(TruckBulletinCatalog.lookup(s,"P020700"))
        assertTrue(MiniFullRepairCatalog.bulletin(BulletinFamily.VOLVO_CR_FILTER_K01029637_NA,"P0087-00")!!.checks.any{it.contains("уплотнение вторичного фильтра")})
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.VOLVO_ECM_FSB284064_NA,"P026C-00"))
        assertTrue(MiniFullRepairCatalog.bulletin(BulletinFamily.VOLVO_ECM_FSB284064_NA,"P026C")!!.measurements.any{it.contains("22741776")})
    }
}
