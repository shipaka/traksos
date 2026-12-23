package ru.traksos.minidiagnostic

/** One observer per attempt, shared between RFCOMM and strict local replay.
 * No command generation, retry or raw identifiers in the progress report. */
internal class TrailerLinkReview {
    private enum class Phase { PREP, OPEN, WAIT, CLOSE, IDLE, DONE }
    private var phase=Phase.PREP
    private var transport:String?=null
    private var started=false

    fun run(link:KnorrRead.Link):String {
        check(!started)
        started=true
        return TrailerIso7638.wabco { cmd ->
            phase=when(cmd){
                TrailerIso7638.F1 -> Phase.OPEN
                "*606T" -> Phase.WAIT
                "*607" -> Phase.CLOSE
                "*203" -> if(transport!=null)Phase.IDLE else Phase.PREP
                else -> Phase.PREP
            }
            val rx=link.ask(cmd)
            if(cmd=="*606T")transport=TrailerIso7638.transport(rx)
            rx
        }.also { if(it==transport)phase=Phase.DONE }
    }

    // Only the result of a complete, correlated 606T exchange can survive
    // a later failure. Never infer it from EVENT text or the END reason.
    fun interrupted():String {
        val prior=when(transport){
            "TRANSPORT_ACK" -> "Получен ответ адаптера *2. Марка блока не установлена. "
            "REFUSED" -> "Получен отказ. "
            "NO_FRAME" -> "За 35 секунд ответ не записан. "
            "UNCLASSIFIED" -> "Получены данные без подтверждения блока. "
            else -> ""
        }
        val tail=when(phase){
            Phase.PREP -> "Прервана проверка адаптера."
            Phase.OPEN -> "Нет подтверждения настройки канала."
            Phase.WAIT -> "Канал настроен. Ожидание ответа прервано."
            Phase.CLOSE -> "Закрытие канала не подтверждено."
            Phase.IDLE -> "Канал закрыт. Готовность адаптера не подтверждена."
            Phase.DONE -> "Обмен не подтверждён полностью."
        }
        return prior+tail
    }
}
