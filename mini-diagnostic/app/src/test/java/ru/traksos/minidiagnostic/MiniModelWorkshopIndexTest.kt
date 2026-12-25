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
    @Test fun commercialEngineBulletinsHaveExplicitManualNavigationOnly(){
        val expected=mapOf(
            "COMMERCIAL_ISB67_B101_NA" to TruckSystem.ENGINE,
            "COMMERCIAL_ISB_B67_MV_DURASTAR_NA" to TruckSystem.AFTERTREATMENT,
            "COMMERCIAL_X15_X114B_NA" to TruckSystem.ENGINE,
            "COMMERCIAL_VOLVO_D11H_D16H_NA" to TruckSystem.ENGINE,
            "COMMERCIAL_VOLVO_VN_US_2015" to TruckSystem.ENGINE,
            "COMMERCIAL_VOLVO_US10_US20" to TruckSystem.ENGINE,
            "COMMERCIAL_ISUZU_4HK1_MEX_2020" to TruckSystem.ENGINE)
        expected.forEach{(key,system)->assertEquals(system,MiniModelWorkshopIndex.systemFor("bulletin:"+key))}
        val keys=expected.keys.map{"bulletin:"+it}.toSet()
        assertEquals(18,MiniModelWorkshopIndex.bundled.filter{it.key in keys}.sumOf{it.rows.size})
        assertTrue(MiniModelWorkshopIndex.modelLinked("Isuzu","NQR").intersect(keys).isEmpty())
        assertTrue(MiniModelWorkshopIndex.modelLinked("Volvo","FH4").intersect(keys).isEmpty())
    }
    @Test fun asianOemBulletinsAreNavigationOnlyAndExplicitlyTagged(){
        val families=AsianTruckOemBulletins.entries.map{it.family}.toSet()
        assertEquals(18,families.size)
        assertTrue(families.all{MiniModelWorkshopIndex.systemFor("bulletin:"+it.name)!=null})
        assertEquals(TruckSystem.ENGINE,MiniModelWorkshopIndex.systemFor("vendor:CUMMINS_B67_INJECTOR_IK1201447"))
        assertEquals(TruckSystem.AFTERTREATMENT,MiniModelWorkshopIndex.systemFor("bulletin:HINO_J08_2015_17_FUEL_SB16019"))
        assertEquals(TruckSystem.VEHICLE_CONTROL,MiniModelWorkshopIndex.systemFor("bulletin:ISUZU_N_2022_FMS_SB22J001"))
        val keys=families.map{"bulletin:"+it.name}.toSet()+ "vendor:CUMMINS_B67_INJECTOR_IK1201447"
        assertTrue(MiniModelWorkshopIndex.modelLinked("Hino","500").intersect(keys).isEmpty())
        assertTrue(MiniModelWorkshopIndex.modelLinked("Isuzu","NQR").intersect(keys).isEmpty())
        assertTrue(MiniModelWorkshopIndex.modelLinked("Dongfeng","D310").intersect(keys).isEmpty())
    }
    @Test fun modelSuggestionsOnlyUseExplicitScope(){
        val daf=MiniModelWorkshopIndex.modelLinked("DAF","XF 105")
        assertTrue("bulletin:DAF_XF105_AUTOCOM_ENGINE" in daf)
        assertFalse("bulletin:DAF_XF105_AUTOCOM_ENGINE" in MiniModelWorkshopIndex.modelLinked("DAF","XF"))
        assertTrue(MiniModelWorkshopIndex.modelLinked("Volvo","FL").isEmpty())
        assertTrue("bulletin:MB_LEGACY_GS" in MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Axor"))
        assertEquals(setOf("bulletin:MB_WIS_TCM_2012","bulletin:MB_WIS_CPC_2012","bulletin:MB_WIS_EAPU_HALDEX_2020","bulletin:MB_WIS_EAPU_KNORR_2020","bulletin:MB_MP4_MCM","bulletin:MB_WIS_ACM_BM963_964","bulletin:MB_WIS_EBS_WABCO_BM963_964","bulletin:MB_WIS_EBS_KNORR_BM963_964","bulletin:MB_WIS_CLCS_BM963_964","bulletin:MB_WIS_RCM_BM963_964","bulletin:MB_WIS_TCC_BM963_964","bulletin:MB_WIS_TCO_BM963_964","bulletin:MB_WIS_TPM_BM963_964","bulletin:MB_WIS_IAC_BM963_964","bulletin:MB_WIS_ITH_BM963_964","bulletin:MB_WIS_SAS_BM963_964","bulletin:MB_WIS_ICUC_BM963_964","bulletin:MB_WIS_MSF_BM963_964","bulletin:MB_WIS_DCMD_BM963_964","bulletin:MB_WIS_RDF_BM963_964","bulletin:MB_WIS_HVAC_BM963_964","bulletin:MB_WIS_SCA_BM963_964","bulletin:MB_WIS_SRS_BM963_964","bulletin:MB_WIS_MS_BM963_964","bulletin:MB_WIS_PPC_BM963_964","bulletin:MB_WIS_ASA_BM963_964","bulletin:MB_WIS_SCH_BM963_964","bulletin:MB_WIS_DCMP_BM963_964","bulletin:MB_WIS_CGW_BM963_964","bulletin:MB_WIS_VRDU_BM963_964","bulletin:MB_WIS_BESO_BM963_964","bulletin:MB_WIS_PSM_BM963_964","bulletin:MB_WIS_EIS_BM963_964","bulletin:MB_WIS_ATA_BM963_964","bulletin:MB_WIS_TP_BM963_964","bulletin:MB_WIS_COM_BM963_964"),MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Arocs"))
    }
    @Test fun fh4LinksScoped2014ObservationsWithoutAssigningOtherVolvoModels(){
        val coverage=MiniModelCoverageIndex.forTruck("Volvo","FH4")
        assertTrue(coverage.scopedCodes.isNotEmpty())
        assertTrue(coverage.scopedCodes.all{it.observation&&it.key.startsWith("bulletin:VOLVO_FH4_2014_AUTOCOM_")})
        assertFalse(coverage.liveVerified)
        assertEquals(MiniModelWorkshopIndex.modelLinked("Volvo","FH"),MiniModelWorkshopIndex.modelLinked("Volvo","FH4"))
        assertTrue(MiniModelWorkshopIndex.modelLinked("Volvo","FH4").isNotEmpty())
        assertTrue(MiniModelWorkshopIndex.modelLinked("Volvo","FH Aero Electric").isEmpty())
    }
    @Test fun parameterDecoderAvailabilityDoesNotInventValues(){
        val engine=MiniModelWorkshopIndex.parameters(TruckSystem.ENGINE)
        assertEquals(190,engine.single{it.id=="rpm"}.signal?.spn)
        assertNull(engine.single{it.id=="rail_target"}.signal)
        val suspension=MiniModelWorkshopIndex.parameters(TruckSystem.SUSPENSION)
        assertEquals(1724,suspension.single{it.id=="asc_level_rl"}.signal?.spn)
        assertEquals(12,suspension.count{it.signal!=null})
        assertTrue(suspension.filterNot{it.id.startsWith("asc_")}.all{it.signal==null})
        assertTrue(MiniModelWorkshopIndex.parameters(TruckSystem.UNKNOWN).isEmpty())
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun volvoBrowsingIsBrandScopedAndPreservesExactCodes(){
        val families=MiniModelWorkshopIndex.volvoFamilies()
        assertTrue(families.isNotEmpty())
        assertTrue(families.all{it.key.startsWith("bulletin:VOLVO_")||it.key.startsWith("vendor:VOLVO_")})
        assertFalse(families.any{it.key.startsWith("bulletin:DAF_")})
        val query="MID 128 SID 21 FMI 3"
        val matches=families.flatMap{MiniModelWorkshopIndex.exactCodeRows(it,query)}
        assertTrue(matches.size>=2)
        assertTrue(matches.all{it.code==query})
        assertTrue(matches.map{it.family}.distinct().size>=2)
        assertTrue(families.all{MiniModelWorkshopIndex.exactCodeRows(it,"MID 128 SID 21").isEmpty()})
        assertTrue(families.all{MiniModelWorkshopIndex.exactCodeRows(it,"").isEmpty()})
        assertTrue(families.all{MiniModelWorkshopIndex.exactCodeRows(it,"MID 128"+0.toChar()).isEmpty()})
        assertTrue(MiniModelWorkshopIndex.modelLinked("Volvo","FH Aero Electric").isEmpty())
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun openingExactSearchRetainsMultipleScopedMatchesWithoutFuzzyRows(){
        val query="MID 128 SID 21 FMI 3"
        val family=MiniModelWorkshopIndex.volvoFamilies().first{MiniModelWorkshopIndex.exactCodeRows(it,query).isNotEmpty()}
        val first=MiniModelWorkshopIndex.exactCodeRows(family,query).first()
        val second=first.copy(scope=first.scope+" (other scope)")
        val fuzzy=first.copy(code=query+"0")
        val sample=family.copy(rows=listOf(first,second,fuzzy))
        assertEquals(listOf(first,second),MiniModelWorkshopIndex.openedFamilyRows(sample,query,query))
        assertEquals(sample.rows,MiniModelWorkshopIndex.openedFamilyRows(sample,"",query))
        assertEquals(sample.rows,MiniModelWorkshopIndex.openedFamilyRows(sample,query,null))
        assertEquals(listOf(fuzzy),MiniModelWorkshopIndex.openedFamilyRows(sample,query+"0",query))
    }
    @Test fun browsingKeepsExactCodesAndOriginalNamespace(){
        val rows=MiniModelWorkshopIndex.bundled.single{it.key=="bulletin:DAF_EBS2_DAVIE_XD"}
        assertTrue(MiniModelWorkshopIndex.searchRows(rows,"13-18").any{it.code=="13-18"})
        assertTrue(MiniModelWorkshopIndex.searchRows(rows,"\u0000").isEmpty())
        assertTrue(MiniModelWorkshopIndex.searchRows(rows,"").all{it.family==rows.key})
    }
}
