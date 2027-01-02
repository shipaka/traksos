package ru.traksos.minidiagnostic

import java.io.IOException
import java.util.Collections

/**
 * ELC4 SIM 2 and INL2 SIM 1/2 provide both identifiers. All remaining
 * entries use exact 29-bit Scania RX, tester FA, ISO 15765 normal fixed
 * addressing and the priority from the catalogue. The pairs are pinned
 * here and compared against MiniProfileData in the tests. There is no
 * command generator for arbitrary CAN IDs. Services follow the recorded
 * 500 kbit/s S-series openings and require a positive identity reply.
 */
internal enum class MiniScania500(val title:String,tx:String,rx:String) {
    ELC4("Полная пневмоподвеска ELC4 · 2F","18DA2FFA","18DAFA2F"),
    INL2("Внутреннее освещение INL2 · DD","18DADDFA","18DAFADD"),
    EBS7("Тормоза EBS7 · 0B","1CDA0BFA","1CDAFA0B"),
    ICL3("Приборы ICL3 · 17","18DA17FA","18DAFA17"),
    APS2("Подготовка воздуха APS2 · 30","18DA30FA","18DAFA30"),
    ACC3("Климат ACC3 · 19","1CDA19FA","1CDAFA19"),
    CUV3("CUV3 · 1E","1CDA1EFA","1CDAFA1E"),
    TCO("Тахограф TCO · EE","18DAEEFA","18DAFAEE"),
    DCS1("Дверь водителя DCS1 · EC","18DAECFA","18DAFAEC"),
    PDS1("Дверь пассажира PDS1 · ED","18DAEDFA","18DAFAED"),
    WTA2("Отопитель WTA2 · 45","18DA45FA","18DAFA45"),
    AUS4("Аудиосистема AUS4 · 4C","1CDA4CFA","1CDAFA4C"),
    CMS("Шасси CMS · 47","1CDA47FA","1CDAFA47"),
    SRC("Связь SRC · 7E","1CDA7EFA","1CDAFA7E"),
    ALM1("Сигнализация ALM1 · 1D","18DA1DFA","18DAFA1D"),
    A5("A5 · 03","1CDA03FA","1CDAFA03"),
    OCS("OCS Euro 6 · 01","18DA01FA","18DAFA01"),
    BCI2("BWE / BCI2 · E6","1CDAE6FA","1CDAFAE6"),
    C300("C300 · 4A","18DA4AFA","18DAFA4A"),
    CSS2("CSS2 · 53","18DA53FA","18DAFA53"),
    EPB1("Стояночный тормоз EPB1 · 50","1CDA50FA","1CDAFA50"),
    EST1("EST1 · 38","1CDA38FA","1CDAFA38"),
    DIS2("DIS2 · 2A","18DA2AFA","18DAFA2A"),
    EEC3("EEC3 · 3D","1CDA3DFA","1CDAFA3D"),
    FLC1("FLC1 · E8","18DAE8FA","18DAFAE8"),
    GSC("GSC · DE","18DADEFA","18DAFADE");

    val id get()="SCANIA500_"+name
    val calculatedTx get()=this!=ELC4 && this!=INL2
    private val first="*66A_1_500_"+tx+"_"+rx+"_000_18DBFFFA_02_3E_80_FF_FF_FF_FF_FF_400"
    private val reserve=if(name=="INL2")"*66A_1_500_1CDADDFA_1CDAFADD_000_18DBFFFA_02_3E_80_FF_FF_FF_FF_FF_400" else null
    val openings:List<String> = Collections.unmodifiableList(listOfNotNull(first,reserve))

    fun run(ask:(String,Long)->String,event:(String)->Unit):MiniBenchResult {
        var identified=false
        var records:List<String>?=null
        var opening=first
        fun send(cmd:String):String {
            if(Thread.currentThread().isInterrupted)throw InterruptedException()
            val reply=ask(cmd,5000L)
            // An unframed or interrupted reply might still be in flight. No further TX.
            if(!reply.startsWith('*') || reply.any{it !in ' '..'~'})throw IOException()
            return reply
        }
        fun finish(outcome:MiniBenchOutcome,note:String,transportIssue:Boolean=false):MiniBenchResult {
            val codes=records.orEmpty()
            val complete=outcome==MiniBenchOutcome.SPP_CONNECTED
            val pair=opening.split('_')
            val channel=pair[3]+" → "+pair[4]+" · 500 кбит/с"
            val row=MiniScanBlock(id,title,codes,complete,responded=identified,
                readNote=if(complete)null else note,origins=codes.mapIndexed{i,code->
                    MiniFaultOrigin(id,i,code,"Scania · пробное чтение",channel,null)
                })
            val message=buildList {
                add(title+" · "+channel)
                if(calculatedTx)add("Адрес запроса рассчитан по адресу ответа из каталога.")
                add("Открытие и запросы рассчитаны по двум профилям Scania S. Записи обмена с этим блоком пока нет.")
                add(note)
                addAll(codes)
            }.joinToString("\n")
            return MiniBenchResult(outcome,message,transportIssue=transportIssue,blocks=listOf(row))
        }
        fun attempt():MiniBenchResult {
            event(id+if(opening==first)"_CALCULATED_OPEN" else "_CALCULATED_RESERVE")
            val opened=send(opening)=="*256"
            val reply=if(opened)send("*608_1A_80") else null
            val reason=when {
                reply==null -> "Адаптер не подтвердил открытие канала."
                reply=="*255" -> "Нет ответа блока на идентификацию. Ошибки не запрашивались."
                !ScaniaS6.hasIdentity(reply) || reply.count{it==' '}>1025 || nonCanonical.containsMatchIn(reply) ->
                    "Идентификация не подтверждена. Ошибки не запрашивались."
                else -> {
                    identified=true
                    event(id+"_ID_RECEIVED")
                    if(!active.matches(send("*203")))"Канал не активен. Ошибки не запрашивались."
                    else {
                        event(id+"_LIST_REQUEST")
                        val raw=send("*608_17_FF_FF")
                        records=if(nonCanonical.containsMatchIn(raw))null else MiniScaniaRead.records(raw)
                        when(records?.size){
                            null -> "Список ошибок не получен или ответ не распознан."
                            0 -> "Блок вернул пустой список."
                            else -> "Записей в формате Scania · "+records?.size
                        }
                    }
                }
            }
            if(send("*607")!="*1" || !KnorrRead.idle{send(it)})
                return finish(MiniBenchOutcome.FAILED,"Закрытие канала не подтверждено. Результат неполный.",true)
            event(id+"_CLOSE_OK")
            return finish(when {
                records!=null -> MiniBenchOutcome.SPP_CONNECTED
                reply=="*255" -> MiniBenchOutcome.SPP_NO_ECU_DATA
                else -> MiniBenchOutcome.FAILED
            },reason)
        }
        return try {
            if(CdpPreparation.run({send(it)},ScaniaS6.AdapterIdentity())!="READY")
                return finish(MiniBenchOutcome.FAILED,"Адаптер не готов к чтению.")
            val result=attempt()
            // Only a *255 on 1A80 after *256 and a confirmed close can reach the reserve.
            if(result.outcome==MiniBenchOutcome.SPP_NO_ECU_DATA && reserve!=null){
                opening=reserve
                attempt()
            }else result
        }catch(e:Exception){
            if(e is InterruptedException)Thread.currentThread().interrupt()
            finish(MiniBenchOutcome.FAILED,"Обмен прерван. Результат неполный.",true)
        }
    }

    private companion object {
        val active=Regex("[*]1 [0-9]{4}")
        val nonCanonical=Regex(" 0[0-9]")
    }
}
