package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class WabcoAbsCReferenceTest {
    @Test fun exactTripletsAndSupplierScope(){
        val f=BulletinFamily.WABCO_ABS_C_TP94157_NA
        val rows=WabcoAbsCReference.entries
        assertEquals(204,rows.size)
        assertEquals(rows.size,rows.distinctBy{it.code}.size)
        assertEquals("blink",TruckReferenceExport.bulletinFormat(f))
        assertNotNull(TruckBulletinCatalog.lookup(f,"1-6-10"))
        assertNull(TruckBulletinCatalog.lookup(f,"1610"))
        assertNull(TruckBulletinCatalog.lookup(f,"2-7-8"))
        assertNull(TruckBulletinCatalog.lookup(f,"4-9-10"))
        assertNotNull(TruckBulletinCatalog.lookup(f,"1-9-10"))
        assertNull(TruckBulletinCatalog.lookup(f,"1-0-0"))
        rows.forEach{assertNotNull(MiniFullRepairCatalog.bulletin(f,it.code))}
        assertTrue(MiniFullRepairCatalog.bulletin(f,"2-8-10")!!.wiring!!.contains("472 195 108 0"))
        assertEquals(1200,WabcoAbsCReference.sensorSpec("441 032 001 0")!!.ohmMin)
        assertEquals(1850,WabcoAbsCReference.sensorSpec("4410326330")!!.ohmMax)
        assertNull(WabcoAbsCReference.sensorSpec("4410329990"))
        for(model in listOf("SK","MK","LK","LK/LN2")){
            val coverage=MiniModelCoverageIndex.forTruck("Mercedes-Benz",model)
            assertTrue(model,coverage.blockNames>=10)
            assertEquals(0,coverage.scopedManualCodes)
            assertFalse(coverage.liveVerified)
            assertFalse(MiniModelWorkshopIndex.modelLinked("Mercedes-Benz",model).contains("bulletin:"+f.name))
        }
        assertTrue(MiniModelCoverageIndex.forTruck("Mercedes-Benz","LK").named.any{it.name.startsWith("ADM")})
        assertFalse(MiniModelCoverageIndex.forTruck("Mercedes-Benz","SK").named.any{it.name.startsWith("ADM")})
    }
}
