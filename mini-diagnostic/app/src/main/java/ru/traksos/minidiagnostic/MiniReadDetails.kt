package ru.traksos.minidiagnostic

/** Preview only. Uses the same command builder as the fenced reader. */
internal fun miniReadDetails(step:MiniDriverStep):String {
    if(step !is MiniDriverStep.Network)return step.title
    val line=step.route
    fun command(read:CdpEmissionRead)=read.name+" · PGN "+read.pgn+" · "+CdpJ1939Envelope.request(read)
    return listOfNotNull(step.title,
        MiniSocketPairs.pair(step)?.let{"Колодка машины · "+it},
        "CDP+ · "+line.pins+" · "+line.kbps+" кбит/с · "+line.initCommand,
        "Активные · "+command(CdpEmissionRead.DM1),
        "После данных DM1 — сохранённые · "+command(CdpEmissionRead.DM2),
        "Возможные источники SA (десятичные) · 0 двигатель, 3 КПП, 11 тормоза, 23 приборы, 61 очистка выхлопа. Состав блоков определяется по ответам."
    ).joinToString("\n")
}
