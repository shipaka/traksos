package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniModelWorkshopIndexTest {
    @Test fun allExportedRowsArePreservedWithoutDuplicateOrRewrittenCodes(){
        val raw=TechBaseReferenceSnapshot.rows()
        val groups=MiniModelWorkshopIndex.group(raw)
        assertEquals(raw.toSet(),groups.flatMap{it.rows}.toSet())
        assertEquals(raw.size,groups.sumOf{it.rows.size})
        assertEquals(groups.size,groups.map{it.key}.distinct().size)
        val truck=MiniModelWorkshopIndex.forKind(VehicleKind.TRUCK,groups)
        val trailer=MiniModelWorkshopIndex.forKind(VehicleKind.TRAILER,groups)
        assertTrue(truck.isNotEmpty()&&trailer.isNotEmpty())
        assertTrue(truck.all{it.system!=null})
        assertTrue(truck.none{it in trailer})
        assertEquals(raw.size,truck.sumOf{it.rows.size}+trailer.sumOf{it.rows.size})
    }
    @Test fun everyTruckManualFamilyHasExplicitSystemTag(){
        assertTrue(BulletinFamily.entries.all{MiniModelWorkshopIndex.systemFor("bulletin:"+it.name)!=null})
        assertTrue(TruckVendorFamily.entries.all{MiniModelWorkshopIndex.systemFor("vendor:"+it.name)!=null})
        assertEquals(TruckSystem.BRAKES,MiniModelWorkshopIndex.systemFor("bulletin:DAF_EBS2_DAVIE_XD"))
        assertEquals(TruckSystem.TRANSMISSION,MiniModelWorkshopIndex.systemFor("vendor:EATON_ENDURANT_XD"))
        val xd=MiniModelWorkshopIndex.bundled.single{it.key=="vendor:EATON_ENDURANT_XD"}
        assertEquals(877,xd.rows.size)
        assertEquals(TruckSystem.TRANSMISSION,xd.system)
        assertNull(MiniModelWorkshopIndex.systemFor("vendor:UNKNOWN"))
    }
    @Test fun modelSuggestionsOnlyUseExplicitScope(){
        val daf=MiniModelWorkshopIndex.modelLinked("DAF","XF 105")
        assertTrue("bulletin:DAF_XF105_AUTOCOM_ENGINE" in daf)
        assertFalse("bulletin:DAF_XF105_AUTOCOM_ENGINE" in MiniModelWorkshopIndex.modelLinked("DAF","XF"))
        assertTrue(MiniModelWorkshopIndex.modelLinked("Volvo","FL").isEmpty())
        assertTrue("bulletin:MB_LEGACY_GS" in MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Axor"))
        assertEquals(setOf("bulletin:MB_WIS_TCM_2012","bulletin:MB_WIS_CPC_2012","bulletin:MB_WIS_EAPU_HALDEX_2020","bulletin:MB_WIS_EAPU_KNORR_2020","bulletin:MB_MP4_MCM","bulletin:MB_WIS_ACM_BM963_964","bulletin:MB_WIS_EBS_WABCO_BM963_964","bulletin:MB_WIS_EBS_KNORR_BM963_964","bulletin:MB_WIS_CLCS_BM963_964","bulletin:MB_WIS_RCM_BM963_964","bulletin:MB_WIS_TCC_BM963_964","bulletin:MB_WIS_TCO_BM963_964","bulletin:MB_WIS_TPM_BM963_964","bulletin:MB_WIS_IAC_BM963_964","bulletin:MB_WIS_ITH_BM963_964","bulletin:MB_WIS_SAS_BM963_964","bulletin:MB_WIS_ICUC_BM963_964","bulletin:MB_WIS_MSF_BM963_964","bulletin:MB_WIS_DCMD_BM963_964","bulletin:MB_WIS_RDF_BM963_964","bulletin:MB_WIS_HVAC_BM963_964","bulletin:MB_WIS_SCA_BM963_964","bulletin:MB_WIS_SRS_BM963_964","bulletin:MB_WIS_MS_BM963_964","bulletin:MB_WIS_PPC_BM963_964","bulletin:MB_WIS_ASA_BM963_964","bulletin:MB_WIS_SCH_BM963_964","bulletin:MB_WIS_DCMP_BM963_964","bulletin:MB_WIS_CGW_BM963_964","bulletin:MB_WIS_VRDU_BM963_964","bulletin:MB_WIS_BESO_BM963_964","bulletin:MB_WIS_PSM_BM963_964","bulletin:MB_WIS_EIS_BM963_964","bulletin:MB_WIS_ATA_BM963_964","bulletin:MB_WIS_TP_BM963_964","bulletin:MB_WIS_COM_BM963_964"),MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Arocs"))
    }
    @Test fun parameterDecoderAvailabilityDoesNotInventValues(){
        val engine=MiniModelWorkshopIndex.parameters(TruckSystem.ENGINE)
        assertEquals(190,engine.single{it.id=="rpm"}.signal?.spn)
        assertNull(engine.single{it.id=="rail_target"}.signal)
        assertTrue(MiniModelWorkshopIndex.parameters(TruckSystem.SUSPENSION).all{it.signal==null})
        assertTrue(MiniModelWorkshopIndex.parameters(TruckSystem.UNKNOWN).isEmpty())
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun browsingKeepsExactCodesAndOriginalNamespace(){
        val rows=MiniModelWorkshopIndex.bundled.single{it.key=="bulletin:DAF_EBS2_DAVIE_XD"}
        assertTrue(MiniModelWorkshopIndex.searchRows(rows,"13-18").any{it.code=="13-18"})
        assertTrue(MiniModelWorkshopIndex.searchRows(rows,"\u0000").isEmpty())
        assertTrue(MiniModelWorkshopIndex.searchRows(rows,"").all{it.family==rows.key})
    }
}
