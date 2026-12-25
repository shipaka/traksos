package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class AsianTruckOemBulletinsTest {
    @Test fun exactFamiliesAndSourcesOnly() {
        val refs=AsianTruckOemBulletins.entries
        assertTrue(refs.size>=60)
        assertEquals(refs.size,refs.map{it.family to it.code}.distinct().size)
        for(row in refs){
            assertTrue(row.source.startsWith("https://static.nhtsa.gov/odi/tsbs/"))
            assertTrue(row.source.contains("#page="))
            assertEquals(row,TruckBulletinCatalog.lookup(row.family,row.code))
            assertNull(TruckBulletinCatalog.lookup(row.family,row.code+"0"))
        }
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.CUMMINS_B67_INJECTOR_IK1201447,"SPN 651 FMI 5"))
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.HINO_J08_2015_16_EGR_SCB00116,"P20EE"))
        assertTrue(TruckBulletinCatalog.lookup(BulletinFamily.ISUZU_N_2022_FMS_SB22J001,"U0100")!!
            .description.contains("не определяет индивидуальное"))
    }
    @Test fun separateVendorSpnFmiFromManufacturerFc(){
        val rows=AsianTruckOemBulletins.vendorEntries
        assertEquals(6,rows.size)
        assertEquals((651..656).toList(),rows.map{it.spn})
        assertTrue(rows.all{it.fmi==5 && it.sid==null})
        for(row in rows)assertEquals(row,TruckVendorDtcCatalog.lookup(row.family,row.spn,5,null))
        assertNull(TruckVendorDtcCatalog.lookup(rows.first().family,651,6,null))
        assertNull(TruckVendorDtcCatalog.lookup(rows.first().family,651,5,0))
    }
}
