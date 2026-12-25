package ru.traksos.minidiagnostic

// Stable, reversible transport format for a future techbase import. No network or user data.
data class TruckReferenceExportRow(val family: String, val format: String, val code: String,
    val description: String, val source: String, val scope: String)

object TruckReferenceExport {
    fun bulletinFormat(family:BulletinFamily):String = when(family) {
                BulletinFamily.VOLVO_FH4_2014_AUTOCOM_EMS,
                BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,
                BulletinFamily.VOLVO_FH4_2014_AUTOCOM_CIOM,
                BulletinFamily.VOLVO_FH4_2014_AUTOCOM_RCIOM,
                BulletinFamily.VOLVO_FH4_2014_AUTOCOM_TGW,
                BulletinFamily.DAF_XF105_AUTOCOM_ENGINE,
                BulletinFamily.DAF_XF105_AUTOCOM_EBS,
                BulletinFamily.DAF_XF105_AUTOCOM_CDS3,
                BulletinFamily.DAF_XF105_AUTOCOM_VDO,
                BulletinFamily.DAF_XF105_AUTOCOM_STONERIDGE,
                BulletinFamily.DAF_XF105_AUTOCOM_VIC3 -> "observed_autocom_report_code"
                BulletinFamily.SCANIA_EMS_PDE_R6,
                BulletinFamily.SCANIA_EMS_NOX_INFO_R6,
                BulletinFamily.SCANIA_EMS_RAIL_REF,
                BulletinFamily.SCANIA_EMS_SUPPLY_REF,
                BulletinFamily.SCANIA_EMS_2098_AIR_REF,
                BulletinFamily.SCANIA_EMS_2089_AIR_REF,
                BulletinFamily.SCANIA_SMS_6_REF,
                BulletinFamily.SCANIA_SMS_3_REF,
                BulletinFamily.SCANIA_ICL_LEGACY_REF,
                BulletinFamily.SCANIA_OPTICRUISE_1995,
                BulletinFamily.SCANIA_GMS_1548413,
                BulletinFamily.SCANIA_RET_1548413,
                BulletinFamily.SCANIA_GMS_ALLISON_REF,
                BulletinFamily.SCANIA_BMS_2065508,
                BulletinFamily.SCANIA_CCS_ACC_R11,
                BulletinFamily.SCANIA_AHS_CTS_R11,
                BulletinFamily.SCANIA_AHS_ATA_R12,
                BulletinFamily.SCANIA_ICL2_R12,
                BulletinFamily.SCANIA_BWS_R13,
                BulletinFamily.SCANIA_VIS_CUV_R13,
                BulletinFamily.SCANIA_APS_LEGACY,
                BulletinFamily.SCANIA_EEC3_LEGACY,
                BulletinFamily.SCANIA_COO_LEGACY -> "manufacturer_display_code"
                BulletinFamily.SCANIA_RET_4_BLINK,
                BulletinFamily.SCANIA_EBS2_BLINK -> "blink"
                BulletinFamily.MAN_EDC7_SPN_PARTIAL -> "spn_component_only"
                BulletinFamily.MAN_EDC7_INJECTOR_PAIRS,
                BulletinFamily.IVECO_LA_EDC7UC31_ET_TN_440_24,
                BulletinFamily.IVECO_LA_DCU15_V74_ET_TN_440_24,
                BulletinFamily.IVECO_LA_WABCO_D_ET_TN_440_24,
                BulletinFamily.IVECO_LA_IBC2_ET_TN_440_24,
                BulletinFamily.IVECO_LA_IBC3_ET_TN_440_24,
                BulletinFamily.IVECO_LA_MET_ET_TN_440_24,
                BulletinFamily.IVECO_LA_CLC_ET_TN_440_24,
                BulletinFamily.IVECO_LA_EST42_ET_TN_440_24 -> "manufacturer_spn_fmi"
                BulletinFamily.MB_WIS_CLCS_BM963_964,
                BulletinFamily.MB_WIS_RCM_BM963_964,
                BulletinFamily.MB_WIS_TCC_BM963_964,
                BulletinFamily.MB_WIS_TCO_BM963_964,
                BulletinFamily.MB_WIS_TPM_BM963_964,
                BulletinFamily.MB_WIS_IAC_BM963_964,
                BulletinFamily.MB_WIS_ITH_BM963_964,
                BulletinFamily.MB_WIS_SAS_BM963_964,
                BulletinFamily.MB_WIS_ICUC_BM963_964,
                BulletinFamily.MB_WIS_MSF_BM963_964,
                BulletinFamily.MB_WIS_DCMD_BM963_964,
                BulletinFamily.MB_WIS_RDF_BM963_964,
                BulletinFamily.MB_WIS_HVAC_BM963_964,
                BulletinFamily.MB_WIS_SCA_BM963_964,
                BulletinFamily.MB_WIS_SRS_BM963_964,
                BulletinFamily.MB_WIS_MS_BM963_964,
                BulletinFamily.MB_WIS_PPC_BM963_964,
                BulletinFamily.MB_WIS_ASA_BM963_964,
                BulletinFamily.MB_WIS_SCH_BM963_964,
                BulletinFamily.MB_WIS_DCMP_BM963_964,
                BulletinFamily.MB_WIS_CGW_BM963_964,
                BulletinFamily.MB_WIS_VRDU_BM963_964,
                BulletinFamily.MB_WIS_EIS_BM963_964,
                BulletinFamily.MB_WIS_ATA_BM963_964,
                BulletinFamily.MB_WIS_TP_BM963_964,
                BulletinFamily.MB_WIS_COM_BM963_964,
                BulletinFamily.MB_WIS_PSM_BM963_964,
                BulletinFamily.MB_WIS_BESO_BM963_964,
                BulletinFamily.MB_WIS_ACM_BM963_964, BulletinFamily.MB_WIS_EBS_WABCO_BM963_964, BulletinFamily.MB_WIS_EBS_KNORR_BM963_964,
                BulletinFamily.MB_WIS_EAPU_HALDEX_2020, BulletinFamily.MB_WIS_EAPU_KNORR_2020,
                BulletinFamily.MB_WIS_TCM_2012, BulletinFamily.MB_WIS_CPC_2012,
                BulletinFamily.MB_MP4_MCM, BulletinFamily.MB_MP4_ACM, BulletinFamily.MB_MP4_EBS,
                BulletinFamily.MB_MP4_CGW, BulletinFamily.MB_MP4_CLCS -> "manufacturer_display_hex"
                BulletinFamily.MB_GSII_TEACH_930_934,
                BulletinFamily.MB_PLD_SKN_1996,
                BulletinFamily.MB_BS_ATEGO2_REFERENCE,
                BulletinFamily.MB_LEGACY_ABS,
                BulletinFamily.MB_LEGACY_INS,
                BulletinFamily.MB_LEGACY_HZR,
                BulletinFamily.MB_LEGACY_ZHE,
                BulletinFamily.MB_LEGACY_WS,
                BulletinFamily.MB_LEGACY_FLA,
                BulletinFamily.MB_LEGACY_FTCO,
                BulletinFamily.MB_LEGACY_NR,
                BulletinFamily.MB_LEGACY_MR, BulletinFamily.MB_LEGACY_FR,
                BulletinFamily.MB_LEGACY_PSM, BulletinFamily.MB_LEGACY_BS -> "manufacturer_display_code"
                BulletinFamily.IVECO_STRALIS_2008_MS62_P142V63,
                BulletinFamily.FUSO_4P10_2011_DISPLAY,
                BulletinFamily.MAN_FFR_DISPLAY_TYPE -> "manufacturer_display_code"
                BulletinFamily.WABCO_ABS_C_TP94157_NA,
                BulletinFamily.IVECO_EUROCARGO_TECTOR_EDC7_SW33_1,
                BulletinFamily.VOLVO_D16A_EDC_SAMPLE,
                BulletinFamily.VOLVO_D12A_BLINK_SECONDARY,
                BulletinFamily.VOLVO_TD_EDC_SECONDARY,
                BulletinFamily.VOLVO_TD122FS_EDC_SECONDARY,
                BulletinFamily.IVECO_EDC_BLINK_MS62_REFERENCE -> "blink"
                BulletinFamily.VOLVO_FH16_2010_OPUS_ENGINE,
                BulletinFamily.VOLVO_FH16_2010_OPUS_INSTRUMENT,
                BulletinFamily.VOLVO_FH16_2010_OPUS_TRANSMISSION,
                BulletinFamily.VOLVO_FH16_2010_OPUS_LIGHTING,
                BulletinFamily.VOLVO_FH16_2010_OPUS_VECU,
                BulletinFamily.RENAULT_PREMIUM_DXI11_2009_ENGINE_OBS,
                BulletinFamily.RENAULT_PREMIUM_2009_EBS_BASIC_OBS,
                BulletinFamily.RENAULT_PREMIUM_2009_AIR_DRYER_OBS -> "observed_report_mid_code"
                BulletinFamily.DONGFENG_D310_CUMMINS_CHINA_IV -> "manufacturer_fc_spn_fmi"
                BulletinFamily.WEICHAI_WISE10_EXTENDED,
                BulletinFamily.WEICHAI_WISE13A_EXTENDED,
                BulletinFamily.FAST_AMT_EXTENDED,
                BulletinFamily.SHACMAN_ECAS_NBR_REFERENCE,
                BulletinFamily.SHACMAN_ABS_NBR_REFERENCE,
                BulletinFamily.SHACMAN_EBS_NBR_REFERENCE,
                BulletinFamily.SHACMAN_GATEWAY_NBR_REFERENCE,
                BulletinFamily.SHACMAN_IC_NBR_REFERENCE,
                BulletinFamily.SHACMAN_VCU_NBR_REFERENCE,
                BulletinFamily.SHACMAN_BRAKE_BOOSTER_NBR_REFERENCE,
                BulletinFamily.SHACMAN_BCM_NBR_REFERENCE,
                BulletinFamily.SHACMAN_DCM_NBR_REFERENCE,
                BulletinFamily.SHACMAN_TPMS_NBR_REFERENCE,
                BulletinFamily.SHACMAN_ADAS_NBR_REFERENCE,
                BulletinFamily.WEICHAI_WISE11_NBR_REFERENCE,
                BulletinFamily.WEICHAI_WISE11_BOSCH_NBR_REFERENCE,
                BulletinFamily.WEICHAI_OH6_NBR_REFERENCE,
                BulletinFamily.SHACMAN_EVM_NBR_REFERENCE,
                BulletinFamily.SHACMAN_PEPS_NBR_REFERENCE,
                BulletinFamily.SHACMAN_CHASSIS_NBR_REFERENCE,
                BulletinFamily.SHACMAN_LKA_NBR_REFERENCE,
                BulletinFamily.SHACMAN_MMI_NBR_REFERENCE,
                BulletinFamily.SHACMAN_DCDC_NBR_REFERENCE,
                BulletinFamily.SHACMAN_EMBEDDED_NBR_REFERENCE,
                BulletinFamily.SHACMAN_BMS_NBR_REFERENCE,
                BulletinFamily.SHACMAN_BATTERY_COOLING_NBR_REFERENCE,
                BulletinFamily.SHACMAN_MOTOR_CONTROLLER_NBR_REFERENCE,
                BulletinFamily.SHACMAN_TEL_NBR_REFERENCE,
                BulletinFamily.SHACMAN_STEERING_NBR_REFERENCE,
                BulletinFamily.SHACMAN_MISC_NBR_REFERENCE,
                BulletinFamily.SHACMAN_DMS_NBR_REFERENCE -> "extended_dtc_spn_fmi"
                BulletinFamily.YUCHAI_CE108_REFERENCE,
                BulletinFamily.YUCHAI_DELPHI_REFERENCE,
                BulletinFamily.YUCHAI_ECI_REFERENCE -> "manufacturer_dtc_spn_fmi"
                BulletinFamily.DETROIT_DT12_DDC_SVC_0140_2017, BulletinFamily.HINO_L_2022_24_WABCO_807 -> "manufacturer_spn_fmi"
                BulletinFamily.FUSO_FE_FG_EEC_C1006210, BulletinFamily.FUSO_FE_FG_DUONIC_C1005630 -> "manufacturer_display_pair"
                BulletinFamily.DTNA_MERITOR_WABCO_ESC_FL809 -> "manufacturer_sid_fmi"
                BulletinFamily.COMMERCIAL_ISB67_B101_NA,
                BulletinFamily.COMMERCIAL_ISB_B67_MV_DURASTAR_NA,
                BulletinFamily.COMMERCIAL_X15_X114B_NA,
                BulletinFamily.COMMERCIAL_VOLVO_D11H_D16H_NA,
                BulletinFamily.COMMERCIAL_VOLVO_VN_US_2015,
                BulletinFamily.COMMERCIAL_VOLVO_US10_US20 -> "manufacturer_spn_fmi"
                BulletinFamily.COMMERCIAL_ISUZU_4HK1_MEX_2020 -> "literal"
                else -> "literal"
            }
    fun rows(): List<TruckReferenceExportRow> {
        val vendor = TruckVendorDtcCatalog.entries.map {
            val code = "SPN ${it.spn} FMI ${it.fmi}" + (it.sid?.let { sid -> " SID $sid" } ?: "")
            TruckReferenceExportRow("vendor:" + it.family.name, "spn_fmi", code,
                it.description, it.family.source, it.family.scope)
        }
        val bulletin = TruckBulletinCatalog.entries.map {
            TruckReferenceExportRow("bulletin:" + it.family.name, bulletinFormat(it.family), it.code,
                it.description, it.source, it.family.scope)
        }
        val all = vendor + bulletin
        require(all.distinctBy { Triple(it.family,it.format,it.code) }.size == all.size)
        return all.sortedWith(compareBy({ it.family }, { it.format }, { it.code }))
    }
}
