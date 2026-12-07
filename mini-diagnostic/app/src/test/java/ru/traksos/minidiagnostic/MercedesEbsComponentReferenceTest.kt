package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
import java.time.LocalDate

class MercedesEbsComponentReferenceTest {
    @Test fun exactSourceAndScope(){
        val w=BulletinFamily.MB_WIS_EBS_WABCO_BM963_964
        val k=BulletinFamily.MB_WIS_EBS_KNORR_BM963_964
        assertEquals(269,TruckBulletinCatalog.count(w))
        assertEquals(419,TruckBulletinCatalog.count(k))
        assertTrue(TruckBulletinCatalog.lookup(w,"D30413")!!.source.endsWith("#page=94"))
        assertTrue(TruckBulletinCatalog.lookup(k,"D30413")!!.source.endsWith("#page=65"))
        assertNotEquals(TruckBulletinCatalog.lookup(w,"D30413")!!.description,TruckBulletinCatalog.lookup(k,"D30413")!!.description)
        assertTrue(TruckBulletinCatalog.lookup(k,"32FAE1")!!.source.endsWith("#page=62"))
        assertNull(TruckBulletinCatalog.lookup(k,"DBF7EB"))
        assertTrue(MiniFullRepairCatalog.bulletin(k,"21F5FF")!!.checks.any{it.contains("B17a Knorr")})
        assertTrue(MiniFullRepairCatalog.bulletin(w,"090202")!!.checks.any{it.contains("B17 WABCO")})
        assertTrue(MiniFullRepairCatalog.bulletin(w,"150305")!!.measurements.any{it.contains("Переменный сигнал")})
        assertTrue(MiniFullRepairCatalog.bulletin(k,"26F0E0")!!.checks.any{it.contains("остановиться")})
        assertTrue(MiniFullRepairCatalog.bulletin(k,"30FAE0")!!.materials.any{it.url.endsWith("gf4225w3132h")})
        assertTrue(MiniFullRepairCatalog.bulletin(k,"79F1E6")!!.checks.any{it.contains("SPN/FMI")})
        assertFalse(MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Actros 5").contains("bulletin:"+k.name))
    }
    @Test fun correctWiringCandidate(){
        val e=MercedesEbsComponentReference
        val w=MercedesEbsComponentReference.Supplier.WABCO
        val k=MercedesEbsComponentReference.Supplier.KNORR
        fun pick(series:Int,option:String,date:String,s:MercedesEbsComponentReference.Supplier?)=e.circuit(series,option,LocalDate.parse(date),s)?.document
        assertEquals("pe4225w2003sfa",pick(963,"V2A","2013-05-31",k))
        assertEquals("pe4225w2003sta",pick(963,"V2A","2013-06-01",k))
        assertEquals("pe4225w2003sfb",pick(964,"V2I","2013-03-31",w))
        assertEquals("pe4225w2003stb",pick(964,"V2I","2013-04-01",w))
        assertEquals("pe4225w2003f",pick(963,"V2B","2019-06-01",w))
        assertNull(pick(963,"V2B","2019-06-01",k))
        assertNull(pick(963,"V2B","2019-05-31",w))
        assertNull(pick(964,"V2B","2020-01-01",w))
        assertNull(pick(963,"V2B","2020-01-01",null))
    }
}
