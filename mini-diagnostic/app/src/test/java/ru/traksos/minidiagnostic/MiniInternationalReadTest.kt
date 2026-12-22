package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniInternationalReadTest {
    private fun truck(model:String="LT",year:Int=2019)=requireNotNull(MiniSelectedRead.truck(
        VehicleKind.TRUCK,TruckCatalog.candidates.single{it.maker=="International"},model,year,null))
    private fun choice(v:MiniSelectedRead)=requireNotNull(MiniInternationalRead.offer(v,false))

    @Test fun eachBuildCodeAgreesWithBothDocumentedNetworks(){
        val rows=listOf("","app/","mini-diagnostic/app/").map{java.io.File(it+"src/main/assets/mini-can-guide.tsv")}
            .first{it.isFile}.useLines{MiniCanGuide.parse(it)}
        val models=TruckCatalog.candidates.single{it.maker=="International"}.families
        val offers=models.mapNotNull{MiniInternationalRead.offer(truck(it),false)}
        assertEquals(10,offers.size)
        for(c in offers){
            val v=c.vehicle
            val guide=MiniCanGuide.group(rows,v.make,v.model,v.year)[MiniCanGuide.Section.UNDATED]!!
                .filter{it.diagnostic}
            assertEquals(2,guide.size)
            assertTrue(guide.all{it.variant.contains(c.feature)})
            assertEquals(mapOf("C/D" to "500","H/J" to "250"),guide.associate{it.pair to it.speed})
            assertTrue(MiniReadModels.routes(v).isEmpty())
            assertTrue(MiniAutoRead.resolve(v,null,emptyList()) is MiniAutoRead.Blocked)
            val read=requireNotNull(c.consume(v,true,true,true,false))
            assertEquals(listOf(CdpJ1939Route.CAN_6_14_500,CdpJ1939Route.CAN_3_11_250),read.routes.toList())
            assertTrue(c.events().all{it.matches(Regex("[A-Z0-9_]{1,64}"))})
            assertNull(c.consume(v,true,true,true,false))
        }
    }

    @Test fun noApprovalTransferOrImplicitFallback(){
        val v=truck()
        assertNull(MiniInternationalRead.offer(v,true))
        assertNull(MiniInternationalRead.offer(v.forSystem(TruckSystem.ENGINE),false))
        assertNull(MiniInternationalRead.offer(truck("9900i"),false))
        assertNull(MiniInternationalRead.offer(MiniSelectedRead.exact(AddressedVehicle.ACTROS_MP3_2013),false))
        for(current in listOf(null,truck("HX"),truck(year=2020),v.forSystem(TruckSystem.BRAKES))){
            assertNull(choice(v).consume(current,true,true,true,false))
        }
        for(mask in 0..15){
            if(mask==7)continue
            val c=choice(v)
            assertNull(c.consume(v,mask and 1!=0,mask and 2!=0,mask and 4!=0,mask and 8!=0))
            assertNull(c.consume(v,true,true,true,false))
        }
    }

    private class Port(val closeOk:Boolean):AutocomMetadataPort {
        var time=0L
        val sent=mutableListOf<String>()
        val rx=ArrayDeque<Byte>()
        override fun connected()=true
        override fun available()=rx.size
        override fun receive(maxBytes:Int)=ByteArray(minOf(maxBytes,rx.size,3)){rx.removeFirst()}
        override fun send(bytes:ByteArray){
            sent.add(bytes.toString(Charsets.US_ASCII))
            val response=listOf("*CDP+","*3201","*1","*2","*00 00 FF 6E 00 03 02",
                "*00 00 FF BE 00 04 01",if(closeOk)"*1" else "*!")[sent.lastIndex]
            (response+"\r").toByteArray().forEach{rx.add(it)}
        }
    }

    @Test fun bothBusesUseTheFixedReadSequenceAndKeepSeparateResults(){
        for(closeOk in listOf(true,false)){
            val v=truck()
            val plan=requireNotNull(choice(v).consume(v,true,true,true,false))
            val ports=mutableListOf<Port>()
            val report=CdpJ1939AutoScan.adaptive(plan.routes,{true}){route->
                val p=Port(closeOk)
                ports.add(p)
                CdpJ1939BenchDriver.run(p,{p.time},{p.time+=it},{true},activeDm1Only=true,
                    route=route,includeStored=true)
            }
            assertEquals(closeOk,report.complete)
            assertEquals(if(closeOk)2 else 1,ports.size)
            assertEquals(plan.routes.take(ports.size),report.entries.map{it.route})
            report.entries.forEachIndexed{i,entry->
                val reset=CdpJ1939Envelope.RESET_OR_CLOSE
                assertEquals(listOf("*20A","*201",reset,entry.route.initCommand,
                    CdpJ1939Envelope.request(CdpEmissionRead.DM1),CdpJ1939Envelope.request(CdpEmissionRead.DM2),
                    reset).map{it+"\r"},ports[i].sent)
                for((read,expected) in listOf(CdpEmissionRead.DM1 to 110,CdpEmissionRead.DM2 to 190)){
                    val data=entry.report.reference!!.results[read] as CdpJ1939Reply.Data
                    assertEquals(0,data.ecus.single().source)
                    assertEquals(expected,data.ecus.single().codes.single().spn)
                }
            }
        }
    }

    @Test fun confirmedPaccarReadsOnlyTheDocumentedPair(){
        for((model,year,rate) in listOf(Triple("579",2015,250),Triple("579",2017,500),
            Triple("367",2019,250),Triple("567",2020,500))){
            val v=requireNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,
                TruckCatalog.candidates.single{it.maker=="Peterbilt"},model,year,null))
            val plan=MiniNinePinRead.offer(v,false)!!.consume(v,true,true,true,false)!!
            val p=Port(true)
            val report=CdpJ1939AutoScan.adaptive(plan.routes,{true}){route->
                CdpJ1939BenchDriver.run(p,{p.time},{p.time+=it},{true},activeDm1Only=true,
                    route=route,includeStored=true)
            }
            assertTrue(report.complete)
            assertEquals(1,report.entries.size)
            assertEquals(listOf("*20A","*201","*607","*65B_6E_"+rate,
                CdpJ1939Envelope.request(CdpEmissionRead.DM1),CdpJ1939Envelope.request(CdpEmissionRead.DM2),
                "*607").map{it+"\r"},p.sent)
        }
    }
}
