package ru.traksos.minidiagnostic

// Standard field interpretation only, never a diagnosis, physical lamp test,
// or assertion that all ECU faults were retrieved.
internal enum class DmLamp(val title:String,val shift:Int){
    MIL("MIL — индикатор неисправности",6),
    RED_STOP("Красный STOP",4),
    AMBER_WARNING("Жёлтое предупреждение",2),
    PROTECT("Защитный индикатор",0)
}
internal enum class LampState(val title:String){
    OFF("выкл."),ON("вкл."),ERROR_OR_RESERVED("ошибка / зарезервировано"),UNAVAILABLE("нет данных")
}
internal enum class LampFlash(val title:String){
    SLOW("медленное мигание"),FAST("быстрое мигание"),RESERVED("зарезервировано"),UNAVAILABLE("нет запроса мигания / нет данных")
}
internal data class DmLampEvidence(val lamp:DmLamp,val state:LampState,val flash:LampFlash)
internal enum class UdsBitState(val title:String){ SET("1"),CLEAR("0"),UNSUPPORTED("не поддерживается") }
internal enum class UdsStatusFlag(val title:String,val bit:Int){
    FAILED("Тест выявил сбой",0),FAILED_THIS_CYCLE("Сбой в текущем цикле",1),
    PENDING("Ожидающий DTC",2),CONFIRMED("Подтверждённый DTC",3),
    NOT_COMPLETED_SINCE_CLEAR("Тест не завершался после очистки",4),
    FAILED_SINCE_CLEAR("Сбой после очистки",5),
    NOT_COMPLETED_THIS_CYCLE("Тест не завершён в текущем цикле",6),
    WARNING_REQUESTED("Запрос индикатора",7)
}
internal object TruckStatusEvidence {
    fun lamps(dm:TruckDm):List<DmLampEvidence>{
        // DM2 is historical; do not apply DM1 lamp semantics to it.
        if(dm.kind!=TruckDmKind.ACTIVE||dm.lampBytes.size!=2||dm.lampBytes.any{it !in 0..255})return emptyList()
        return DmLamp.entries.map{l->
            DmLampEvidence(l,LampState.entries[(dm.lampBytes[0] shr l.shift) and 3],
                LampFlash.entries[(dm.lampBytes[1] shr l.shift) and 3])
        }
    }
    fun lampLines(dm:TruckDm):List<String>{
        val fields=lamps(dm)
        if(fields.isEmpty())return emptyList()
        return listOf("Индикаторы DM1 — только сообщение источника SA "+dm.sourceAddress+", не проверка приборной панели.")+
            fields.map{it.lamp.title+": "+it.state.title+
                if(it.state==LampState.ON)" · "+it.flash.title else ""}
    }
    fun uds(record:UdsDtcRecord):Map<UdsStatusFlag,UdsBitState> = UdsStatusFlag.entries.associateWith{f->
        val mask=1 shl f.bit
        when{
            record.availabilityMask and mask==0->UdsBitState.UNSUPPORTED
            record.statusByte and mask!=0->UdsBitState.SET
            else->UdsBitState.CLEAR
        }
    }
    fun udsLines(record:UdsDtcRecord):List<String> = uds(record).map{(flag,state)->
        flag.title+": "+state.title
    }+if(record.statusByte and (record.availabilityMask xor 0xff)!=0)
        listOf("В ответе установлены неподдерживаемые биты; они не интерпретируются") else emptyList()
    fun negativeLines(reason:Int):List<String> = when(reason){
        0x78->listOf("Ответ ожидается: окончательный результат не получен. Не означает отказ доступа к памяти.")
        else->listOf("Отрицательный ответ сервиса 19; причина требует сверки с протоколом и конкретным блоком.")
    }
}
