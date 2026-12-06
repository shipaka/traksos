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
                BulletinFamily.MAN_EDC7_SPN_PARTIAL -> "spn_component_only"
                BulletinFamily.MAN_EDC7_INJECTOR_PAIRS -> "manufacturer_spn_fmi"
                BulletinFamily.MAN_FFR_DISPLAY_TYPE -> "manufacturer_display_code"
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
