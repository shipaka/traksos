package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test

class MiniBrakeRepairExpansionTest {
    @Test fun allExistingBendixRowsHaveRepairOrientation(){
        val rows=TruckVendorDtcCatalog.entries.filter{it.family==TruckVendorFamily.BENDIX_EC80_ABS_ATC}
        assertEquals(125,rows.size)
        rows.forEach{r->assertNotNull(MiniRepairCatalog.truck(r.family,r.spn,r.fmi,r.sid))}
        assertEquals(93,rows.count{r->MiniRepairCatalog.truck(r.family,r.spn,r.fmi,r.sid)?.originalPageReviewed==true})
    }
    @Test fun distinctAxlePinsAndValues(){
        fun hit(spn:Int,fmi:Int)=MiniRepairCatalog.truck(TruckVendorFamily.BENDIX_EC80_ABS_ATC,spn,fmi)!!
        assertTrue(hit(789,2).wiring!!.contains("X2.5"))
        assertTrue(hit(792,2).wiring!!.contains("X1.10"))
        assertTrue(hit(794,2).wiring!!.contains("X3.12"))
        assertTrue(hit(932,5).measurements.any{it.contains("4,9–5,5")})
        assertTrue(hit(806,5).measurements.any{it.contains("7–19")})
        assertTrue(hit(629,2).measurements.isEmpty())
        assertTrue(hit(789,13).measurements.isEmpty())
        assertFalse(hit(629,2).originalPageReviewed)
    }
    @Test fun allExistingHaldexGen3CodesHaveOrientation(){
        LegacyDisplayReference.exportKeys().forEach{code->
            val row=DisplayReferenceLookup.find(DisplayReferenceEdition.HALDEX_GEN3_INFO1,code)
            if(row?.exactPair==true)assertNotNull(MiniRepairCatalog.display(DisplayReferenceEdition.HALDEX_GEN3_INFO1,code))
        }
        assertTrue(MiniRepairCatalog.display(DisplayReferenceEdition.HALDEX_GEN3_INFO1,"PWR LO VOLT")!!.measurements.single().contains("порог"))
        assertNull(MiniRepairCatalog.display(DisplayReferenceEdition.HALDEX_GEN2_INFO1,"PWR LO VOLT"))
    }
}
