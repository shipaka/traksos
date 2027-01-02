package ru.traksos.minidiagnostic

import java.io.IOException
import java.util.Collections

/**
 * MiniProfileData supplies only TX/RX pairs (ELC4 SIM 2, INL2 SIM 1/2).
 * Opening parameters and services are inferred from the Scania S 18DA/1CDA
 * profiles. Neither module has a captured transaction. Never send a pattern.
 */
internal enum class MiniScania500(val title:String,private val first:String,private val reserve:String?=null){
    ELC4("Полная пневмоподвеска ELC4",
        "*66A_1_500_18DA2FFA_18DAFA2F_000_18DBFFFA_02_3E_80_FF_FF_FF_FF_FF_400"),
    INL2("Внутреннее освещение INL2",
        "*66A_1_500_18DADDFA_18DAFADD_000_18DBFFFA_02_3E_80_FF_FF_FF_FF_FF_400",
        "*66A_1_500_1CDADDFA_1CDAFADD_000_18DBFFFA_02_3E_80_FF_FF_FF_FF_FF_400");

    val id get()="SCANIA500_"+name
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
