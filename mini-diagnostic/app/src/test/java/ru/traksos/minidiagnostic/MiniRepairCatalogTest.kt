package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniRepairCatalogTest {
    @Test fun eightTruckCodesAreScoped(){
        for(fmi in listOf(1,3,4,5,6,7,8,11)){
            val row=MiniRepairCatalog.truck(TruckVendorFamily.WABCO_MBSP,789,fmi)!!
            assertTrue(row.measurements.any{it.contains("900–2000")})
            assertTrue(row.wiring!!.contains("X1.1"))
        }
        assertNull(MiniRepairCatalog.truck(TruckVendorFamily.MAN_KNORR_EBS5,789,5))
        assertNull(MiniRepairCatalog.truck(TruckVendorFamily.WABCO_MBSP,790,5))
        assertNull(MiniRepairCatalog.truck(TruckVendorFamily.WABCO_MBSP,789,2))
    }
    @Test fun twelveHaldexCodesRemainEditionSpecific(){
        for(sensor in listOf("1A","1B","2A","2B"))for(mode in listOf("CONT","SIGNAL","OUTPUT")){
            val row=MiniRepairCatalog.display(DisplayReferenceEdition.HALDEX_GEN3_INFO1,"S$sensor $mode")!!
            assertTrue(row.measurements.any{it.contains("2,4")})
            assertTrue(row.location.contains(sensor))
        }
        assertNull(MiniRepairCatalog.display(DisplayReferenceEdition.HALDEX_GEN1_2005,"S1A CONT"))
        assertNull(MiniRepairCatalog.display(DisplayReferenceEdition.HALDEX_GEN3_INFO1,"S1A OTHER"))
    }
    @Test fun modelExamplesAreNotUniversal(){
        assertEquals(2,MiniRepairCatalog.modelMaterials("zf-tebs-e").size)
        assertTrue(MiniRepairCatalog.modelMaterials("haldex-eb3").isEmpty())
    }
}
