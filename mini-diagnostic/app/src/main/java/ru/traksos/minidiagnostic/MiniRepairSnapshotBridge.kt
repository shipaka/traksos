package ru.traksos.minidiagnostic

import java.net.URI

// Export the same resolver used in the Android cards, never a parallel hand-written
// repair dictionary. Only exact, scoped reference keys; partial and observed
// codes stay in the base catalog without invented diagnoses.
internal object MiniRepairSnapshotBridge {
    private val vendorCode=Regex("SPN ([0-9]{1,6}) FMI ([0-9]{1,2})(?: SID ([0-9]{1,3}))?")
    private val noRepair=setOf("spn_component_only","display_component_only","display_fault_type_only",
        "display_reference_partial","observed_report_mid_code","observed_autocom_report_code")
    fun forRow(row:TruckReferenceExportRow):MiniRepairReference? {
        if(row.format in noRepair)return null
        val namespace=row.family.substringBefore(':')
        val family=row.family.substringAfter(':',"")
        return when(namespace){
            "vendor" -> {
                if(row.format!="spn_fmi")return null
                val e=TruckVendorFamily.entries.firstOrNull{it.name==family}?:return null
                val m=vendorCode.matchEntire(row.code)?:return null
                MiniFullRepairCatalog.truck(e,m.groupValues[1].toInt(),m.groupValues[2].toInt(),
                    m.groupValues[3].toIntOrNull())
            }
            "bulletin" -> {
                val e=BulletinFamily.entries.firstOrNull{it.name==family}?:return null
                if(e==BulletinFamily.MAN_FFR_DISPLAY_TYPE||row.format!=TruckReferenceExport.bulletinFormat(e))return null
                MiniFullRepairCatalog.bulletin(e,row.code)
            }
            "trailer","auxiliary" -> {
                val e=DisplayReferenceEdition.entries.firstOrNull{it.name==family}?:return null
                MiniFullRepairCatalog.display(e,row.code)
            }
            else -> null
        }?.let{help->
            // Keep source links as provenance, not fetch commands. Omit malformed
            // optional links; the original row.source remains independently validated.
            // Snapshot schema v2 accepts at most 16 material links per repair. Keep original
            // local repair detail and all source lists intact; only bound the export projection.
            help.copy(materials=help.materials.filter{validHttps(it.url)}.distinctBy{it.url}.take(16))
        }
    }
    private fun validHttps(s:String):Boolean=runCatching{
        val uri=URI(s)
        s.length<=2048 && uri.scheme=="https" && !uri.host.isNullOrBlank() && uri.userInfo==null
    }.getOrDefault(false)
}
