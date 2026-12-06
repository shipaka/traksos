package ru.traksos.minidiagnostic

// Stable, reversible transport format for a future techbase import. No network or user data.
data class TruckReferenceExportRow(val family: String, val format: String, val code: String,
    val description: String, val source: String, val scope: String)

object TruckReferenceExport {
    fun bulletinFormat(family:BulletinFamily):String = when(family) {
                BulletinFamily.DAF_XF105_AUTOCOM_ENGINE,
                BulletinFamily.DAF_XF105_AUTOCOM_EBS,
                BulletinFamily.DAF_XF105_AUTOCOM_CDS3,
                BulletinFamily.DAF_XF105_AUTOCOM_VDO,
                BulletinFamily.DAF_XF105_AUTOCOM_STONERIDGE,
                BulletinFamily.DAF_XF105_AUTOCOM_VIC3 -> "observed_autocom_report_code"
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
                BulletinFamily.MAN_FFR_DISPLAY_TYPE -> "manufacturer_display_code"
                BulletinFamily.IVECO_STRALIS_2008_MS62_P142V63 -> "manufacturer_display_code"
                BulletinFamily.IVECO_EUROCARGO_TECTOR_EDC7_SW33_1,
                BulletinFamily.IVECO_EDC_BLINK_MS62_REFERENCE -> "blink"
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
                BulletinFamily.SHACMAN_DMS_NBR_REFERENCE -> "extended_dtc_spn_fmi"
                BulletinFamily.YUCHAI_CE108_REFERENCE,
                BulletinFamily.YUCHAI_DELPHI_REFERENCE,
                BulletinFamily.YUCHAI_ECI_REFERENCE -> "manufacturer_dtc_spn_fmi"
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
