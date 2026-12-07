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
        listOf("VOLVO_D16A_EDC_SAMPLE", "VOLVO_FH16_2010_OPUS_ENGINE", "VOLVO_VECTRO2_COMMON", "VOLVO_VECTRO2_D7C", "VOLVO_VECTRO2_D12BC", "VOLVO_VECTRO2_D7C_D12C", "VOLVO_VECTRO2_D12B", "VOLVO_D12A_BLINK_SECONDARY", "VOLVO_TD_EDC_SECONDARY", "VOLVO_TD122FS_EDC_SECONDARY", "VOLVO_FL6_D6B_FST23104", "VOLVO_D6B_FUEL_SECONDARY", "VOLVO_D6B_D7C_D10B_D12C_FUEL_SECONDARY", "VOLVO_CR_K40914241_NA", "VOLVO_CR_FILTER_K01029637_NA", "VOLVO_ECM_FSB284064_NA", "VOLVO_EMS_SECONDARY_FUEL_SENSORS", "VOLVO_FUEL_RD19026", "VOLVO_RAIL_FSB284070", "VOLVO_FH4_2014_AUTOCOM_EMS", "VOLVO_EECU_284_102_08", "VOLVO_EECU_D9A_D12D_D16C", "VOLVO_EPRV_RD24041", "VOLVO_EGR_RD20008", "HINO_DENSO_2004_2007", "HINO_DENSO_2010", "ISUZU_N_4HK1_DENSO_2011", "ISUZU_N_4HK1_ECM_NA", "VOLVO_MACK_EGR_NA", "DETROIT_GHG14_THROTTLE", "CUMMINS_ISX_PROSTAR_COOLANT", "CUMMINS_ISX15_2013_ECM", "PACCAR_MX_NA", "DAF_XF105_AUTOCOM_ENGINE", "DETROIT_MCM_GHG17", "KAMAZ_EDC7_BLINK", "WEICHAI_EDC17", "WEICHAI_WISE15C", "SINOTRUK_MC_CHINA_VI", "SCANIA_EMS_S6", "YAMZ_EDC7_NO_OBD", "YAMZ_EDC17_CAN", "CUMMINS_J1939_IK1200101", "DAF_DMCI_P_REFERENCE", "MAN_EDC7_SPN_PARTIAL", "MAN_EDC7_INJECTOR_PAIRS", "IVECO_EDC_BLINK_MS62_REFERENCE", "RENAULT_PREMIUM_DXI11_2009_ENGINE_OBS", "DONGFENG_D310_CUMMINS_CHINA_IV", "WEICHAI_WISE10_EXTENDED", "WEICHAI_WISE13A_EXTENDED", "YUCHAI_CE108_REFERENCE", "YUCHAI_DELPHI_REFERENCE", "YUCHAI_ECI_REFERENCE").forEach{put(it,TruckSystem.ENGINE)}
        listOf("VOLVO_FH16_2010_OPUS_TRANSMISSION", "VOLVO_ISHIFT_AMTF_CAL_2022", "VOLVO_ISHIFT_AMTDF_X1_2021", "VOLVO_ISHIFT_TECU_HARNESS_2022", "VOLVO_ISHIFT_CCA_2021", "VOLVO_ISHIFT_CLUTCH_PROTECTION_2021", "VOLVO_ISHIFT_IMPACT_2025_SECONDARY", "VOLVO_ISHIFT_430_13_01_NA", "EATON_ULTRASHIFT_PLUS", "EATON_FULLER_ADVANTAGE", "EATON_ENDURANT_HD", "EATON_ENDURANT_XD", "VOLVO_ISHIFT_CD", "VOLVO_ISHIFT_2009_NA", "VOLVO_SELECTOR_2009_NA", "PACCAR_TX_T024", "MB_LEGACY_GS", "ALLISON_3000_4000_GEN5_6", "DAF_AS_TRONIC_DAVIE_XD", "FAST_AMT_EXTENDED").forEach{put(it,TruckSystem.TRANSMISSION)}
        listOf("VOLVO_MID185_APM_SECONDARY", "VOLVO_MID136_WHEEL_ACU", "VOLVO_MID136_ABS_ACU", "VOLVO_MID136_EBS_ACU", "WABCO_MBSP", "MAN_KNORR_EBS5", "BENDIX_EC80_ABS_ATC", "DAF_XF105_AUTOCOM_EBS", "DAF_EBS2_DAVIE_XD", "RENAULT_PREMIUM_2009_EBS_BASIC_OBS", "RENAULT_PREMIUM_2009_AIR_DRYER_OBS", "WABCO_EAP_MM1696", "SHACMAN_ABS_NBR_REFERENCE", "SHACMAN_EBS_NBR_REFERENCE", "SHACMAN_BRAKE_BOOSTER_NBR_REFERENCE").forEach{put(it,TruckSystem.BRAKES)}
        listOf("VOLVO_ACM_FSB284064_NA", "VOLVO_ACM_RD21001", "VOLVO_ACM_PCODE_SECONDARY", "VOLVO_DEF_RD21038", "VOLVO_EGT_RD17026", "ISUZU_N_4HK1_DCU_NA", "CUMMINS_ISX15_CM2350_AFI", "VOLVO_US17_US20", "DETROIT_ACM3_24CSA08", "DETROIT_ACM_EPA10", "NAVISTAR_SCR_IK0700079").forEach{put(it,TruckSystem.AFTERTREATMENT)}
        listOf("VOLVO_ECS_MID150_SECONDARY", "WABCO_OPTIRIDE_12V", "SHACMAN_ECAS_NBR_REFERENCE").forEach{put(it,TruckSystem.SUSPENSION)}
        listOf("VOLVO_FH16_2010_OPUS_INSTRUMENT", "VOLVO_MID220_TACHO_SECONDARY", "VOLVO_MID140_GROUP28_NA", "DAF_XF105_AUTOCOM_VDO", "DAF_XF105_AUTOCOM_STONERIDGE", "VOLVO_VN_MID140_FSB381014", "MAN_STONERIDGE_BASELINE_HIGHLINE", "SHACMAN_IC_NBR_REFERENCE").forEach{put(it,TruckSystem.INSTRUMENTS)}
        listOf("VOLVO_FH16_2010_OPUS_VECU", "VOLVO_FH4_2014_AUTOCOM_VMCU", "VOLVO_MID163_IMMO_SECONDARY", "VOLVO_MID144_FH_SECONDARY", "DAF_XF105_AUTOCOM_VIC3", "VOLVO_VECU_2007_NA", "WABCO_ONGUARD_MM1306", "DETROIT_CPC_GHG17", "MAN_FFR_DISPLAY_TYPE", "SHACMAN_VCU_NBR_REFERENCE", "SHACMAN_DMS_NBR_REFERENCE").forEach{put(it,TruckSystem.VEHICLE_CONTROL)}
        listOf("VOLVO_FH16_2010_OPUS_LIGHTING", "VOLVO_FH4_2014_AUTOCOM_CIOM", "VOLVO_FH4_2014_AUTOCOM_RCIOM", "VOLVO_FH4_2014_AUTOCOM_TGW", "VOLVO_MID146_GROUP87_NA", "VOLVO_MID249_BBM_SECONDARY", "VOLVO_MID216_LAMPS_SECONDARY", "VOLVO_LCM_23078912_NA", "VOLVO_VHD_LCM_2021_NA", "DAF_XF105_AUTOCOM_CDS3", "MAN_ZBR_SOURCE_TYPE", "SHACMAN_GATEWAY_NBR_REFERENCE").forEach{put(it,TruckSystem.BODY)}
        listOf("VOLVO_MID222_RETARDER_SECONDARY", "DAF_ZF_INTARDER_EST42").forEach{put(it,TruckSystem.RETARDER)}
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
        return families.filter{f->refs.any{ref->ref.title==f.title && f.rows.any{it.scope==ref.scope}}}.map{it.key}.toSet()
    }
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
