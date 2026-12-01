package ru.traksos.minidiagnostic

// Stable, reversible transport format for a future techbase import. No network or user data.
data class TruckReferenceExportRow(val family: String, val format: String, val code: String,
    val description: String, val source: String, val scope: String)

object TruckReferenceExport {
    fun rows(): List<TruckReferenceExportRow> {
        val vendor = TruckVendorDtcCatalog.entries.map {
            val code = "SPN ${it.spn} FMI ${it.fmi}" + (it.sid?.let { sid -> " SID $sid" } ?: "")
            TruckReferenceExportRow("vendor:" + it.family.name, "spn_fmi", code,
                it.description, it.family.source, it.family.scope)
        }
        val bulletin = TruckBulletinCatalog.entries.map {
            TruckReferenceExportRow("bulletin:" + it.family.name, when(it.family) {
                BulletinFamily.MAN_EDC7_SPN_PARTIAL -> "spn_component_only"
                BulletinFamily.MAN_EDC7_INJECTOR_PAIRS -> "manufacturer_spn_fmi"
                BulletinFamily.MAN_FFR_DISPLAY_TYPE -> "manufacturer_display_code"
                else -> "literal"
            }, it.code,
                it.description, it.source, it.family.scope)
        }
        val all = vendor + bulletin
        require(all.distinctBy { Triple(it.family,it.format,it.code) }.size == all.size)
        return all.sortedWith(compareBy({ it.family }, { it.format }, { it.code }))
    }
}
