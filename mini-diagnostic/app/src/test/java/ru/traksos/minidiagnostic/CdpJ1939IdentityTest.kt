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
        check(p.shortProfile && p.keys==listOf(64965,65259,65242,60928))
        check(p.request(60928)==CdpJ1939Identity.NAME_COMMAND)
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
                p.request(60928)->"03 91 A2 60 24 11 03 00 10"
                else->error(cmd)
            }
        },activeDm1Only=true,includeParameters=true,extra=p)
        check(r.failure==null && r.closeConfirmed && r.parameters.isEmpty())
        check(sent==listOf("*607","*65B_6E_250","*608V00_FE_CA")+p.keys.map(p::request)+listOf("*607"))
        check(r.additional.size==4)
        check("код изготовителя 291" in r.additional.last() && "коробка передач" in r.additional.last())
        check(r.steps.single{it.command==p.request(60928)}.logicalReply==null)
        check("91 A2 60 24" !in r.toString())
    }

    @Test fun nameIsBinaryAndRequiresUniqueValidAddressClaims(){
        val name="91 A2 60 24 11 03 00 FF"
        val second="92 A2 60 24 11 03 00 FF"
        val known="03 $name"
        val other="FD $second"
        val group=checkNotNull(CdpJ1939Identity.group(60928,"$known&$other",setOf(3)))
        check(group.bySource.keys==setOf(3) && group.outsideDm1.keys==setOf(253))
        check(group.bySource[3]==group.outsideDm1[253] && name !in group.toString())
        val unclaimed=checkNotNull(CdpJ1939Identity.group(60928,"FE $name&FE $second",setOf(3)))
        check(unclaimed.bySource.isEmpty() && unclaimed.outsideDm1.isEmpty())
        check("не удалось занять адрес × 2" in unclaimed.rows.single())
        for(raw in listOf("$known&03 $second","$known&FD $name","$known&FE $name",
            "FF $name","$known FF",known.dropLast(3),"03 00 00 00 00 00 00 00 00",
            "03 FF FF FF FF FF FF FF FF","03 91 A2 60 24 11 03 01 FF"))
            check(p.decode(60928,raw,setOf(3))==null)
    }

    @Test fun trailerAddressesOnlySuggestRolesForCompatibleRoadNames(){
        fun label(sa:Int,function:Int,industry:Int=1,system:Int=2):String{
            val payload=listOf(1,2,96,36,0,function,system shl 1,industry shl 4)
            return checkNotNull(p.decode(60928,wire(sa,payload),setOf(sa))).single()
        }
        for(number in 1..5){
            val base=208-8*number
            for((offset,function) in listOf(25,67,9,255,255,35,255,255).withIndex()){
                val info=label(base+offset,function)
                check("ориентировочно" in info && "прицеп №$number" in info)
            }
            check("ABS/EBS" in label(base+2,9))
        }
        for(info in listOf(label(202,0),label(202,9,industry=2),label(202,9,system=1),
            label(167,9),label(208,9)))check("ориентировочно" !in info)
    }

    @Test fun invalidNameNeverExposesAPrefixOrDropsEarlierDtcAndIdentity(){
        val privateValue="91 A2 60 24 11 03 00 FF"
        fun run(reply:String?,close:String="1"):CdpJ1939ReferenceReport {
            var started=false
            return CdpJ1939ReferenceSession.run({b,_->
                when(val cmd=b.decodeToString().trim()){
                    "*607"->if(started)close else "1"
                    "*65B_6E_250"->"2".also{started=true}
                    "*608V00_FE_CA","*608V00_FE_CB"->"03 00 FF 6E 00 03 02 FF FF"
                    p.request(64965)->wire(3,ascii("P42***GEAR*OEM*"))
                    p.request(65259),p.request(65242)->"#"
                    p.request(60928)->reply
                    else->error(cmd)
                }
            },activeDm1Only=true,includeStored=true,includeParameters=true,extra=p)
        }
        val route=CdpJ1939Route.CAN_6_14_250
        val bad=run("03 $privateValue&04 $privateValue")
        val row=identifiedNetworkRows(route,bad,true,true).single()
        check(row.listRead && row.codes.size==2 && "P42" in row.ecuIdentity.orEmpty())
        check("NAME" !in row.ecuIdentity.orEmpty() && "не подтверждены" in bad.additional.last())
        check(privateValue !in bad.toString() && bad.otherIdentities.isEmpty())
        val late=run(null,"03 $privateValue")
        check(late.failure=="EXTRA_NO_RESPONSE" && !late.closeConfirmed && privateValue !in late.toString())
        val interrupted=identifiedNetworkRows(route,late,true,false).single()
        check(!interrupted.complete && interrupted.codes.size==2 && "P42" in interrupted.ecuIdentity.orEmpty())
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
