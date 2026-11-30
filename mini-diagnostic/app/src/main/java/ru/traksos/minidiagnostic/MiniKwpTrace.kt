package ru.traksos.minidiagnostic

import java.util.Locale

// One already-recorded KWP byte stream with declared directions. No UART or transmission.
// Start at a known frame boundary; do not hunt for headers inside damaged frames.
object MiniKwpTrace {
    private const val GAP=200L // analysis-only bound, not an ECU timing specification
    private const val MAX_BYTES=4096
    private data class Frame(val direction:String,val time:Long,val decoded:KwpFrameResult.Frame)
    fun review(input:String,addresses:String):AutocomRecordedResult {
        fun reject(s:String)=AutocomRecordedResult(AutocomRecordedOutcome.REJECTED,listOf(s))
        val pair=addresses.trim().split(Regex("\\s+"))
        if(pair.size!=2||pair.any{!it.matches(Regex("[0-9A-Fa-f]{2}"))})return reject("Укажите адреса тестера и ЭБУ")
        val tester=pair[0].toInt(16);val ecu=pair[1].toInt(16)
        if(tester==ecu)return reject("Адреса должны различаться")
        if(input.length>TruckOfflineReview.MAX_INPUT)return reject("Слишком длинная запись")
        val lines=input.lineSequence().map{it.trim()}.filter{it.isNotEmpty()}.toList()
        if(lines.size !in 1..512)return reject("Нужно от 1 до 512 фрагментов")
        val pending=mutableListOf<Byte>()
        val frames=mutableListOf<Frame>()
        var direction=""
        var previous=-1L
        var frameStart=0L
        var total=0
        fun frameSize():Int? {
            val f=pending.first().toInt() and 255
            val mode=f ushr 6
            if(mode==1)return -1
            val header=if(mode==0)1 else 3
            val length=f and 63
            if(length!=0)return header+length+1
            if(pending.size<=header)return null
            val extra=pending[header].toInt() and 255
            return if(extra==0)-1 else header+1+extra+1
        }
        for((index,line) in lines.withIndex()){
            fun bad(s:String)=reject("Строка "+(index+1)+": "+s)
            val t=line.split(Regex("\\s+"))
            if(t.size!=3)return bad("Время, TX/RX, слитный HEX")
            val now=t[0].takeIf{it.matches(Regex("[0-9]{1,15}"))}?.toLongOrNull()?:return bad("Время")
            if(now<previous)return bad("Нарушена последовательность")
            val dir=t[1]
            if(dir!="TX"&&dir!="RX")return bad("Направление")
            if(pending.isNotEmpty()&&(dir!=direction||now-previous>=GAP||now-frameStart>=2000L))
                return bad("Неполный кадр при паузе или смене направления")
            val hex=t[2]
            if(hex.length !in 2..520||hex.length%2!=0||!hex.matches(Regex("[0-9A-Fa-f]+")))return bad("HEX")
            val bytes=hex.chunked(2).map{it.toInt(16).toByte()}
            total+=bytes.size
            if(total>MAX_BYTES)return bad("Лимит байтов")
            direction=dir;previous=now
            for(b in bytes){
                if(pending.isEmpty())frameStart=now
                pending.add(b)
                val size=frameSize()
                if(size==-1||pending.size>260)return bad("Неподдерживаемый заголовок")
                if(size!=null&&pending.size==size){
                    val f=KwpFrameDecoder.decode(pending.toByteArray()) as? KwpFrameResult.Frame
                        ?:return bad("Контрольная сумма или длина")
                    if(f.mode!=KwpAddressMode.PHYSICAL)return bad("Требуется физическая адресация")
                    val matches=if(dir=="RX")KwpResponseAddress.matches(f,tester,ecu)
                        else KwpResponseAddress.matches(f,ecu,tester)
                    if(!matches)return bad("Адрес не совпадает с заявленной парой")
                    if(frames.size>=128)return bad("Лимит кадров")
                    frames.add(Frame(dir,frameStart,f));pending.clear()
                }
            }
        }
        if(pending.isNotEmpty())return reject("Запись заканчивается неполным кадром")
        if(frames.isEmpty())return reject("Нет полных кадров")
        fun hex(n:Int)=String.format(Locale.ROOT,"%02X",n)
        val rows=mutableListOf<String>()
        var requests=0;var responses=0
        val exchange=MiniKwpExchange()
        for(f in frames){
            val sid=f.decoded.payload.first()
            if(f.direction=="TX")requests++ else responses++
            val observed=exchange.accept(f.direction,f.time,f.decoded.payload)
            // Only service and length. Avoid storing arbitrary payload/serial identifiers.
            rows.add(f.time.toString()+" мс · "+f.direction+" · "+hex(f.decoded.source!!)+" → "+hex(f.decoded.target!!)+
                " · SID "+hex(sid)+" · "+f.decoded.payload.size+" байт · "+observed.note)
        }
        exchange.finish()
        val unknown=exchange.unknown.map{"Неизвестный сервис: "+it}
        return AutocomRecordedResult(AutocomRecordedOutcome.PARTIAL,
            listOf("Кадров: "+frames.size+" · TX: "+requests+" · RX: "+responses+" · несопоставленных/незавершённых: "+exchange.unmatched,
                "Совпавших SID: "+exchange.positives+" · отказов: "+exchange.negatives+" · ожиданий: "+exchange.pending,
                "Адреса заданы вручную. Сопоставление SID предварительное; DTC и модель ЭБУ не определены. Паузы 200/2000/5000 мс — условные.",
                "Справочник: ISO 14230-3:1999, таблицы 7–8 · "+MiniKwpServices.SOURCE)+unknown+rows,
                exchange.unknown.mapNotNull{MiniGapQueue.normalizeToken(MiniGapTokenKind.KWP_SID,it)?.let{v->MiniGapHint(MiniGapTokenKind.KWP_SID,v)}})
    }
}
