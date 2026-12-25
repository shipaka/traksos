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
    ADDRESSED_ADAPTER_MARKER("Маркер адаптера в адресном обмене; результат ЭБУ не доказан"),
    CLEAR_ACK_CANDIDATE("Кандидат положительного ответа на очистку; результат не подтверждён"),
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
        // Decode the transport header independently from the diagnostic service.
        // Never reconstruct a live command or infer the reply's source.
        val addressed=CdpAddressedKwpRequest.parse(tx)
        val addressDetail=addressed?.let {
            "Цель запроса 0x"+it.target.toString(16).uppercase(java.util.Locale.ROOT).padStart(2,'0')+
                "; источник ответа не подтверждён"
        }.orEmpty()
        fun result(m:CdpExchangeMeaning,d:String="")=CdpExchangeFinding(m,
            listOf(addressDetail,d).filter{it.isNotEmpty()}.joinToString(". "))
        if(tx.length !in 2..1024||rx.length !in 2..1024||
            !tx.startsWith('*')||!rx.startsWith('*')||
            (tx+rx).any{it.code !in 32..126})return result(CdpExchangeMeaning.UNKNOWN)
        val parsed=CdpReplyParser.parse(rx+"\r")
        if(parsed is CdpReply.AdapterError)return result(CdpExchangeMeaning.ADAPTER_ERROR,parsed.reason)
        val meta=BenchMetaKey.entries.firstOrNull{it.command==tx}
        if(meta!=null) {
            val value=AutocomBenchCapture.parseObservation(meta,rx)
                ?: return result(CdpExchangeMeaning.UNKNOWN)
            val detail=if(meta==BenchMetaKey.VOLTAGE) {
                val cv=value.value.toInt()
                val status=if(value.prefix==0) "свободен" else "занят"
                "Статус Autocom · $status · ${cv/100},${(cv%100).toString().padStart(2,'0')} В по данным адаптера"
            } else meta.name
            return result(CdpExchangeMeaning.ADAPTER_ID,detail)
        }
        if(addressed==null && CdpAddressedKwpRequest.hasAddressed608Prefix(tx))
            return result(CdpExchangeMeaning.UNKNOWN,"Неверная длина или заголовок адресного запроса")
        // The observed Actros profile uses tester F2; no cross-brand inference.
        if(addressed!=null && addressed.tester!=0xF2)
            return result(CdpExchangeMeaning.UNKNOWN,"Неизвестный адрес тестера")
        if(addressed!=null && rx=="*!")
            return result(CdpExchangeMeaning.ADDRESSED_ADAPTER_MARKER,"Маркер *!, не пустая память ошибок")
        if(addressed!=null && addressed.family!="*608") {
            val opening=addressed.family in listOf("*644_07","*64B_07") && addressed.service()==0x3E && rx=="*2"
            val closing=addressed.family=="*607" && addressed.service()==0x82 && rx=="*1"
            // The 609/A1 profile remains with its dedicated recorded-reply decoder.
            return result(if(opening||closing)CdpExchangeMeaning.SESSION_REPLY else CdpExchangeMeaning.UNKNOWN)
        }
        val fields=rx.drop(1).split(' ')
        // Exact preparation/selection ACKs from the isolated bench: no protocol name.
        if(tx in setOf("*650","*652","*652_9_8") && rx=="*1")return result(CdpExchangeMeaning.SESSION_REPLY,
            "Подготовка/выбор приняты адаптером; протокол и DTC не определены")
        if(tx=="*607_01_20" && rx=="*1")return result(CdpExchangeMeaning.SESSION_REPLY,
            "Ответ на отдельный вариант завершения; не равнозначен 607 вне этого контекста")
        val sid=addressed?.service() ?: request.matchEntire(tx)?.groupValues?.get(1)?.toInt(16)
        if(fields.firstOrNull()=="127" && sid!=null){
            val values=fields.map{byte(it)?:return result(CdpExchangeMeaning.UNKNOWN)}
            if(values.size!=3)return result(CdpExchangeMeaning.UNKNOWN)
            if(values[1]!=sid)return result(CdpExchangeMeaning.NEGATIVE_MISMATCH)
            return result(if(values[2]==120)CdpExchangeMeaning.PENDING else CdpExchangeMeaning.NEGATIVE,
                "NRC 0x"+values[2].toString(16).uppercase(java.util.Locale.ROOT).padStart(2,'0'))
        }
        val index=if(addressed!=null) {
            if(sid==0x21 && addressed.hasSingleIdentifier(2))addressed.payload[1] else null
        } else parameter.matchEntire(tx)?.groupValues?.get(1)?.toInt(16)
        if(index!=null && fields.firstOrNull()=="97"){
            if(fields.size !in 3..258 || fields.drop(2).any{byte(it)==null})
                return result(CdpExchangeMeaning.PARAMETER_INVALID)
            val token=fields[1]
            val dec=byte(token)
            val hx=if(addressed==null && hex.matches(token))token.toInt(16) else null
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
            return result(if(addressed!=null)CdpExchangeMeaning.ADDRESSED_ADAPTER_MARKER else CdpExchangeMeaning.NO_REPLY_CANDIDATE,
                "Смысл зависит от прошивки и маршрута; блок не объявляется отсутствующим")
        if(sid==0x22 && fields.firstOrNull()=="98"){
            val req=tx.split('_')
            if(fields.size<4 || (addressed==null && req.size!=4) ||
                (addressed!=null && !addressed.hasSingleIdentifier(3)))return result(CdpExchangeMeaning.UNKNOWN)
            val hi=byte(fields[1])?:return result(CdpExchangeMeaning.UNKNOWN)
            val lo=byte(fields[2])?:return result(CdpExchangeMeaning.UNKNOWN)
            if(fields.drop(3).any{byte(it)==null})return result(CdpExchangeMeaning.UNKNOWN)
            val wanted=if(addressed!=null)(addressed.payload[1] shl 8) or addressed.payload[2]
                else (req[2].toInt(16) shl 8) or req[3].toInt(16)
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
        if(addressed!=null && sid==0x14 && fields.firstOrNull()=="84" && fields.all{byte(it)!=null})
            return result(CdpExchangeMeaning.CLEAR_ACK_CANDIDATE,"Требуется независимое повторное чтение")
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
        // Interpret ambiguous 60b/60bc only inside the exact contiguous
        // version sequence seen on both Actros captures. No loose matching.
        var versionStep=0
        for((tx,frame) in lines){
            if(tx){
                if(pending!=null){overlap=true;versionStep=0}
                pending=frame
            }else{
                val previous=versionStep
                versionStep=when {
                    overlap -> 0
                    pending=="*201" && frame=="*3201" -> 1
                    previous==1 && pending=="*60b" && frame=="*128" -> 2
                    else -> 0
                }
                out.add(when{
                    overlap->CdpExchangeFinding(CdpExchangeMeaning.AMBIGUOUS)
                    pending==null->CdpExchangeFinding(CdpExchangeMeaning.UNASSOCIATED)
                    previous==2 && pending=="*60bc" && frame=="*121" -> {
                        out[out.lastIndex]=CdpExchangeFinding(CdpExchangeMeaning.ADAPTER_ID,"eOBD · 128")
                        CdpExchangeFinding(CdpExchangeMeaning.ADAPTER_ID,"Версии Autocom · OBD 3201 · eOBD 128 · eOBD WoW 121")
                    }
                    else->interpret(pending,frame)
                })
                pending=null;overlap=false
            }
        }
        if(pending!=null)out.add(CdpExchangeFinding(if(overlap)CdpExchangeMeaning.AMBIGUOUS else CdpExchangeMeaning.MISSING_REPLY))
        return out
    }
}

