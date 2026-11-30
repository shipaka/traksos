package ru.traksos.minidiagnostic

// Manual import of a finite capture with declared loss counters, not a native Autocom log.
// Header counters are user-reported, not authenticated hardware evidence.
object MiniCaptureWindow {
    fun review(input:String,source:String,j1939:Boolean):AutocomRecordedResult {
        fun rejected(s:String)=AutocomRecordedResult(AutocomRecordedOutcome.REJECTED,listOf(s))
        if(input.length>TruckOfflineReview.MAX_INPUT)return rejected("Слишком длинная запись")
        val lines=input.lineSequence().map{it.trim()}.filter{it.isNotEmpty()}.toList()
        val h=lines.firstOrNull()?.split(Regex("\\s+"))?:return rejected("Нет заголовка")
        if(h.size!=5||h[0]!="TCWINDOW1")return rejected("Неверный заголовок")
        val counters=h.drop(1).map{it.takeIf{s->s.matches(Regex("[0-9]{1,10}"))}?.toLongOrNull()?:return rejected("Неверный счётчик")}
        val count=counters[0]
        if(count !in 0L..128L||lines.size.toLong()!=count+1L)return rejected("Количество кадров не совпадает")
        if(counters.drop(1).any{it!=0L})return rejected("Заявлены пропуски, ошибки или незавершённое окно; диагноз не сформирован")
        if(count==0L)return AutocomRecordedResult(AutocomRecordedOutcome.UNRECOGNIZED,listOf("Нет наблюдаемых кадров; это не отсутствие ошибок"))
        val raw=lines.drop(1).joinToString("\n")
        val first=lines[1].takeIf{it.length==56&&it.matches(Regex("[0-9A-Fa-f]+"))}
            ?.chunked(2)?.map{it.toInt(16).toByte()}?.toByteArray()?.let(MiniCanEnvelope::decode)
        if(first?.sequence!=1L)return rejected("Первый номер записи должен быть 1")
        val result=MiniCanEnvelope.review(raw,source,j1939)
        return result.copy(details=listOf("Импорт окна: "+count+" кадров; счётчики потерь заявлены вручную.")+result.details)
    }
}
