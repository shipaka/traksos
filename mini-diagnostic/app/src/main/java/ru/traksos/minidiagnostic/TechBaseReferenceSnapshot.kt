package ru.traksos.minidiagnostic

// Single in-process inventory for the currently exportable reference groups.
// Not a network sync, publication approval, or inventory of every legacy trailer table.
object TechBaseReferenceSnapshot {
    private val bundled:List<TruckReferenceExportRow> by lazy {
        val all=TruckReferenceExport.rows()+BendixAdvancedTrailerReference.exportRows()+ReeferAlarmReference.exportRows()+HeaterReference.exportRows()+LegacyTrailerReferenceExport.rows()
        require(all.distinctBy { Triple(it.family,it.format,it.code) }.size==all.size)
        java.util.Collections.unmodifiableList(all.sortedWith(compareBy({ it.family },{ it.format },{ it.code })))
    }
    fun rows():List<TruckReferenceExportRow> = bundled
}
