package ru.traksos.minidiagnostic

enum class MiniBenchOutcome(val title:String) {
    SPP_CONNECTED("SPP-соединение проверено, закрыто"),
    SPP_NO_ECU_DATA("Связь с адаптером подтверждена; данные ЭБУ не получены"),
    SPP_PASSIVE("Пассивный приём завершён, сокет закрыт"),
    BLE_VERSION("Стендовая версия BLE прочитана"),
    BLE_ROUND_TRIP("Виртуальный обмен BLE проверен"),
    BLE_CAN_SAMPLE("Синтетический CAN-кадр собран через BLE"),
    BLE_CAN_BATCH("Три синтетических CAN-кадра получены через BLE"),
    BLE_CAN_WINDOW("Бинарное синтетическое окно получено через BLE"),
    BLE_CAN_KLINE_WINDOW("Синтетические окна CAN и K-line проверены"),
    FAILED("Проверка не выполнена"),
    CANCELLED("Проверка отменена")
}
data class MiniBenchResult(val outcome:MiniBenchOutcome,val message:String,
    val journalIssue:Boolean=false,val transportIssue:Boolean=false,
    val addressedCleanRefusal:Boolean=false,val blocks:List<MiniScanBlock> = emptyList()) {
    internal fun transportFinalized(closed:Boolean):MiniBenchResult =
        if(closed)this else copy(outcome=MiniBenchOutcome.FAILED,
            message=message+"\n"+MiniSppTransportFence.CLOSE_UNCONFIRMED,transportIssue=true)

    // Transport outcome and evidence persistence are distinct. Retry decisions
    // must not depend on localized human-readable descriptions.
    internal fun journalFinalized(saved:Boolean,successNote:String,failureNote:String):MiniBenchResult {
        val note=if(saved)successNote else failureNote
        return copy(message=message+if(note.isNotEmpty()) "\n"+note else "",
            journalIssue=journalIssue||!saved)
    }
}
enum class MiniBenchPhase { NOT_SELECTED, READY, RUNNING, FINISHED }
data class MiniBenchState(val adapter:MiniAdapterKind?=null,val epoch:Long=0,
    val phase:MiniBenchPhase=MiniBenchPhase.NOT_SELECTED,val result:MiniBenchResult?=null) {
    fun select(kind:MiniAdapterKind?)=MiniBenchState(kind,epoch+1,
        if(kind==null)MiniBenchPhase.NOT_SELECTED else MiniBenchPhase.READY)
    fun begin():MiniBenchState {
        if(adapter==null || phase==MiniBenchPhase.RUNNING)return this
        return copy(epoch=epoch+1,phase=MiniBenchPhase.RUNNING,result=null)
    }
    fun complete(token:Long,kind:MiniAdapterKind,reply:MiniBenchResult):MiniBenchState {
        if(token!=epoch || kind!=adapter || phase!=MiniBenchPhase.RUNNING)return this
        val valid=when(reply.outcome) {
            MiniBenchOutcome.SPP_CONNECTED,MiniBenchOutcome.SPP_NO_ECU_DATA,MiniBenchOutcome.SPP_PASSIVE -> kind==MiniAdapterKind.AUTOCOM
            MiniBenchOutcome.BLE_VERSION,MiniBenchOutcome.BLE_ROUND_TRIP,MiniBenchOutcome.BLE_CAN_SAMPLE,MiniBenchOutcome.BLE_CAN_BATCH,MiniBenchOutcome.BLE_CAN_WINDOW,MiniBenchOutcome.BLE_CAN_KLINE_WINDOW -> kind==MiniAdapterKind.TRAKSOS
            MiniBenchOutcome.FAILED,MiniBenchOutcome.CANCELLED -> true
        }
        if(!valid)return this
        return copy(phase=MiniBenchPhase.FINISHED,result=reply)
    }
    fun cancel():MiniBenchState = if(phase==MiniBenchPhase.RUNNING)
        copy(epoch=epoch+1,phase=MiniBenchPhase.FINISHED,
            result=MiniBenchResult(MiniBenchOutcome.CANCELLED,"Проверка остановлена")) else this
    // A completed probe is historical evidence of a bench check, never an open session.
    fun liveEcuAllowed():Boolean=false
}
