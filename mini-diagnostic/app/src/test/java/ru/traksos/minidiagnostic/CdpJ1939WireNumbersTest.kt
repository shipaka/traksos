package ru.traksos.minidiagnostic

import org.junit.Test

class CdpJ1939WireNumbersTest {
    private fun normalize(s:String)=CdpJ1939WireNumbers.canonical(s)
    @Test fun wholeReplyChoosesOneRadix() {
        for(n in 0..255) check(normalize("0 255 $n")=="00 FF "+n.toString(16).uppercase().padStart(2,'0'))
        check(normalize("00 FF 0a")=="00 FF 0a")
        check(normalize("0 255 12 & 12 13 14 #")=="00 FF 0C&0C 0D 0E#")
        check(normalize("# & 1 0 0")=="#&01 00 00")
        check(normalize("255")=="FF")
        check(normalize("!")=="!")
        for(x in listOf("10 11 12","0 00 2","0 256 2","0 -2 1","0 255 FF",
            "00 00 01&3 0 1","0 255 1&&2 2 2","0 255 1#x","0\t1 2","0 255 2\r",
            "0 255 1 &","1 2","1 ".repeat(1791),"0".repeat(16385))) check(normalize(x)==null) { x.take(40) }
    }

    private class Port(vararg answers:String):AutocomMetadataPort {
        private val remaining=ArrayDeque(answers.toList())
        val sent=mutableListOf<String>()
        val rx=ArrayDeque<Byte>()
        var time=0L
        override fun connected()=true
        override fun available()=rx.size
        override fun send(bytes:ByteArray){
            val tx=bytes.toString(Charsets.US_ASCII)
            sent.add(tx)
            val reply=when(tx){
                "*20A\r" -> "CDP+"
                "*201\r" -> "3201"
                "*607\r" -> "1"
                else -> remaining.removeFirst()
            }
            ("*"+reply+"\r").toByteArray().forEach { rx.add(it) }
        }
        override fun receive(maxBytes:Int)=ByteArray(minOf(maxBytes,rx.size,2)){rx.removeFirst()}
        fun run(route:CdpJ1939Route,more:Boolean=false)=CdpJ1939BenchDriver.run(this,{time},{time+=it},
            {true},activeDm1Only=true,route=route,includeStored=more,includeParameters=more)
    }

    @Test fun sameDtcOnAllSixRoutesWithFragmentation(){
        for(route in CdpJ1939Route.entries) {
            val dec=Port("2","0 0 255 110 0 3 2 255 255 & 128 0 255 190 0 0 1 255 255")
            val hex=Port("2","00 00 FF 6E 00 03 02 FF FF&80 00 FF BE 00 00 01 FF FF")
            val a=checkNotNull(dec.run(route).reference)
            val b=checkNotNull(hex.run(route).reference)
            check(a.closeConfirmed && a.failure==null && a.results==b.results)
            val data=a.results.getValue(CdpEmissionRead.DM1) as CdpJ1939Reply.Data
            check(data.ecus.map { it.source }==listOf(0,128))
            check(data.ecus.map { it.codes.single().spn }==listOf(110,190))
            check(dec.sent==hex.sent && dec.sent.size==6)
        }
    }

    @Test fun snapshotsAndPreviouslyActiveCodes(){
        val p=Port("2","0 0 255 110 0 3 2","0 0 255 190 0 0 1",
            "0 255 255 255 0 50 255 255 255","#","#")
        val ref=checkNotNull(p.run(CdpJ1939Route.CAN_6_14_250,true).reference)
        check(ref.failure==null && ref.closeConfirmed)
        check((ref.results[CdpEmissionRead.DM2] as CdpJ1939Reply.Data).ecus.single().codes.single().spn==190)
        check(ref.parameters[CdpJ1939ParameterRead.EEC1] is CdpJ1939ParameterReply.Data)
    }

    @Test fun noFollowupOnNegativeOrAmbiguous(){
        for(r in CdpJ1939Route.entries) {
            val reject=Port("!")
            check(CdpFieldDiagnostic.classify(reject.run(r,true),r).stage==CdpFieldStage.INIT_REJECTED)
            check(reject.sent.size==5 && reject.sent.last()=="*607\r")
            for(text in listOf("10 11 12 13 14 15 16","0 0 255 110 0 3 2&0 0 255 110 0 3 2","255")){
                val p=Port("2",text)
                val ref=checkNotNull(p.run(r,true).reference)
                check(ref.closeConfirmed && ref.failure=="READ_INVALID_OR_ADAPTER_ERROR")
                check(p.sent.size==6 && p.sent.last()=="*607\r")
            }
        }
    }
    @Test fun exactRefusalIsNotCreatedByNormalization(){
        val command=CdpJ1939Envelope.request(CdpEmissionRead.DM2)
        for(raw in listOf("!","! "," !","! 0")){
            val logical=CdpJ1939WireNumbers.forCommand(command,raw)
            check(logical==raw)
            check(CdpJ1939Envelope.parseLogical(logical)==CdpJ1939Reply.AdapterError)
        }
        check(CdpJ1939WireNumbers.forCommand(command,"255")=="FF")
        check(CdpJ1939WireNumbers.forCommand(command,"0 0 255 110 0 3 2")=="00 00 FF 6E 00 03 02")
    }
}
