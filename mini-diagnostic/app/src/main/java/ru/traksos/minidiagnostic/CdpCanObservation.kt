package ru.traksos.minidiagnostic

// Describes observed short CAN configuration syntax in CDP+ research.
// The fields after the two identifiers have unknown meaning.
// This parser never serializes or transmits a command.
internal data class CdpCanObservation(
    val extendedCandidate:Boolean, val bitrateKbps:Int,
    val firstIdentifier:Long, val secondIdentifier:Long, val publishedObdExample:Boolean,
    val longPsaProfileCandidate:Boolean=false, val observedAlternateSuffix:Boolean=false
)
internal object CdpCanObservationParser {
    private val syntax=Regex("^\\*66A_([01])_(250|500)_([0-9A-Fa-f]{3}|[0-9A-Fa-f]{8})_([0-9A-Fa-f]{3}|[0-9A-Fa-f]{8})_000_0#$")
    // Only the documented fixed-field 11-bit PSA shape; no general encoder or pin mapping.
    private val longPsa=Regex("^\\*66A_0_500_([0-9A-Fa-f]{3})_([0-9A-Fa-f]{3})_000_([0-9A-Fa-f]{3})_01_3E_00_00_00_00_00d02_200(#|H03L08)$")
    fun parse(frame:String):CdpCanObservation? {
        val long=longPsa.matchEntire(frame)
        if(long!=null){
            val first=long.groupValues[1].toLong(16)
            val second=long.groupValues[2].toLong(16)
            val repeated=long.groupValues[3].toLong(16)
            if(first>0x7FF || second>0x7FF || first!=repeated)return null
            return CdpCanObservation(false,500,first,second,false,true,long.groupValues[4]=="H03L08")
        }
        val m=syntax.matchEntire(frame) ?: return null
        val extended=m.groupValues[1]=="1"
        val rate=m.groupValues[2].toInt()
        val a=m.groupValues[3];val b=m.groupValues[4]
        val width=if(extended) 8 else 3
        if(a.length!=width||b.length!=width)return null
        val first=a.toLong(16);val second=b.toLong(16)
        val max=if(extended)0x1FFFFFFFL else 0x7FFL
        if(first>max||second>max)return null
        val example=second==0L && first==(if(extended)0x18DB33F1L else 0x7DFL)
        return CdpCanObservation(extended,rate,first,second,example)
    }
}
internal data class CdpTranscriptSummary(
    val frames:Int,val invalid:Int,val incomplete:Boolean,
    val counts:Map<AutocomWireKind,Int>,val canConfigurations:List<CdpCanObservation>,
    val psaKwpObservations:List<CdpCommandVocabulary.KwpReadResult> = emptyList(),
    val contextualFindings:List<CdpExchangeFinding> = emptyList(),
    val protocolNotes:List<String> = emptyList()
)
internal object CdpTranscriptReview {
    fun review(input:String):CdpTranscriptSummary? {
        if(input.length !in 1..8192)return null
        val lines=input.lineSequence().filter{it.isNotBlank()}.toList()
        if(lines.isEmpty()||lines.size>128)return null
        val wire=AutocomWireReview()
        val families=MiniFamilyRoutes()
        val can=mutableListOf<CdpCanObservation>()
        val kwp=mutableListOf<CdpCommandVocabulary.KwpReadResult>()
        val ordered=mutableListOf<Pair<Boolean,String>>()
        var preceding:String?=null
        var overlap=false
        for(line in lines){
            val match=Regex("^(TX|RX) (\\*[ -~]{1,1023})$").matchEntire(line) ?: return null
            val tx=match.groupValues[1]=="TX"
            val frame=match.groupValues[2]
            ordered.add(tx to frame)
            families.feed("TX/RX",tx,frame,ordered.size,ordered.size.toLong())
            if(tx) {
                CdpCanObservationParser.parse(frame)?.let{can.add(it)}
                if(preceding!=null)overlap=true
                preceding=frame
            } else {
                if(!overlap && preceding=="*608_17_FF_00")kwp.add(CdpCommandVocabulary.decodePsaKwpDtc(preceding!!,frame+"\r"))
                preceding=null;overlap=false
            }
            wire.feed(tx,(frame+"\r").toByteArray(Charsets.US_ASCII))
        }
        val r=wire.finish()
        return CdpTranscriptSummary(r.records.size,r.invalid,r.incomplete,
            r.records.groupingBy{it.kind}.eachCount(),can.distinct(),kwp.toList(),CdpContextualExchange.review(ordered),CdpRecordedSelection.review(ordered)+families.routes()+families.faults())
    }
}
