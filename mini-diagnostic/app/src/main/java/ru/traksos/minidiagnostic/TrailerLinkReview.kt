package ru.traksos.minidiagnostic

/** One observer per attempt, shared between RFCOMM and strict local replay.
 * No command generation, retry or raw identifiers in the progress report. */
internal class TrailerLinkReview {
    private enum class Phase { PREP, OPEN, WAIT, CLOSE, IDLE, DONE }
    private var phase=Phase.PREP
    private var transport:String?=null
    private var started=false
    private var before:String?=null
    private var after:String?=null
    private var configured=false

    private fun voltage(rx:String):String? {
        if(!rx.matches(Regex("""\*0 [0-9]{4}""")))return null
        val v=AutocomBenchCapture.parseObservation(BenchMetaKey.VOLTAGE,rx)?.value?.toInt() ?: return null
        return (v/100).toString()+","+(v%100).toString().padStart(2,'0')+" В"
    }

    /** Only measurements paired with the recorded *203 on this run. */
    fun measurements():String? {
        val v=before ?: return null
        val tail=after?.let{" · после закрытия "+it}.orEmpty()
        return "Питание по данным Autocom до проверки "+v+tail+"."
    }
    fun channel():String?=if(!configured)null else
        if(phase==Phase.DONE)"Канал настроен, закрытие и готовность подтверждены."
        else "Настройка канала подтверждена."

    /** Sample the existing wait loop without polling the adapter. */
    class Countdown {
        private var previous=36
        fun next(remainingMs:Long):String? {
            if(remainingMs !in 1L..35000L)return null
            val current=((remainingMs+999L)/1000L).toInt()
            if(current>=previous)return null
            previous=current
            return "WABCO TEBS E · Ожидание ответа · осталось до "+current+" с"
        }
    }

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
            when(phase){
                Phase.PREP -> if(cmd=="*203")before=voltage(rx)
                Phase.OPEN -> configured=rx=="*256"
                Phase.WAIT -> transport=TrailerIso7638.transport(rx)
                Phase.IDLE -> after=voltage(rx)
                else -> Unit
            }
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
