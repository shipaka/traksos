package ru.traksos.minidiagnostic

/**
 * Shared display for read-only CDP observations, independent of the adapter,
 * online services and vehicle identity. This does not change stored evidence.
 */
internal object J1939DtcText {
    fun candidate(spn: Int, fmi: Int, occurrences: Int?): String {
        val help = MiniFaultPresentation.j1939(spn, fmi)
        val scope = TruckSpnExtension.find(spn)?.scope
        return buildString {
            append("SPN $spn · FMI $fmi · OC ${occurrences ?: "?"} (кандидат)")
            append(" — ${help.title}; ${help.meaning}. Справочно, не диагноз конкретного ЭБУ.")
            if (scope != null) append(" ").append(scope)
        }
    }
}
