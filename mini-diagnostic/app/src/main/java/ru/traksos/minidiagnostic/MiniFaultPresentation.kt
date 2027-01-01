package ru.traksos.minidiagnostic

// Standard field meanings are not an OEM diagnosis. This model never authorizes
// a vehicle operation, guesses a component or requires a commercial entitlement.
internal data class MiniFaultHelp(
    val code:String,val title:String,val meaning:String,val plain:String,
    val next:String,val source:String?=null,val status:String="Статус не установлен",val legacyMid:Int?=null
){
    // Decoding provenance says nothing about a separate repair card or diagram.
    val decodingSourceLabel:String get()=source?.takeIf{it.isNotBlank()}?:"Источник расшифровки не указан."
}
internal object MiniFaultPresentation {
    private const val UNKNOWN="Точная причина и деталь не установлены."
    private const val SAFE="Сохраните код и обстоятельства появления. Сверьте предупреждения панели и руководство автомобиля; обратитесь к специалисту. Не заменяйте детали по одному коду."
    private fun next(system:TruckSystem?)=when(system){
        TruckSystem.BRAKES,TruckSystem.SUSPENSION,TruckSystem.RETARDER ->
            "Если есть предупреждение тормозной системы или нарушение её работы, остановитесь безопасно и следуйте руководству автомобиля. Не отключайте датчики и не выполняйте калибровку самостоятельно. Передайте отчёт специалисту."
        else -> SAFE
    }
    fun j1939(spn:Int?,fmi:Int,system:TruckSystem?=null,status:String="Статус не установлен"):MiniFaultHelp{
        // J1939-73 Sep 2006 Appendix F: 520192..524287 proprietary.
        // Jul 2013 §5.7.1.9 expands it to 516096..524287; without
        // an ECU revision, do not claim a standard interpretation in that band.
        // 0 is not a named standard parameter here; all-ones is unavailable
        // per the existing conservative J1939DtcRecordBits decoder.
        val label=spn?.takeIf{it in 1..516095}?.let(TruckStandardReference::spn)
        val title=label?.let{ if(TruckOemSpnReference.has(spn)) "$it (название из OEM-источника)" else it } ?: when(spn){
            null -> "Параметр не расшифрован (номер SPN не определён)"
            0 -> "Параметр не расшифрован (SPN 0; назначение не подтверждено)"
            524287 -> "Параметр не расшифрован (SPN недоступен)"
            in 516096..520191 -> "Параметр может быть фирменным; нужна редакция SAE и расшифровка производителя ЭБУ"
            in 520192..524286 -> "Фирменный SPN; нужна расшифровка производителя ЭБУ"
            in 1..516095 -> "Параметр не расшифрован в общем справочнике"
            else -> "Параметр не расшифрован (SPN вне допустимого диапазона)"
        }
        val mode=TruckStandardReference.j1939Fmi(fmi)
        val plain=if(label==null || mode==null) UNKNOWN else when(fmi){
            0,1,15,16,17,18 -> "Блок сообщил, что измеряемое значение вышло за допустимый диапазон. Это не доказывает неисправность самого датчика."
            2,8,9,10,19 -> "Блок получил неправильные, нестабильные или несвоевременные данные. Источник сбоя нужно уточнить."
            3,4,5,6 -> "Блок обнаружил необычное электрическое состояние цепи. По коду нельзя отличить неисправность проводки, разъёма и самого устройства."
            7 -> "Ожидаемая механическая реакция не совпала с наблюдаемой. Нужна проверка конкретной системы."
            12,13 -> "Блок сообщил о проблеме электронного узла или его настроек. Код не является указанием заменить блок или менять калибровку."
            else -> UNKNOWN
        }
        val safetySystem=system?:TruckSystem.UNKNOWN
        val source=spn?.takeIf{label!=null}?.let{TruckSpnExtension.note(it)}
        return MiniFaultHelp("SPN "+(spn?.toString()?:"не определён")+" / FMI "+fmi,
            title,TruckStandardReference.j1939FmiDisplay(fmi)?:"Характер неисправности не расшифрован",
            plain,next(safetySystem),source,status)
    }
    fun unknown(code:String,status:String,system:TruckSystem?=null,meaning:String="Точная расшифровка для этого ЭБУ пока не найдена.")=
        MiniFaultHelp(code,"Код неисправности",meaning,UNKNOWN,next(system),status=status)
    fun serverCode(key:String,status:String):MiniFaultHelp{
        val match=Regex("J1939:([0-9]{1,6}):([0-9]{1,2})").matchEntire(key)
        val spn=match?.groupValues?.get(1)?.toIntOrNull()
        val fmi=match?.groupValues?.get(2)?.toIntOrNull()
        return if(spn!=null&&spn in 0..524287&&fmi!=null&&fmi in 0..31)j1939(spn,fmi,status=status)
            else unknown(key,status)
    }
    fun direct(protocol:TruckOfflineProtocol,hex:String?,source:String?,system:TruckSystem?=null):List<MiniFaultHelp>{
        val raw=hex.orEmpty()
        if(raw.length !in 2..8190 || raw.length%2!=0 || !raw.matches(Regex("[0-9A-Fa-f]+")))return emptyList()
        val data=raw.chunked(2).map{it.toInt(16).toByte()}.toByteArray()
        return when(protocol){
            TruckOfflineProtocol.DM1,TruckOfflineProtocol.DM2 -> {
                val sa=source.orEmpty().removePrefix("SA ").trim().toIntOrNull()?:return emptyList()
                val dm=TruckJ1939.decode(if(protocol==TruckOfflineProtocol.DM1)65226 else 65227,sa,data)?:return emptyList()
                dm.codes.map{j1939(it.spn,it.fmi,system,if(dm.kind==TruckDmKind.ACTIVE)"Активная в записи" else "Сохранённая в записи")}
            }
            TruckOfflineProtocol.J1587 -> (TruckJ1587.decode(data) as? LegacyTruckCapture.Table)?.let{table->table.codes.map{
                val subject=MiniProtocolLabels.label(table.mid,it.kind,it.identifier)
                val help=unknown(it.kind.name+" "+it.identifier+" / FMI "+(it.fmi?.toString()?:"не определён"),
                    if(it.active)"Активная в записи" else "Неактивная по записи",system,
                    it.fmi?.let(TruckStandardReference::j1587Fmi)?:"Характер неисправности не расшифрован").copy(legacyMid=table.mid)
                if(subject==null) help else help.copy(title=subject,source=MiniProtocolLabels.source,
                    plain="J1587 · MID "+table.mid+" · обозначение параметра или узла. Сверьте исполнение блока.")
            }}.orEmpty()
            TruckOfflineProtocol.UDS -> (WwhTruckReport.decode(data)?.entries?.map{it.dtc}
                ?: (UdsDtcDecoder.decode(data) as? UdsDtcResponse.Report)?.records.orEmpty()).map{
                val flags=TruckStatusEvidence.uds(it).filterValues{v->v==UdsBitState.SET}.keys
                val help=unknown(it.code,when(it.classification){DtcStatus.ACTIVE->"Активная в записи";DtcStatus.STORED->"Сохранённая в записи";DtcStatus.UNKNOWN->"Статус неизвестен"},system)
                if(flags.isEmpty()) help else help.copy(plain="Признаки UDS · "+flags.joinToString(" · "){flag->flag.title}+"\n"+help.plain)
            }
            TruckOfflineProtocol.CAN_CAPTURE -> emptyList()
        }
    }
    fun route(format:AutocomRecordedFormat,input:String,source:String):List<MiniFaultHelp>{
        val protocol=when(format){
            AutocomRecordedFormat.J1939_DM1->TruckOfflineProtocol.DM1
            AutocomRecordedFormat.J1939_DM2->TruckOfflineProtocol.DM2
            AutocomRecordedFormat.J1587->TruckOfflineProtocol.J1587
            AutocomRecordedFormat.UDS->TruckOfflineProtocol.UDS
            else->return emptyList()
        }
        if(input.length>TruckOfflineReview.MAX_INPUT)return emptyList()
        return direct(protocol,input.filterNot(Char::isWhitespace),source)
    }
}
