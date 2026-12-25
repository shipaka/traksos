package ru.traksos.minidiagnostic

/** Presentation only: a parsed manufacturer code is not a decoded fault.
 * Leave stored records, matching keys and existing descriptions untouched. */
internal fun miniOemCodeDisplay(raw:String):String=miniOemCodeDisplay(raw,null)

internal fun miniOemCodeDisplay(raw:String,reference:String?):String {
    val lines=raw.lines()
    if(!Regex("Код [0-9A-Fa-f]+(?:[-/][0-9A-Fa-f]+)*").matches(lines.first()))return raw
    val metadata=lines.drop(1)
    if(metadata.any{line->line.isNotBlank() &&
        !line.startsWith("Запись HEX ") && !line.startsWith("GM · запись HEX ")})return raw
    return MiniScaniaFaultReference.display(reference,raw) ?: (listOf(lines.first(),"Расшифровка отсутствует")+metadata).joinToString("\n")
}
