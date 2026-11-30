package ru.traksos.minidiagnostic

data class TimedMetaObservation(val observation: BenchMetaObservation, val elapsedMs: Long)
data class TimedMetaReview(val transport: BenchCaptureTransport,
    val observations: List<TimedMetaObservation>, val issue: String?, val line: Int?)

// Normalized offline trace from one isolated VCI session. Not a native Autocom log.
// Complete TX frame per line, RX may be fragmented. No I/O or replay to hardware.
object AutocomTimedTrace {
    const val MAX_INPUT=16384
    private const val MAX_LINES=128
    private const val MAX_TIME=120000L
    fun review(input:String,transport:BenchCaptureTransport,timeoutMs:Long=1500L):TimedMetaReview {
        fun fail(reason:String,line:Int?=null)=TimedMetaReview(transport,emptyList(),reason,line)
        if(transport==BenchCaptureTransport.UNKNOWN)return fail("UNKNOWN_TRANSPORT")
        if(timeoutMs !in 1L..10000L)return fail("INVALID_TIMEOUT")
        if(input.length>MAX_INPUT)return fail("INPUT_LIMIT")
        val lines=input.lineSequence().filter { it.isNotBlank() }.toList()
        if(lines.isEmpty() || lines.size>MAX_LINES)return fail("LINE_LIMIT")
        var previous=-1L
        var first=-1L
        var start=0L
        var exchange:AutocomMetadataExchange?=null
        val rows=mutableListOf<TimedMetaObservation>()
        for((i,line) in lines.withIndex()) {
            val tokens=line.trim().split(Regex("\\s+"))
            val number=i+1
            if(tokens.size !in 3..67)return fail("INVALID_ROW",number)
            val now=tokens[0].takeIf { it.matches(Regex("[0-9]{1,15}")) }?.toLongOrNull()
                ?:return fail("INVALID_TIME",number)
            if(first<0)first=now
            if(now<previous || now-first>MAX_TIME)return fail("TIME_ORDER_OR_LIMIT",number)
            previous=now
            val hex=tokens.drop(2)
            if(hex.any { !it.matches(Regex("[0-9A-Fa-f]{2}")) })return fail("INVALID_HEX",number)
            val bytes=hex.map { it.toInt(16).toByte() }.toByteArray()
            when(tokens[1]) {
                "TX" -> {
                    val prior=exchange?.tick(now)
                    if(prior?.state==ExchangeState.WAITING)return fail("OVERLAP",number)
                    if(prior?.state==ExchangeState.FAILED)return fail(prior.failure!!.name,number)
                    val key=BenchMetaKey.entries.singleOrNull { bytes.contentEquals((it.command+"\r").toByteArray(Charsets.US_ASCII)) }
                        ?:return fail("UNRECOGNIZED_TX",number)
                    start=now
                    exchange=AutocomMetadataExchange(timeoutMs)
                    exchange.begin(key,now)
                }
                "RX" -> {
                    val current=exchange ?:return fail("UNSOLICITED",number)
                    val r=current.feed(bytes,now)
                    if(r.state==ExchangeState.FAILED)return fail(r.failure!!.name,number)
                    if(r.state==ExchangeState.COMPLETE) rows.add(TimedMetaObservation(r.observation!!,now-start))
                }
                else -> return fail("INVALID_DIRECTION",number)
            }
        }
        if(exchange?.snapshot()?.state!=ExchangeState.COMPLETE)return fail("INCOMPLETE_TRACE")
        return TimedMetaReview(transport,rows.toList(),null,null)
    }
}
