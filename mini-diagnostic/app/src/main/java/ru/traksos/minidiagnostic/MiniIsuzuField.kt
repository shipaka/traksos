package ru.traksos.minidiagnostic

/** A field attempt without a made-up model or a year. No guessed OEM address,
 * speed, pin switch, proprietary request or network fallback. */
internal object MiniIsuzuField {
    const val title="Isuzu · Без модели и года"
    const val check="Для прямого 16-контактного кабеля. По схеме машины проверьте питание и поддержку OBD по CAN на 6/14. Mini проверит протокол и прочитает общие ошибки двигателя и выбросов."
    const val warning="У NQR75 с колодкой B-79 контакты 6, 14 и 16 не задействованы. Этот режим для неё не подходит. Если назначение разъёма неизвестно, не подключайте адаптер."
    const val reportHelp="Сохраните результат даже при отказе. Настройки → Скачать журнал. В ZIP войдут команды и ответы адаптера."

    fun fieldProfile(v:MiniSelectedRead):CdpBtBenchProfile? {
        if(v.system!=null || v.make!="Isuzu")return null
        return when {
            v.model=="F series" && v.year==2016 -> CdpBtBenchProfile.ISUZU_F_ENGINE
            v.model=="N series" && v.year==2011 -> CdpBtBenchProfile.ISUZU_N_ENGINE
            else -> null
        }?.takeIf{MiniConnectionCatalog.choices(v).singleOrNull()==it}
    }

    /** Service 01 PID 00, bit 31 is PID 01, bit 20 is PID 0C.
     * The leading 01 marker is the CDP reply slot, not the service. */
    fun supports(mask:List<Int>,pid:Int):Boolean {
        if(mask.size!=7 || mask.take(3)!=listOf(1,0x41,0) || pid !in 1..32 ||
            mask.any{it !in 0..255})return false
        return (mask[3+(pid-1)/8] and (0x80 shr ((pid-1)%8)))!=0
    }

    fun monitor(bytes:List<Int>?):Pair<Boolean,Int>? {
        if(bytes==null || bytes.size!=7 || bytes.take(3)!=listOf(1,0x41,1))return null
        val status=bytes[3]
        return ((status and 0x80)!=0) to (status and 0x7f)
    }
    fun rpm(bytes:List<Int>?):String? {
        if(bytes==null || bytes.size!=5 || bytes.take(3)!=listOf(1,0x41,0x0c))return null
        val quarters=bytes[3]*256+bytes[4]
        return (quarters/4).toString()+listOf("",",25",",5",",75")[quarters%4]
    }

    // Only after both DTC replies, using the same single-ECU grammar. No VIN.
    // The requests themselves were observed in the Actros recording.
    fun snapshot(mask:List<Int>,storedCount:Int,query:(String)->List<Int>?,
                 event:(String)->Unit,line:(String)->Unit) {
        if(supports(mask,1)){
            event("ISUZU_OBD_CHECK_REQUEST")
            val state=monitor(query("*608 02 01 01"))
            if(state==null){
                event("ISUZU_OBD_CHECK_INVALID")
                line("Статус CHECK не получен. Дополнительный опрос остановлен.")
                return
            }
            val (on,count)=state
            event("ISUZU_OBD_CHECK_"+(if(on)"ON_" else "OFF_")+count)
            line("CHECK по данным ЭБУ · "+(if(on)"включён" else "выключен")+
                "\nСчётчик ошибок ЭБУ · "+count)
            if(storedCount!=count){
                event("ISUZU_OBD_COUNT_MISMATCH")
                line("Счётчик и список расходятся. Сохраните журнал для сверки.")
            }
        }
        if(supports(mask,0x0c)){
            event("ISUZU_OBD_RPM_REQUEST")
            val speed=rpm(query("*608 02 01 0C"))
            event(if(speed==null)"ISUZU_OBD_RPM_INVALID" else "ISUZU_OBD_RPM_OK")
            line(if(speed==null)"Обороты не получены." else "Обороты двигателя · "+speed+" об/мин")
        }
    }
}
