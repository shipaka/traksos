package ru.traksos.minidiagnostic

import java.util.Locale

// One normalized, finite recording from one physical CAN bus. Never transmits.
internal object TruckCanCapture {
    data class Frame(val timestamp:Long,val id:Int,val payload:ByteArray,val normalized:String)
    sealed interface Parsed {
        data class Valid(val frames:List<Frame>,val skippedStandard:Int?=null):Parsed
        data class Invalid(val reason:String):Parsed
    }
    private val whitespace=Regex("\\s+")
    private val timestampPattern=Regex("[0-9]{1,15}")
    private val idPattern=Regex("[0-9A-Fa-f]{8}")
    private val bytePattern=Regex("[0-9A-Fa-f]{2}")
    // Import validation checks framing, not whether the recording proves a diagnosis.
    fun acceptsFile(input:String):Boolean = parse(input) is Parsed.Valid
    fun parse(input:String):Parsed {
        if(input.length>TruckOfflineReview.MAX_INPUT)return Parsed.Invalid("Слишком длинная запись CAN")
        if(input.lineSequence().firstOrNull{it.isNotBlank()}?.trimStart()?.startsWith("(")==true){
            val converted=TruckCandumpImport.normalize(input)
            val normalized=converted.normalized ?: return Parsed.Invalid(converted.issue ?: "Запись candump не принята")
            return when(val parsed=parse(normalized)){
                is Parsed.Valid -> parsed.copy(skippedStandard=converted.skippedStandard)
                is Parsed.Invalid -> parsed
            }
        }
        val frames=mutableListOf<Frame>()
        var previous=-1L
        for((index,raw) in input.lineSequence().withIndex()){
            val line=raw.trim()
            if(line.isEmpty())continue
            if(frames.size>=512)return Parsed.Invalid("Нужно от 1 до 512 кадров")
            fun bad()=Parsed.Invalid("Некорректный кадр CAN: строка "+(index+1))
            val tokens=line.split(whitespace)
            if(tokens.size !in 3..10)return bad()
            val timestamp=tokens[0].takeIf{timestampPattern.matches(it)}?.toLongOrNull()?:return bad()
            if(timestamp<previous)return bad()
            val id=tokens[1].takeIf{idPattern.matches(it)}?.toLongOrNull(16)
                ?.takeIf{it<=0x1FFFFFFF}?.toInt()?:return bad()
            val bytes=tokens.drop(2)
            if(bytes.any{!bytePattern.matches(it)})return bad()
            frames.add(Frame(timestamp,id,bytes.map{it.toInt(16).toByte()}.toByteArray(),
                tokens.joinToString(" ").uppercase(Locale.ROOT)))
            previous=timestamp
        }
        return if(frames.isEmpty())Parsed.Invalid("Нужно от 1 до 512 кадров") else Parsed.Valid(frames)
    }
    fun observe(frames:List<Frame>):List<TruckCaptureEvent> {
        val broadcast=TruckJ1939Bam()
        val directed=TruckJ1939Directed()
        val events=mutableListOf<TruckCaptureEvent>()
        frames.forEach{
            events.addAll(broadcast.accept(it.id,true,true,it.payload,it.timestamp))
            events.addAll(directed.accept(it.id,it.payload,it.timestamp))
        }
        events.addAll(broadcast.finish())
        events.addAll(directed.finish())
        return events
    }
}
