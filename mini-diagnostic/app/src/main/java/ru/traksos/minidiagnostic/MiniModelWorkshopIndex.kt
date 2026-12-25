package ru.traksos.minidiagnostic

// Navigation over the same TechBase snapshot used by the repair cards.
// System tags organize manuals; they are not identification or applicability.
internal data class MiniWorkshopFamily(
    val key:String,val title:String,val system:TruckSystem?,val rows:List<TruckReferenceExportRow>
)
internal data class MiniWorkshopParameter(
    val id:String,val title:String,val unit:String,val signal:MiniJ1939Signal?
)
internal object MiniModelWorkshopIndex {
    private val systems:Map<String,TruckSystem> = buildMap {
        // Scoped OEM bulletin navigation only; no ECU detection or model applicability.
        put("COMMERCIAL_ISB67_B101_NA",TruckSystem.ENGINE)
        put("COMMERCIAL_ISB_B67_MV_DURASTAR_NA",TruckSystem.AFTERTREATMENT)
        put("COMMERCIAL_X15_X114B_NA",TruckSystem.ENGINE)
        put("COMMERCIAL_VOLVO_D11H_D16H_NA",TruckSystem.ENGINE)
        put("COMMERCIAL_VOLVO_VN_US_2015",TruckSystem.ENGINE)
        put("COMMERCIAL_VOLVO_US10_US20",TruckSystem.ENGINE)
        put("COMMERCIAL_ISUZU_4HK1_MEX_2020",TruckSystem.ENGINE)
        put("CUMMINS_B67_INJECTOR_IK1201447",TruckSystem.ENGINE)
        put("CUMMINS_B67_ISB67_BREATHER_TSB140017",TruckSystem.ENGINE)
        put("CUMMINS_B67_ISB67_INJECTOR_TSB160006",TruckSystem.ENGINE)
        put("CUMMINS_B67_L9_EGR_TSB190181",TruckSystem.ENGINE)
        put("CUMMINS_B67_AIR_HEATER_TSB210032",TruckSystem.ENGINE)
        put("CUMMINS_L9_MISFIRE_TSB230065",TruckSystem.ENGINE)
        put("CUMMINS_B67_L9_FILTER_TSB210203",TruckSystem.ENGINE)
        put("HINO_J08_2015_16_EGR_SCB00116",TruckSystem.ENGINE)
        put("CUMMINS_F38_B67_L9_DEF_TSB170054",TruckSystem.AFTERTREATMENT)
        put("CUMMINS_B67_NOX_TSB240083",TruckSystem.AFTERTREATMENT)
        put("CUMMINS_B67_L9_CAL_TSB250204",TruckSystem.AFTERTREATMENT)
        put("HINO_J08_2013_DEF_TT12002",TruckSystem.AFTERTREATMENT)
        put("HINO_J08_2015_ATC_SB14012",TruckSystem.AFTERTREATMENT)
        put("HINO_J08_2015_17_FUEL_SB16019",TruckSystem.AFTERTREATMENT)
        put("HINO_J08_2011_21_NOX_NA",TruckSystem.AFTERTREATMENT)
        put("ISUZU_N_DCU_2011_15_SB14L002A",TruckSystem.AFTERTREATMENT)
        put("ISUZU_N_2022_24_IE1_CB24L001",TruckSystem.AFTERTREATMENT)
        put("ISUZU_N_2022_FMS_SB22J001",TruckSystem.VEHICLE_CONTROL)
        put("IVECO_STRALIS_2008_MS62_P142V63",TruckSystem.ENGINE)
        put("IVECO_EUROCARGO_TECTOR_EDC7_SW33_1",TruckSystem.ENGINE)
        put("IVECO_LA_EDC7UC31_ET_TN_440_24",TruckSystem.ENGINE)
        put("IVECO_LA_WABCO_D_ET_TN_440_24",TruckSystem.BRAKES)
        put("IVECO_LA_DCU15_V74_ET_TN_440_24",TruckSystem.AFTERTREATMENT)
        put("IVECO_LA_MET_ET_TN_440_24",TruckSystem.BODY)
        put("IVECO_LA_CLC_ET_TN_440_24",TruckSystem.BODY)
        put("IVECO_LA_IBC2_ET_TN_440_24",TruckSystem.BODY)
        put("IVECO_LA_IBC3_ET_TN_440_24",TruckSystem.BODY)
        put("IVECO_LA_EST42_ET_TN_440_24",TruckSystem.RETARDER)
        put("SCANIA_EMS_PDE_R6",TruckSystem.ENGINE)
        put("SCANIA_EMS_RAIL_REF",TruckSystem.ENGINE)
        put("SCANIA_EMS_SUPPLY_REF",TruckSystem.ENGINE)
        put("SCANIA_EMS_2098_AIR_REF",TruckSystem.ENGINE)
        put("SCANIA_EMS_2089_AIR_REF",TruckSystem.ENGINE)
        put("SCANIA_OPTICRUISE_1995",TruckSystem.TRANSMISSION)
        put("SCANIA_GMS_1548413",TruckSystem.TRANSMISSION)
        put("SCANIA_GMS_ALLISON_REF",TruckSystem.TRANSMISSION)
        put("SCANIA_EBS2_BLINK",TruckSystem.BRAKES)
        put("SCANIA_BMS_2065508",TruckSystem.BRAKES)
        put("SCANIA_APS_LEGACY",TruckSystem.BRAKES)
        put("SCANIA_EMS_NOX_INFO_R6",TruckSystem.AFTERTREATMENT)
        put("SCANIA_EEC3_LEGACY",TruckSystem.AFTERTREATMENT)
        put("SCANIA_SMS_6_REF",TruckSystem.SUSPENSION)
        put("SCANIA_SMS_3_REF",TruckSystem.SUSPENSION)
        put("SCANIA_ICL2_R12",TruckSystem.INSTRUMENTS)
        put("SCANIA_ICL_LEGACY_REF",TruckSystem.INSTRUMENTS)
        put("SCANIA_COO_LEGACY",TruckSystem.VEHICLE_CONTROL)
        put("SCANIA_BWS_R13",TruckSystem.BODY)
        put("SCANIA_VIS_CUV_R13",TruckSystem.BODY)
        put("SCANIA_AHS_ATA_R12",TruckSystem.BODY)
        put("SCANIA_CCS_ACC_R11",TruckSystem.BODY)
        put("SCANIA_AHS_CTS_R11",TruckSystem.BODY)
        put("SCANIA_RET_4_BLINK",TruckSystem.RETARDER)
        put("SCANIA_RET_1548413",TruckSystem.RETARDER)
        put("VOLVO_D16A_EDC_SAMPLE",TruckSystem.ENGINE)
        put("VOLVO_FH16_2010_OPUS_ENGINE",TruckSystem.ENGINE)
        put("VOLVO_VECTRO2_COMMON",TruckSystem.ENGINE)
        put("VOLVO_VECTRO2_D7C",TruckSystem.ENGINE)
        put("VOLVO_VECTRO2_D12BC",TruckSystem.ENGINE)
        put("VOLVO_VECTRO2_D7C_D12C",TruckSystem.ENGINE)
        put("VOLVO_VECTRO2_D12B",TruckSystem.ENGINE)
        put("VOLVO_D12A_BLINK_SECONDARY",TruckSystem.ENGINE)
        put("VOLVO_TD_EDC_SECONDARY",TruckSystem.ENGINE)
        put("VOLVO_TD122FS_EDC_SECONDARY",TruckSystem.ENGINE)
        put("VOLVO_FL6_D6B_FST23104",TruckSystem.ENGINE)
        put("VOLVO_D6B_FUEL_SECONDARY",TruckSystem.ENGINE)
        put("VOLVO_D6B_D7C_D10B_D12C_FUEL_SECONDARY",TruckSystem.ENGINE)
        put("VOLVO_CR_K40914241_NA",TruckSystem.ENGINE)
        put("VOLVO_CR_FILTER_K01029637_NA",TruckSystem.ENGINE)
        put("VOLVO_ECM_FSB284064_NA",TruckSystem.ENGINE)
        put("VOLVO_EMS_SECONDARY_FUEL_SENSORS",TruckSystem.ENGINE)
        put("VOLVO_FUEL_RD19026",TruckSystem.ENGINE)
        put("VOLVO_RAIL_FSB284070",TruckSystem.ENGINE)
        put("VOLVO_FH4_2014_AUTOCOM_EMS",TruckSystem.ENGINE)
        put("VOLVO_EECU_284_102_08",TruckSystem.ENGINE)
        put("VOLVO_EECU_D9A_D12D_D16C",TruckSystem.ENGINE)
        put("VOLVO_EPRV_RD24041",TruckSystem.ENGINE)
        put("VOLVO_EGR_RD20008",TruckSystem.ENGINE)
        put("VOLVO_FH16_2010_OPUS_TRANSMISSION",TruckSystem.TRANSMISSION)
        put("VOLVO_ISHIFT_AMTF_CAL_2022",TruckSystem.TRANSMISSION)
        put("VOLVO_ISHIFT_AMTDF_X1_2021",TruckSystem.TRANSMISSION)
        put("VOLVO_ISHIFT_TECU_HARNESS_2022",TruckSystem.TRANSMISSION)
        put("VOLVO_ISHIFT_CCA_2021",TruckSystem.TRANSMISSION)
        put("VOLVO_ISHIFT_CLUTCH_PROTECTION_2021",TruckSystem.TRANSMISSION)
        put("VOLVO_ISHIFT_IMPACT_2025_SECONDARY",TruckSystem.TRANSMISSION)
        put("VOLVO_ISHIFT_430_13_01_NA",TruckSystem.TRANSMISSION)
        put("VOLVO_MID185_APM_SECONDARY",TruckSystem.BRAKES)
        put("VOLVO_MID136_WHEEL_ACU",TruckSystem.BRAKES)
        put("VOLVO_MID136_ABS_ACU",TruckSystem.BRAKES)
        put("VOLVO_MID136_EBS_ACU",TruckSystem.BRAKES)
        put("VOLVO_ACM_FSB284064_NA",TruckSystem.AFTERTREATMENT)
        put("VOLVO_ACM_RD21001",TruckSystem.AFTERTREATMENT)
        put("VOLVO_ACM_PCODE_SECONDARY",TruckSystem.AFTERTREATMENT)
        put("VOLVO_DEF_RD21038",TruckSystem.AFTERTREATMENT)
        put("VOLVO_EGT_RD17026",TruckSystem.AFTERTREATMENT)
        put("VOLVO_ECS_MID150_SECONDARY",TruckSystem.SUSPENSION)
        put("VOLVO_FH16_2010_OPUS_INSTRUMENT",TruckSystem.INSTRUMENTS)
        put("VOLVO_MID220_TACHO_SECONDARY",TruckSystem.INSTRUMENTS)
        put("VOLVO_MID140_GROUP28_NA",TruckSystem.INSTRUMENTS)
        put("VOLVO_FH16_2010_OPUS_VECU",TruckSystem.VEHICLE_CONTROL)
        put("VOLVO_FH4_2014_AUTOCOM_VMCU",TruckSystem.VEHICLE_CONTROL)
        put("VOLVO_MID163_IMMO_SECONDARY",TruckSystem.VEHICLE_CONTROL)
        put("VOLVO_MID144_FH_SECONDARY",TruckSystem.VEHICLE_CONTROL)
        put("VOLVO_FH16_2010_OPUS_LIGHTING",TruckSystem.BODY)
        put("VOLVO_FH4_2014_AUTOCOM_CIOM",TruckSystem.BODY)
        put("VOLVO_FH4_2014_AUTOCOM_RCIOM",TruckSystem.BODY)
        put("VOLVO_FH4_2014_AUTOCOM_TGW",TruckSystem.BODY)
        put("VOLVO_MID146_GROUP87_NA",TruckSystem.BODY)
        put("VOLVO_MID249_BBM_SECONDARY",TruckSystem.BODY)
        put("VOLVO_MID216_LAMPS_SECONDARY",TruckSystem.BODY)
        put("VOLVO_LCM_23078912_NA",TruckSystem.BODY)
        put("VOLVO_VHD_LCM_2021_NA",TruckSystem.BODY)
        put("VOLVO_MID222_RETARDER_SECONDARY",TruckSystem.RETARDER)
        put("SHACMAN_MISC_NBR_REFERENCE",TruckSystem.UNKNOWN)
        put("SHACMAN_STEERING_NBR_REFERENCE",TruckSystem.VEHICLE_CONTROL)
        put("SHACMAN_MOTOR_CONTROLLER_NBR_REFERENCE",TruckSystem.VEHICLE_CONTROL)
        put("SHACMAN_TEL_NBR_REFERENCE",TruckSystem.BODY)
        put("SHACMAN_BMS_NBR_REFERENCE",TruckSystem.VEHICLE_CONTROL)
        put("SHACMAN_BATTERY_COOLING_NBR_REFERENCE",TruckSystem.VEHICLE_CONTROL)
        put("SHACMAN_MMI_NBR_REFERENCE",TruckSystem.BODY)
        put("SHACMAN_DCDC_NBR_REFERENCE",TruckSystem.VEHICLE_CONTROL)
        put("SHACMAN_EMBEDDED_NBR_REFERENCE",TruckSystem.VEHICLE_CONTROL)
        put("SHACMAN_LKA_NBR_REFERENCE",TruckSystem.VEHICLE_CONTROL)
        put("SHACMAN_CHASSIS_NBR_REFERENCE",TruckSystem.SUSPENSION)
        put("WEICHAI_OH6_NBR_REFERENCE",TruckSystem.ENGINE)
        put("SHACMAN_EVM_NBR_REFERENCE",TruckSystem.BODY)
        put("SHACMAN_PEPS_NBR_REFERENCE",TruckSystem.BODY)
        put("WEICHAI_WISE11_NBR_REFERENCE",TruckSystem.ENGINE)
        put("WEICHAI_WISE11_BOSCH_NBR_REFERENCE",TruckSystem.ENGINE)
        put("SHACMAN_BCM_NBR_REFERENCE",TruckSystem.BODY)
        put("SHACMAN_DCM_NBR_REFERENCE",TruckSystem.BODY)
        put("SHACMAN_TPMS_NBR_REFERENCE",TruckSystem.INSTRUMENTS)
        put("SHACMAN_ADAS_NBR_REFERENCE",TruckSystem.VEHICLE_CONTROL)
        listOf("FUSO_4M50_TWDE0926", "FUSO_4P10_2011_DISPLAY").forEach{put(it,TruckSystem.ENGINE)}
        listOf("MB_LEGACY_FLA", "MB_PLD_SKN_1996", "MB_LEGACY_MR", "MB_MP4_MCM", "HINO_DENSO_2004_2007", "HINO_DENSO_2010", "ISUZU_N_4HK1_DENSO_2011", "ISUZU_N_4HK1_ECM_NA", "VOLVO_MACK_EGR_NA", "DETROIT_GHG14_THROTTLE", "CUMMINS_ISX_PROSTAR_COOLANT", "CUMMINS_ISX15_2013_ECM", "PACCAR_MX_NA", "DAF_XF105_AUTOCOM_ENGINE", "DETROIT_MCM_GHG17", "KAMAZ_EDC7_BLINK", "WEICHAI_EDC17", "WEICHAI_WISE15C", "SINOTRUK_MC_CHINA_VI", "SCANIA_EMS_S6", "YAMZ_EDC7_NO_OBD", "YAMZ_EDC17_CAN", "CUMMINS_J1939_IK1200101", "DAF_DMCI_P_REFERENCE", "MAN_EDC7_SPN_PARTIAL", "MAN_EDC7_INJECTOR_PAIRS", "IVECO_EDC_BLINK_MS62_REFERENCE", "RENAULT_PREMIUM_DXI11_2009_ENGINE_OBS", "DONGFENG_D310_CUMMINS_CHINA_IV", "WEICHAI_WISE10_EXTENDED", "WEICHAI_WISE13A_EXTENDED", "YUCHAI_CE108_REFERENCE", "YUCHAI_DELPHI_REFERENCE", "YUCHAI_ECI_REFERENCE").forEach{put(it,TruckSystem.ENGINE)}
        listOf("EATON_ULTRASHIFT_PLUS", "EATON_FULLER_ADVANTAGE", "EATON_ENDURANT_HD", "EATON_ENDURANT_XD", "VOLVO_ISHIFT_CD", "VOLVO_ISHIFT_2009_NA", "VOLVO_SELECTOR_2009_NA", "PACCAR_TX_T024", "MB_GSII_TEACH_930_934", "MB_LEGACY_GS", "MB_WIS_TCM_2012", "ALLISON_3000_4000_GEN5_6", "DAF_AS_TRONIC_DAVIE_XD", "FAST_AMT_EXTENDED").forEach{put(it,TruckSystem.TRANSMISSION)}
        listOf("WABCO_ABS_C_TP94157_NA", "MB_LEGACY_ABS", "MB_BS_ATEGO2_REFERENCE", "MB_LEGACY_BS", "MB_MP4_EBS", "MB_WIS_EBS_WABCO_BM963_964", "MB_WIS_EBS_KNORR_BM963_964", "MB_WIS_EAPU_HALDEX_2020", "MB_WIS_EAPU_KNORR_2020", "WABCO_MBSP", "MAN_KNORR_EBS5", "BENDIX_EC80_ABS_ATC", "DAF_XF105_AUTOCOM_EBS", "DAF_EBS2_DAVIE_XD", "RENAULT_PREMIUM_2009_EBS_BASIC_OBS", "RENAULT_PREMIUM_2009_AIR_DRYER_OBS", "WABCO_EAP_MM1696", "SHACMAN_ABS_NBR_REFERENCE", "SHACMAN_EBS_NBR_REFERENCE", "SHACMAN_BRAKE_BOOSTER_NBR_REFERENCE").forEach{put(it,TruckSystem.BRAKES)}
        listOf("MB_MP4_ACM", "MB_WIS_ACM_BM963_964", "ISUZU_N_4HK1_DCU_NA", "CUMMINS_ISX15_CM2350_AFI", "VOLVO_US17_US20", "DETROIT_ACM3_24CSA08", "DETROIT_ACM_EPA10", "NAVISTAR_SCR_IK0700079").forEach{put(it,TruckSystem.AFTERTREATMENT)}
        listOf("MB_WIS_CLCS_BM963_964", "MB_LEGACY_NR", "MB_MP4_CLCS", "WABCO_OPTIRIDE_12V", "SHACMAN_ECAS_NBR_REFERENCE").forEach{put(it,TruckSystem.SUSPENSION)}
        listOf("MB_WIS_TCO_BM963_964", "MB_WIS_ICUC_BM963_964", "MB_WIS_MS_BM963_964", "MB_LEGACY_INS", "MB_LEGACY_WS", "MB_LEGACY_FTCO", "DAF_XF105_AUTOCOM_VDO", "DAF_XF105_AUTOCOM_STONERIDGE", "VOLVO_VN_MID140_FSB381014", "MAN_STONERIDGE_BASELINE_HIGHLINE", "SHACMAN_IC_NBR_REFERENCE").forEach{put(it,TruckSystem.INSTRUMENTS)}
        listOf("MB_WIS_TPM_BM963_964", "MB_WIS_SAS_BM963_964", "MB_WIS_RDF_BM963_964", "MB_WIS_PPC_BM963_964", "MB_WIS_ASA_BM963_964", "MB_WIS_VRDU_BM963_964", "MB_LEGACY_FR", "MB_WIS_CPC_2012", "DAF_XF105_AUTOCOM_VIC3", "VOLVO_VECU_2007_NA", "WABCO_ONGUARD_MM1306", "DETROIT_CPC_GHG17", "MAN_FFR_DISPLAY_TYPE", "SHACMAN_VCU_NBR_REFERENCE", "SHACMAN_DMS_NBR_REFERENCE").forEach{put(it,TruckSystem.VEHICLE_CONTROL)}
        listOf("MB_WIS_TCC_BM963_964", "MB_WIS_IAC_BM963_964", "MB_WIS_ITH_BM963_964", "MB_WIS_MSF_BM963_964", "MB_WIS_DCMD_BM963_964", "MB_WIS_HVAC_BM963_964", "MB_WIS_SCA_BM963_964", "MB_WIS_SRS_BM963_964", "MB_WIS_SCH_BM963_964", "MB_WIS_DCMP_BM963_964", "MB_WIS_CGW_BM963_964", "MB_WIS_BESO_BM963_964", "MB_LEGACY_HZR", "MB_LEGACY_ZHE", "MB_WIS_EIS_BM963_964", "MB_WIS_ATA_BM963_964", "MB_WIS_TP_BM963_964", "MB_WIS_COM_BM963_964", "MB_WIS_PSM_BM963_964", "MB_LEGACY_PSM", "MB_MP4_CGW", "DAF_XF105_AUTOCOM_CDS3", "MAN_ZBR_SOURCE_TYPE", "SHACMAN_GATEWAY_NBR_REFERENCE").forEach{put(it,TruckSystem.BODY)}
        listOf("MB_WIS_RCM_BM963_964", "DAF_ZF_INTARDER_EST42").forEach{put(it,TruckSystem.RETARDER)}
        put("HINO_J08_DPF_C2023",TruckSystem.AFTERTREATMENT)
        put("HINO_J05_DPF_C2023",TruckSystem.AFTERTREATMENT)
        put("HINO_J05_2018_19_SCR_SB18004",TruckSystem.AFTERTREATMENT)
        put("HINO_J05_2013_16_SCR_SB17018",TruckSystem.AFTERTREATMENT)
        put("HINO_J08_SCR_SB15042",TruckSystem.AFTERTREATMENT)
        put("HINO_J08_SCR_SB15044",TruckSystem.AFTERTREATMENT)
        put("HINO_DEF_U02A2_SB15030",TruckSystem.AFTERTREATMENT)
        put("HINO_CONV_DCU_SB16015",TruckSystem.AFTERTREATMENT)
        put("HINO_COE_DCU_SB16016",TruckSystem.AFTERTREATMENT)
        put("HINO_J08_TURBO_TT15026",TruckSystem.ENGINE)
        put("HINO_J08_SCR_SB14028",TruckSystem.AFTERTREATMENT)
        put("ISUZU_N_4HK1_FUEL_SB21J001",TruckSystem.ENGINE)
        put("FUSO_FE_FG_EEC_C1006210",TruckSystem.ENGINE)
        put("FUSO_FE_FG_DUONIC_C1005630",TruckSystem.TRANSMISSION)
        put("DETROIT_DT12_DDC_SVC_0140_2017",TruckSystem.TRANSMISSION)
        put("HINO_L_2022_24_WABCO_807",TruckSystem.BRAKES)
        put("ALLISON_1000_2000_GEN6_HALL",TruckSystem.TRANSMISSION)
        put("DTNA_MERITOR_WABCO_ESC_FL809",TruckSystem.BRAKES)
    }
    fun systemFor(family:String):TruckSystem? = systems[family.substringAfter(':',family)]
    fun group(rows:List<TruckReferenceExportRow>):List<MiniWorkshopFamily> =
        rows.groupBy{it.family}.map{(key,entries)->
            val id=key.substringAfter(':',"")
            val title=when(key.substringBefore(':')){
                "vendor" -> TruckVendorFamily.entries.firstOrNull{it.name==id}?.title
                "bulletin" -> BulletinFamily.entries.firstOrNull{it.name==id}?.title
                "trailer","auxiliary" -> DisplayReferenceEdition.entries.firstOrNull{it.name==id}?.title
                else -> null
            }?:key
            MiniWorkshopFamily(key,title,systemFor(key),entries)
        }.sortedBy{it.title}
    val bundled:List<MiniWorkshopFamily> by lazy { group(TechBaseReferenceSnapshot.rows()) }
    fun forKind(kind:VehicleKind,families:List<MiniWorkshopFamily> = bundled):List<MiniWorkshopFamily> =
        families.filter{ f -> if(kind==VehicleKind.TRUCK) f.key.startsWith("vendor:")||f.key.startsWith("bulletin:")
            else f.key.startsWith("trailer:")||f.key.startsWith("auxiliary:") }
    // Only explicit scope matches in the model audit count as direct model links.
    // Other manuals stay separately selectable, never attributed to the vehicle.
    fun modelLinked(maker:String,model:String,families:List<MiniWorkshopFamily> = bundled):Set<String> {
        val refs=MiniModelCoverageIndex.forTruck(maker,model).scopedCodes
        return families.filter{f->refs.any{ref->ref.key==f.key && f.rows.any{it.family==ref.key && it.scope==ref.scope}}}.map{it.key}.toSet()
    }
    // Browse by named make/aggregate families; these are candidates, not fitment.
    private val makePrefixes=mapOf(
        "Volvo" to setOf("VOLVO_"), "Scania" to setOf("SCANIA_"),
        "Mercedes-Benz" to setOf("MB_"), "MAN" to setOf("MAN_"),
        "IVECO" to setOf("IVECO_"), "DAF" to setOf("DAF_"),
        "Renault Trucks" to setOf("RENAULT_"), "КамАЗ" to setOf("KAMAZ_"),
        "МАЗ" to setOf("MAZ_","YAMZ_"), "Shacman" to setOf("SHACMAN_"),
        "HOWO" to setOf("SINOTRUK_"), "SITRAK" to setOf("SINOTRUK_"),
        "Dongfeng" to setOf("DONGFENG_"), "Isuzu" to setOf("ISUZU_"),
        "Hino" to setOf("HINO_"), "Mitsubishi Fuso" to setOf("FUSO_")
    )
    fun brandCandidates(maker:String?,families:List<MiniWorkshopFamily> = bundled):Set<String> {
        val prefixes=makePrefixes.entries.firstOrNull{it.key.equals(maker,ignoreCase=true)}?.value.orEmpty()
        val shared=if(maker.equals("Shacman",ignoreCase=true))setOf(
            "WEICHAI_OH6_NBR_REFERENCE","WEICHAI_WISE11_NBR_REFERENCE","WEICHAI_WISE11_BOSCH_NBR_REFERENCE",
            "WEICHAI_EDC17","WEICHAI_WISE15C","WEICHAI_WISE10_EXTENDED","WEICHAI_WISE13A_EXTENDED",
            "YUCHAI_CE108_REFERENCE","YUCHAI_DELPHI_REFERENCE","YUCHAI_ECI_REFERENCE","FAST_AMT_EXTENDED"
        )else emptySet()
        return families.filter{f->
            val namespace=f.key.substringBefore(':')
            val id=f.key.substringAfter(':',"")
            namespace in setOf("vendor","bulletin") &&
                (prefixes.any{id.startsWith(it)} || id in shared)
        }.map{it.key}.toSet()
    }
    fun inVehicleScope(family:MiniWorkshopFamily,linked:Set<String>,candidates:Set<String>,showAll:Boolean):Boolean =
        showAll || family.key in linked || family.key in candidates
    // Brand filtering is a browsing aid, never proof of vehicle compatibility.
    fun volvoFamilies(families:List<MiniWorkshopFamily> = bundled):List<MiniWorkshopFamily> =
        families.filter { f ->
            val namespace=f.key.substringBefore(':')
            (namespace=="bulletin"||namespace=="vendor") && f.key.substringAfter(':',"").startsWith("VOLVO_")
        }
    // Preserve the exact code, separator and subtype. No fuzzy conversion.
    fun exactCodeRows(family:MiniWorkshopFamily,query:String):List<TruckReferenceExportRow>{
        val q=query.trim()
        if(q.isEmpty()||q.length>100||q.any{it.isISOControl()})return emptyList()
        return family.rows.filter{it.code.equals(q,ignoreCase=true)}
    }
    // Opening an exact-code result must preserve all exact matches, not fall back to a full or fuzzy list.
    fun openedFamilyRows(family:MiniWorkshopFamily,query:String,exactEntryQuery:String?):List<TruckReferenceExportRow> =
        if(exactEntryQuery!=null&&query==exactEntryQuery)exactCodeRows(family,query) else searchRows(family,query)
    fun searchRows(family:MiniWorkshopFamily,query:String):List<TruckReferenceExportRow>{
        val q=query.trim()
        if(q.length>100||q.any{it.isISOControl()})return emptyList()
        return if(q.isEmpty())family.rows else family.rows.filter{it.code.contains(q,ignoreCase=true)||it.description.contains(q,ignoreCase=true)}
    }
    // Presence of a standard decoding definition is not proof of vehicle output,
    // a supported PID, a diagnostic normal range, or live CDP+ communication.
    fun parameters(system:TruckSystem):List<MiniWorkshopParameter> =
        MiniParameterCatalog.graphs(system).flatMap{it.channels}.distinctBy{it.id}.map{channel->
            MiniWorkshopParameter(channel.id,channel.title,channel.unit,MiniJ1939Parameters.signals.singleOrNull{it.channel==channel.id})
        }
}
