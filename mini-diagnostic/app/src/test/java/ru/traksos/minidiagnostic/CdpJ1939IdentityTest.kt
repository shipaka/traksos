package ru.traksos.minidiagnostic

import org.junit.Test

class CdpJ1939IdentityTest {
    private val p=ExtraSnapshot.IDENTITY
    private fun wire(sa:Int,bytes:List<Int>)=(listOf(sa)+bytes).joinToString(" "){it.toString(16).uppercase().padStart(2,'0')}
    private fun ascii(s:String)=s.map{it.code}
    @Test fun componentAndEcuIdentityAreSourceScopedAndHideSerial(){
        val ci=wire(3,ascii("MAN*ECU-X*SECRET*UNIT*")+listOf(255,255))
        val other=wire(4,ascii("OTHER*ECU-Y***"))
        val rows=checkNotNull(p.decode(65259,"$ci&$other&#",setOf(3)))
        check(rows.first().contains("SA 03") && rows.first().contains("ECU-X"))
        check(rows.none{"SECRET" in it || "UNIT" in it || "ECU-Y" in it})
        check(rows.any{"вне DM1: 04" in it} && rows.any{"без ответа" in it})
        val ecu=checkNotNull(p.decode(64965,wire(3,ascii("PART-42*SECRET*LOCATION*ABS*OEM*")),setOf(3))).single()
        check("PART-42" in ecu && "ABS" in ecu && "OEM" in ecu && "SECRET" !in ecu && "LOCATION" !in ecu)
    }
    @Test fun shortEcuidRetainsOnlyPublicFields(){
        fun decode(text:String)=CdpJ1939Identity.group(64965,wire(11,ascii(text)+listOf(255,255)),setOf(11))
        for(text in listOf("PART42*","PART42*PRIVATE*","PART42*PRIVATE*LOCATION*",
            "PART42*PRIVATE*LOCATION*ABS*","PART42*PRIVATE*LOCATION*ABS*OEM*")){
            val label=checkNotNull(decode(text)).bySource.getValue(11)
            check("PGN 64965" in label && "PART42" in label)
            check("PRIVATE" !in label && "LOCATION" !in label)
            check(("ABS" in label)==("ABS" in text))
        }
        check(decode("PART42")==null)
        check(decode("PART42*PRIVATE")==null)
        check(decode("*PRIVATE*LOCATION*")==null)
        check(decode("*")==null)
    }
    @Test fun softwareCountAndMalformedReplies(){
        val sw=wire(0,listOf(2)+ascii("V1*PRIVATE*"))
        val row=checkNotNull(p.decode(65242,sw,setOf(0))).single()
        check("Полей ПО 2" in row && "PRIVATE" !in row)
        for(raw in listOf(wire(0,listOf(3)+ascii("V1*V2*")),wire(0,listOf(2)+ascii("V1*V2")),
            wire(0,listOf(1,0,42)),"$sw&$sw","FF","!"))check(p.decode(65242,raw,setOf(0))==null)
        check(p.decode(65259,wire(0,ascii("TOOLONG*X***")),setOf(0))==null)
        check(p.decode(65259,wire(0,ascii("MAN*X***")),emptySet())==null)
    }
    @Test fun onlyExplicitIdentityGroupAfterCompleteDm1(){
        check(p.shortProfile && p.keys==listOf(64965,65259,65242))
        for(pgn in p.keys){
            val cmd=p.request(pgn)
            check(CdpJ1939Envelope.wire(cmd,includeParameters=true)==null)
            check(CdpJ1939Envelope.wire(cmd,extra=p)==null)
            check(CdpJ1939Envelope.wire(cmd,includeParameters=true,extra=p)!=null)
        }
        val sent=mutableListOf<String>()
        val r=CdpJ1939ReferenceSession.run({b,_->
            val cmd=b.decodeToString().trim();sent.add(cmd)
            when(cmd){
                "*607"->"1"
                "*65B_6E_250"->"2"
                "*608V00_FE_CA"->"03 00 FF 00 00 00 00"
                p.request(64965)->wire(3,ascii("P42***ABS*OEM*"))
                p.request(65259)->wire(3,ascii("MAN*ECU***"))
                p.request(65242)->wire(3,listOf(1)+ascii("V1*"))
                else->error(cmd)
            }
        },activeDm1Only=true,includeParameters=true,extra=p)
        check(r.failure==null && r.closeConfirmed && r.parameters.isEmpty())
        check(sent==listOf("*607","*65B_6E_250","*608V00_FE_CA")+p.keys.map(p::request)+listOf("*607"))
        check(r.additional.size==3)
    }
    @Test fun noIdentityOnIncompleteDm1(){
        val sent=mutableListOf<String>()
        val r=CdpJ1939ReferenceSession.run({b,_->
            val cmd=b.decodeToString().trim();sent.add(cmd)
            when(cmd){"*607"->"1";"*65B_6E_250"->"2";"*608V00_FE_CA"->"03 00 FF";else->error(cmd)}
        },activeDm1Only=true,includeParameters=true,extra=p)
        check(r.failure=="DM1_INCOMPLETE" && r.closeConfirmed && r.additional.isEmpty())
        check(sent.none(p::permits))
    }
}
