package ru.traksos.minidiagnostic

import java.util.Locale

// ISO 14230-3:1999 tables 7/8. Offline labels only, not executable services.
// Only a selected subset; don't infer response schemas from the service name.
object MiniKwpServices {
    const val SOURCE="https://cdn.standards.iteh.ai/samples/23921/cf3d017bc6b94cce9262c5caf8d47eea/ISO-14230-3-1999.pdf"
    data class Service(val request:Int,val response:Int,val title:String)
    val entries=listOf(
        Service(0x10,0x50,"Диагностическая сессия"),
        Service(0x12,0x52,"Чтение сохранённого снимка"),
        Service(0x13,0x53,"Чтение DTC"),
        Service(0x14,0x54,"Удаление диагностической информации"),
        Service(0x17,0x57,"Чтение статуса DTC"),
        Service(0x18,0x58,"Чтение DTC по статусу"),
        Service(0x1A,0x5A,"Идентификационные данные ЭБУ"),
        Service(0x20,0x60,"Окончание диагностической сессии"),
        Service(0x21,0x61,"Чтение локального идентификатора"),
        Service(0x22,0x62,"Чтение общего идентификатора"),
        Service(0x3E,0x7E,"Присутствие тестера")
    )
    fun request(sid:Int)=entries.singleOrNull{it.request==sid}
    fun response(sid:Int)=entries.singleOrNull{it.response==sid}
    fun hex(n:Int)=String.format(Locale.ROOT,"%02X",n)
    fun negative(code:Int):String=when(code){
        0x10 -> "Общий отказ"
        0x11 -> "Сервис не поддерживается"
        0x12 -> "Подфункция не поддерживается или неверный формат"
        0x21 -> "ЭБУ занят"
        0x22 -> "Условия не выполнены или нарушен порядок запросов"
        0x23 -> "Процедура не завершена"
        0x31 -> "Запрос вне допустимого диапазона"
        0x33 -> "Доступ отклонён"
        0x78 -> "Ответ ещё формируется"
        in 0x80..0xFF -> "Код изготовителя; расшифровка не установлена"
        else -> "Код не включён в справочник"
    }
}

enum class KwpExchangeEvent { REQUEST, MATCHED_HEADER, NEGATIVE, PENDING, UNKNOWN, AMBIGUOUS, UNMATCHED }
data class KwpExchangeObservation(val event:KwpExchangeEvent,val note:String)

// Single declared physical pair; once attribution is lost, no later reply is
// accepted as correlated in this capture. Restart with a separately bounded record.
class MiniKwpExchange {
    private data class Open(val sid:Int,val at:Long)
    private var open:Open?=null
    private var tainted=false
    private var last=-1L
    var unmatched=0
        private set
    var positives=0
        private set
    var negatives=0
        private set
    var pending=0
        private set
    val unknown=linkedSetOf<String>()
    private fun lose(){if(!tainted||open!=null)unmatched++;open=null;tainted=true}
    fun accept(direction:String,at:Long,data:List<Int>):KwpExchangeObservation {
        fun observation(e:KwpExchangeEvent,s:String)=KwpExchangeObservation(e,s)
        if(at<0||at<last||data.isEmpty()||data.any{it !in 0..255}||direction !in listOf("TX","RX")){
            lose();return observation(KwpExchangeEvent.AMBIGUOUS,"Неверная запись")
        }
        last=at
        if(open?.let{at-it.at>=5000L}==true)lose()
        val sid=data[0]
        val entry=if(direction=="TX")MiniKwpServices.request(sid) else MiniKwpServices.response(sid)
        if(direction=="TX"){
            if(entry==null)unknown.add("TX "+MiniKwpServices.hex(sid))
            if(open!=null)lose()
            if(tainted)return observation(KwpExchangeEvent.AMBIGUOUS,"Связь запросов и ответов потеряна")
            if(entry==null){lose();return observation(KwpExchangeEvent.UNKNOWN,"Сервис вне справочника")}
            open=Open(sid,at)
            return observation(KwpExchangeEvent.REQUEST,entry.title)
        }
        if(sid!=0x7F && entry==null)unknown.add("RX "+MiniKwpServices.hex(sid))
        if(sid==0x7F&&data.size==3&&MiniKwpServices.request(data[1])==null)
            unknown.add("NRC для SID "+MiniKwpServices.hex(data[1]))
        if(tainted)return observation(KwpExchangeEvent.AMBIGUOUS,"Ответ не привязан к запросу")
        val request=open
        if(request==null){lose();return observation(KwpExchangeEvent.UNMATCHED,"Запрос не наблюдался")}
        if(sid==0x7F&&data.size==3&&data[1]==request.sid){
            val n=data[2]
            val label="NRC "+MiniKwpServices.hex(n)+" · "+MiniKwpServices.negative(n)
            if(n==0x78){pending++;return observation(KwpExchangeEvent.PENDING,label)}
            negatives++;open=null
            return observation(KwpExchangeEvent.NEGATIVE,label)
        }
        if(entry?.request==request.sid){
            positives++;open=null
            return observation(KwpExchangeEvent.MATCHED_HEADER,entry.title+" · совпал SID; содержимое не проверено")
        }
        lose();return observation(KwpExchangeEvent.AMBIGUOUS,"Ответ не соответствует ожидаемому сервису")
    }
    fun finish(){if(open!=null){unmatched++;open=null;tainted=true}}
}
