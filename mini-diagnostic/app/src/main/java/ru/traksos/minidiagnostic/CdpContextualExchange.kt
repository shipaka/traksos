package ru.traksos.minidiagnostic

// Offline adjacent-frame interpretation. A match is a hypothesis, not a
// verified ECU route, fresh sensor sample, or authorization to transmit.
internal enum class CdpExchangeMeaning(val label:String) {
    ADAPTER_ID("Метаданные адаптера, не ЭБУ"),
    SESSION_REPLY("Ответ на управление сеансом; состояние шины не подтверждено"),
    PARAMETER_DECIMAL("Индекс параметра совпадает в десятичной записи"),
    PARAMETER_HEX("Индекс параметра совпадает в шестнадцатеричной записи"),
    PARAMETER_BOTH("Индекс совпадает в обеих системах счисления"),
    PARAMETER_MISMATCH("Индекс параметра не совпадает с запросом"),
    PARAMETER_INVALID("Неизвестный или неполный формат параметра"),
    DTC_ZERO("Кандидат нулевого числа ошибок; отсутствие ошибок не подтверждено"),
    DTC_NONZERO("Кандидат ненулевого числа ошибок; формат записей требует проверки"),
    DTC_INCOMPLETE("Ответ об ошибках неполный или противоречивый"),
    SERVICE_MATCH("Кандидат ответа диагностического сервиса; требуется сверка с шиной"),
    IDENTIFIER_MATCH("Идентификатор записи UDS совпадает; содержимое требует проверки"),
    IDENTIFIER_MISMATCH("Идентификатор записи UDS не совпадает с запросом"),
    NO_REPLY_CANDIDATE("Кандидат отсутствия ответа ЭБУ по опубликованному PSA-профилю"),
    NEGATIVE("Кандидат отрицательного ответа на запрошенный сервис"),
    PENDING("Кандидат ответа «ожидание»; операция не завершена"),
    NEGATIVE_MISMATCH("Отрицательный ответ относится к другому сервису"),
    ADAPTER_ERROR("Текстовое сообщение адаптера; причина ЭБУ не доказана"),
    UNASSOCIATED("Ответ без однозначного соседнего запроса"),
    MISSING_REPLY("Нет наблюдаемого ответа на запрос"),
    AMBIGUOUS("Несколько запросов до ответа; соответствие не установлено"),
    UNKNOWN("Назначение ответа не установлено")
}
internal data class CdpExchangeFinding(val meaning:CdpExchangeMeaning,val detail:String="")
internal object CdpContextualExchange {
    private val request=Regex("\\*608_([0-9A-Fa-f]{2})(?:_([0-9A-Fa-f]{2}))*")
    private val parameter=Regex("\\*608_21_([0-9A-Fa-f]{2})")
    private val decimal=Regex("[0-9]{1,3}")
    private val hex=Regex("[0-9A-Fa-f]{2}")
    private fun byte(s:String)=if(decimal.matches(s))s.toIntOrNull()?.takeIf{it in 0..255} else null
    fun interpret(tx:String,rx:String):CdpExchangeFinding {
        fun result(m:CdpExchangeMeaning,d:String="")=CdpExchangeFinding(m,d)
        if(tx.length !in 2..1024||rx.length !in 2..1024||
            !tx.startsWith('*')||!rx.startsWith('*')||
            (tx+rx).any{it.code !in 32..126})return result(CdpExchangeMeaning.UNKNOWN)
        val parsed=CdpReplyParser.parse(rx+"\r")
        if(parsed is CdpReply.AdapterError)return result(CdpExchangeMeaning.ADAPTER_ERROR,parsed.reason)
        val meta=BenchMetaKey.entries.firstOrNull{it.command==tx}
        if(meta!=null && AutocomBenchCapture.parseObservation(meta,rx)!=null)
            return result(CdpExchangeMeaning.ADAPTER_ID,if(meta==BenchMetaKey.VOLTAGE)"Назначение *203 зависит от прошивки" else meta.name)
        val fields=rx.drop(1).split(' ')
        val sid=request.matchEntire(tx)?.groupValues?.get(1)?.toInt(16)
        if(fields.firstOrNull()=="127" && sid!=null){
            val values=fields.map{byte(it)?:return result(CdpExchangeMeaning.UNKNOWN)}
            if(values.size!=3)return result(CdpExchangeMeaning.UNKNOWN)
            if(values[1]!=sid)return result(CdpExchangeMeaning.NEGATIVE_MISMATCH)
            return result(if(values[2]==120)CdpExchangeMeaning.PENDING else CdpExchangeMeaning.NEGATIVE,
                "NRC 0x"+values[2].toString(16).uppercase(java.util.Locale.ROOT).padStart(2,'0'))
        }
        val index=parameter.matchEntire(tx)?.groupValues?.get(1)?.toInt(16)
        if(index!=null && fields.firstOrNull()=="97"){
            if(fields.size !in 3..258 || fields.drop(2).any{byte(it)==null})
                return result(CdpExchangeMeaning.PARAMETER_INVALID)
            val token=fields[1]
            val dec=byte(token)
            val hx=if(hex.matches(token))token.toInt(16) else null
            val meaning=when{
                dec==null&&hx==null->CdpExchangeMeaning.PARAMETER_INVALID
                dec==index&&hx==index->CdpExchangeMeaning.PARAMETER_BOTH
                dec==index->CdpExchangeMeaning.PARAMETER_DECIMAL
                hx==index->CdpExchangeMeaning.PARAMETER_HEX
                else->CdpExchangeMeaning.PARAMETER_MISMATCH
            }
            return result(meaning,"Свежесть, масштаб и единицы измерения не подтверждены")
        }
        if(sid in listOf(0x21,0x22,0x17,0x18,0x19) && rx=="*255")
            return result(CdpExchangeMeaning.NO_REPLY_CANDIDATE,"Смысл зависит от прошивки и маршрута; блок не объявляется отсутствующим")
        if(sid==0x22 && fields.firstOrNull()=="98"){
            val req=tx.split('_')
            if(req.size!=4 || fields.size<4)return result(CdpExchangeMeaning.UNKNOWN)
            val hi=byte(fields[1])?:return result(CdpExchangeMeaning.UNKNOWN)
            val lo=byte(fields[2])?:return result(CdpExchangeMeaning.UNKNOWN)
            if(fields.drop(3).any{byte(it)==null})return result(CdpExchangeMeaning.UNKNOWN)
            val wanted=(req[2].toInt(16) shl 8) or req[3].toInt(16)
            return result(if(((hi shl 8) or lo)==wanted)CdpExchangeMeaning.IDENTIFIER_MATCH else CdpExchangeMeaning.IDENTIFIER_MISMATCH,
                "Совпадение DID не подтверждает VIN, номер блока или масштаб показаний")
        }
        if(sid==0x18){
            val evidence=CdpDtcResponseEvidence.observe(tx+"\r",rx+"\r")
            return result(when(evidence.state){
                CdpDtcEvidenceState.ZERO_COUNT_CANDIDATE->CdpExchangeMeaning.DTC_ZERO
                CdpDtcEvidenceState.NONZERO_UNDECODED_CANDIDATE->CdpExchangeMeaning.DTC_NONZERO
                CdpDtcEvidenceState.NONZERO_WITHOUT_RECORDS,CdpDtcEvidenceState.ZERO_WITH_TRAILING_DATA,
                CdpDtcEvidenceState.MISSING_COUNT_CANDIDATE->CdpExchangeMeaning.DTC_INCOMPLETE
                CdpDtcEvidenceState.PARAMETER_SID_CONFLICT->CdpExchangeMeaning.PARAMETER_MISMATCH
                else->CdpExchangeMeaning.UNKNOWN
            },evidence.candidateCount?.let{"Число-кандидат: "+it}.orEmpty())
        }
        if(sid in listOf(0x10,0x17,0x19) && sid!=null &&
            fields.size>=2 && fields.all{byte(it)!=null} && byte(fields[0])==sid+0x40)
            return result(CdpExchangeMeaning.SERVICE_MATCH,"Сервис 0x"+sid.toString(16).uppercase(java.util.Locale.ROOT))
        if(CdpCommandVocabulary.role(tx) in listOf(CdpCommandRole.INITIALIZATION,CdpCommandRole.SESSION,CdpCommandRole.CAN_CONFIGURATION,CdpCommandRole.TIMING,CdpCommandRole.RECEIVE_MODE))
            return result(CdpExchangeMeaning.SESSION_REPLY)
        return result(CdpExchangeMeaning.UNKNOWN)
    }
    // A second TX before RX invalidates the association. Do not silently
    // attach a reply to the newest request when the old request may be pending.
    fun review(lines:List<Pair<Boolean,String>>):List<CdpExchangeFinding>{
        if(lines.size>128)return emptyList()
        val out=mutableListOf<CdpExchangeFinding>()
        var pending:String?=null
        var overlap=false
        for((tx,frame) in lines){
            if(tx){
                if(pending!=null)overlap=true
                pending=frame
            }else{
                out.add(when{
                    overlap->CdpExchangeFinding(CdpExchangeMeaning.AMBIGUOUS)
                    pending==null->CdpExchangeFinding(CdpExchangeMeaning.UNASSOCIATED)
                    else->interpret(pending,frame)
                })
                pending=null;overlap=false
            }
        }
        if(pending!=null)out.add(CdpExchangeFinding(if(overlap)CdpExchangeMeaning.AMBIGUOUS else CdpExchangeMeaning.MISSING_REPLY))
        return out
    }
}
