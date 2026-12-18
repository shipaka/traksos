package ru.traksos.minidiagnostic

// Shared index over the actual TechBase export, not another DTC dictionary.
// An exact text match is only a candidate, never ECU identification.
internal class MiniLinkedReferenceIndex(rows: List<TruckReferenceExportRow>) {
    private val searchable = rows.toList()
    private val byCode = rows.groupBy { it.code }
    val count = rows.size
    fun candidates(input: String): List<TruckReferenceExportRow> {
        val code = input.trim()
        if (code.isEmpty() || code.length > 64 || code.any { it.isISOControl() }) return emptyList()
        return byCode[code].orEmpty()
    }
    // Text results are reference candidates, not an automatic diagnosis.
    fun textCandidates(input: String): List<TruckReferenceExportRow> {
        val query = input.trim()
        if (query.length !in 2..64 || query.any { it.isISOControl() }) return emptyList()
        val words = query.split(Regex("\\s+"))
        return searchable.filter { row ->
            val text = listOf(row.family, row.format, row.code, row.description, row.scope).joinToString(" ")
            words.all { text.contains(it, ignoreCase = true) }
        }.sortedWith(compareByDescending<TruckReferenceExportRow> { it.code == query }
            .thenBy { it.family }.thenBy { it.format }.thenBy { it.code })
    }
    companion object {
        val bundled by lazy { MiniLinkedReferenceIndex(TechBaseReferenceSnapshot.rows()) }
        private val displayedSpn = Regex("SPN ([0-9]{1,6}) / FMI ([0-9]{1,2})")
        fun initialCode(code: String): String {
            val m = displayedSpn.matchEntire(code) ?: return code
            val spn = m.groupValues[1].toInt()
            val fmi = m.groupValues[2].toInt()
            return if (spn in 0..524287 && fmi in 0..31) "SPN $spn FMI $fmi" else code
        }
        fun repairKey(row: TruckReferenceExportRow): MiniRepairKey? {
            if (row.format in MiniRepairKey.partial ||
                row.family == "bulletin:MAN_FFR_DISPLAY_TYPE") return null
            return MiniRepairKey(row.family, row.format, row.code)
        }
    }
}
