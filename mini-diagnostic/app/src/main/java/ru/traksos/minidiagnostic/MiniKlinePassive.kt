package ru.traksos.minidiagnostic

import java.util.Locale

// Local K-line byte window, no inferred TX/RX. Caller declares the first
// byte is a KWP frame boundary; checksums do not prove physical authenticity.
object MiniKlinePassive {
    fun review(input:String):AutocomRecordedResult {
        fun reject(s:String)=AutocomRecordedResult(AutocomRecordedOutcome.REJECTED,listOf(s))
        if(input.length>TruckOfflineReview.MAX_INPUT)return reject("Слишком длинная запись")
        val lines=input.lineSequence().map{it.trim()}.filter{it.isNotEmpty()}.toList()
        val h=lines.firstOrNull()?.split(Regex("\\s+"))?:return reject("Нет заголовка KLINE1")
        if(h.size!=5||h[0]!="KLINE1"||h.drop(1).any{!it.matches(Regex("[0-9]{1,10}"))})return reject("Неверный заголовок")
        val n=h[1].toLong()
        if(n !in 0L..128L||lines.size.toLong()!=n+1)return reject("Неверное количество фрагментов")
        if(h.drop(2).any{it.toLong()!=0L})return reject("Заявлены пропуски, ошибки или незавершённое окно")
        if(n==0L)return AutocomRecordedResult(AutocomRecordedOutcome.UNRECOGNIZED,listOf("Нет наблюдаемых байтов; это не отсутствие ошибок"))
        val pending=mutableListOf<Byte>()
        val rows=mutableListOf<String>()
        var previous=-1L;var start=0L
        fun frameSize():Int?{
            val f=pending.first().toInt() and 255
            if(f ushr 6==1)return -1
            val header=if(f ushr 6==0)1 else 3
            val length=f and 63
            if(length!=0)return header+length+1
            if(pending.size<=header)return null
            val extra=pending[header].toInt() and 255
            return if(extra==0)-1 else header+extra+2
        }
        fun hex(v:Int)=String.format(Locale.ROOT,"%02X",v)
        for((i,line) in lines.drop(1).withIndex()){
            val t=line.split(Regex("\\s+"))
            if(t.size!=2||!t[0].matches(Regex("[0-9]{1,10}"))||!t[1].matches(Regex("[0-9A-Fa-f]{2,64}"))||t[1].length%2!=0)
                return reject("Некорректный фрагмент "+(i+1))
            val now=t[0].toLong()
            if(now !in 0L..0xFFFFFFFFL||now<previous)return reject("Неверная последовательность времени")
            // No timing-based resynchronization from software timestamps.
            previous=now
            for(b in t[1].chunked(2).map{it.toInt(16).toByte()}){
                if(pending.isEmpty())start=now
                pending.add(b)
                val size=frameSize()
                if(size==-1||pending.size>260)return reject("Неподдерживаемый заголовок")
                if(size!=null&&pending.size==size){
                    val f=KwpFrameDecoder.decode(pending.toByteArray()) as? KwpFrameResult.Frame
                        ?:return reject("Ошибка длины или контрольной суммы")
                    if(rows.size>=128)return reject("Лимит кадров")
                    val address=if(f.source!=null&&f.target!=null)hex(f.source)+" → "+hex(f.target) else "без адресов"
                    rows.add("$start мс · "+f.mode.name+" · "+address+" · SID "+hex(f.payload.first())+" · "+f.payload.size+" байт")
                    pending.clear()
                }
            }
        }
        if(pending.isNotEmpty())return reject("Неполный кадр в конце окна")
        if(rows.isEmpty())return reject("Нет полных кадров")
        return AutocomRecordedResult(AutocomRecordedOutcome.PARTIAL,listOf("Кадров KWP: "+rows.size,
            "Пассивная запись RX, граница заявлена вручную. Направление TX/RX, модель ЭБУ, DTC и связь запрос/ответ не установлены. Время — извлечение из буфера.")+rows)
    }
}
