package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniNinePinReadTest {
    private fun truck(make:String,model:String,year:Int)=requireNotNull(MiniSelectedRead.truck(
        VehicleKind.TRUCK,TruckCatalog.candidates.single{it.maker==make},model,year,null))
    private fun offer(v:MiniSelectedRead)=requireNotNull(MiniNinePinRead.offer(v,false))
    private val dual=listOf("Kenworth" to "T680","Kenworth" to "T880","Peterbilt" to "579")
    private val legacy=listOf("Kenworth" to "T800","Peterbilt" to "367")
    private val newer="Peterbilt" to "567"

    @Test fun narrowCrossCheckAgainstModelYearAndConnectorEvidence(){
        val rows=listOf("","app/","mini-diagnostic/app/").map{java.io.File(it+"src/main/assets/mini-can-guide.tsv")}
            .first{it.isFile}.useLines{MiniCanGuide.parse(it)}
        for(key in dual+legacy+listOf(newer)){
            val (make,model)=key
            for(year in 2012..2026){
                val v=truck(make,model,year)
                if(year<2017 && !(key in dual && year in 2014..2016)){
                    assertNull(MiniNinePinRead.offer(v,false))
                    continue
                }
                val choice=offer(v)
                val pair=if(key in legacy)"F/G" else "C/D"
                val rate=if(key in legacy || year<2017)250 else 500
                val matching=rows.single{it.make==make && it.model==model && it.diagnostic && it.pair==pair &&
                    year >= (it.start ?: 0) && year <= (it.end ?: 9999)}
                assertEquals(rate.toString(),matching.speed)
                assertTrue(choice.cableCheck.contains(pair))
                assertFalse(choice.cableCheck.contains("H/J"))
                assertEquals(1,choice.lineCount)
                assertTrue(MiniAutoRead.resolve(v,null,emptyList()) is MiniAutoRead.Blocked)
                val route=requireNotNull(choice.consume(v,true,true,true,false)).routes.single()
                assertEquals("6/14",route.pins)
                assertEquals(rate,route.kbps)
                assertTrue(choice.events().all{it.matches(Regex("[A-Z0-9_]{1,64}"))})
                assertNull(choice.consume(v,true,true,true,false))
            }
        }
    }

    @Test fun transitionYearRequiresTypeOneAndCableForEveryAttempt(){
        for((make,model) in dual){
            val v=truck(make,model,2016)
            assertTrue(offer(v).vehicleCheck.contains("Чёрная колодка Type I"))
            assertNull(offer(v).consume(v,true,false,true,false))
            assertNull(offer(v).consume(v,true,true,false,false))
            assertNull(offer(v).consume(truck(make,model,2017),true,true,true,false))
            assertNull(MiniNinePinRead.offer(v,true))
            val c=offer(v)
            assertEquals(listOf(CdpJ1939Route.CAN_6_14_250),
                requireNotNull(c.consume(v,true,true,true,false)).routes.toList())
            assertNull(c.consume(v,true,true,true,false))
        }
    }

    @Test fun cascadiaRequiresExplicitArchitectureAndOneBus(){
        val v=truck("Freightliner","Cascadia",2015)
        assertNull(MiniNinePinRead.offer(v,false))
        assertFalse(MiniNinePinRead.canSpecifyBus(truck("Freightliner","Columbia",2015),false))
        assertFalse(MiniNinePinRead.canSpecifyBus(v.forSystem(TruckSystem.BRAKES),false))
        for(bus in MiniNinePinRead.CascadiaBus.entries){
            fun choice()=requireNotNull(MiniNinePinRead.cascadia(v,false,bus))
            assertNull(MiniNinePinRead.cascadia(v,true,bus))
            assertNull(choice().consume(v,true,false,true,false))
            assertNull(choice().consume(v,true,true,false,false))
            assertNull(choice().consume(truck("Freightliner","Columbia",2015),true,true,true,false))
            val c=choice()
            val one=requireNotNull(c.consume(v,true,true,true,false)).routes.single()
            assertEquals("6/14",one.pins)
            assertEquals(if(bus==MiniNinePinRead.CascadiaBus.OPEN)250 else 500,one.kbps)
            assertNull(c.consume(v,true,true,true,false))
        }
    }

    @Test fun verifiedNetworkIsSingleUseAndNeverOverridesExactVehicles(){
        for((make,model) in dual){
            val v=truck(make,model,2019)
            val a=requireNotNull(MiniNinePinRead.secondary(v,false))
            assertTrue(a.cableCheck.contains("F/G"))
            assertNull(MiniNinePinRead.secondary(v,true))
            assertNull(MiniNinePinRead.secondary(truck(make,model,2016),false))
            assertEquals(250,a.consume(v,true,true,true,false)!!.routes.single().kbps)
            assertNull(a.consume(v,true,true,true,false))
        }
        val line=CdpJ1939Route.CAN_6_14_250
        val v=truck("MAN","TGX",2018)
        val a=requireNotNull(MiniNinePinRead.once(v,false,line))
        assertNull(a.consume(v,true,true,false,false))
        assertNull(a.consume(v,true,true,true,false))
        assertNull(MiniNinePinRead.once(v,true,line))
        assertNull(MiniNinePinRead.once(truck("Mercedes-Benz","Actros MP3",2013),false,line))
    }

    @Test fun staleOrIncompleteChecksNeverFallThrough(){
        val v=truck("Kenworth","T680",2020)
        assertNull(MiniNinePinRead.offer(v,true))
        assertNull(MiniNinePinRead.offer(v.forSystem(TruckSystem.ENGINE),false))
        assertNull(MiniNinePinRead.offer(truck("Kenworth","T600",2020),false))
        assertNull(MiniNinePinRead.offer(truck("Peterbilt","359",2020),false))
        assertNull(MiniNinePinRead.offer(truck("Volvo","VN",2020),false))
        assertNull(offer(v).consume(truck("Kenworth","T680",2015),true,true,true,false))
        assertNull(offer(v).consume(truck("Peterbilt","579",2020),true,true,true,false))
        for(mask in 0..15){
            if(mask==7)continue
            val c=offer(v)
            assertNull(c.consume(v,mask and 1!=0,mask and 2!=0,mask and 4!=0,mask and 8!=0))
            assertNull(c.consume(v,true,true,true,false))
        }
        val lt=truck("International","LT",2019)
        assertEquals(listOf(CdpJ1939Route.CAN_6_14_500,CdpJ1939Route.CAN_3_11_250),
            offer(lt).consume(lt,true,true,true,false)!!.routes.toList())
    }

    @Test fun genericConnectionPickerSendsSelectedRouteOnly(){
        val v=truck("MAN","TGX",2018)
        val lines=MiniNinePinRead.availableLines(v,false)
        assertEquals(4,lines.size)
        assertTrue(MiniNinePinRead.availableLines(v,true).isEmpty())
        assertTrue(MiniNinePinRead.availableLines(truck("Mercedes-Benz","Actros MP3",2013),false).isEmpty())
        for(line in lines){
            val option=requireNotNull(MiniNinePinRead.once(v,false,line))
            assertEquals(setOf(line),option.consume(v,true,true,true,false)!!.routes)
            assertNull(option.consume(v,true,true,true,false))
        }
    }

    @Test fun multipleNetworksUseOnlyExplicitPairsAndExpireTogether(){
        val a=CdpJ1939Route.CAN_6_14_500
        val b=CdpJ1939Route.CAN_3_11_250
        val v=truck("MAN","TGX",2018)
        val lines=mutableListOf(b,a)
        val plan=requireNotNull(MiniNinePinRead.verifiedLines(v,false,lines))
        lines.clear()
        assertEquals(listOf("J1939_ONCE_"+b.name,"J1939_ONCE_"+a.name),plan.events())
        assertEquals(listOf(b,a),plan.consume(v,true,true,true,false)!!.routes.toList())
        assertNull(plan.consume(v,true,true,true,false))
        assertNull(MiniNinePinRead.verifiedLines(v,false,listOf(a,a)))
        assertNull(MiniNinePinRead.verifiedLines(v,false,listOf(a,CdpJ1939Route.CAN_6_14_250)))
        assertNull(MiniNinePinRead.verifiedLines(v,false,emptyList()))
        assertNull(MiniNinePinRead.verifiedLines(v,true,listOf(a,b)))
        assertNull(MiniNinePinRead.verifiedLines(v.forSystem(TruckSystem.BRAKES),false,listOf(a,b)))
        val stale=requireNotNull(MiniNinePinRead.verifiedLines(v,false,listOf(a,b)))
        assertNull(stale.consume(truck("MAN","TGX",2019),true,true,true,false))
        assertNull(stale.consume(v,true,true,true,false))
    }

    @Test fun additionalEquipmentUsesOnlyDocumentedOrExplicitlyConfirmedLines(){
        val gaz=truck("ГАЗ","ГАЗель NEXT",2019)
        val ural=truck("Урал","4320М",2020)
        for(v in listOf(gaz,ural)){
            assertTrue(MiniAdditionalJ1939.requiresConfirmedDirect(v))
            assertEquals(listOf(CdpJ1939Route.CAN_6_14_250,CdpJ1939Route.CAN_6_14_500),MiniNinePinRead.availableLines(v,false))
            assertNull(MiniNinePinRead.once(v,false,CdpJ1939Route.CAN_3_11_250))
            assertTrue(MiniAutoRead.resolve(v,null,emptyList()) is MiniAutoRead.Blocked)
            val choice=requireNotNull(MiniNinePinRead.once(v,false,CdpJ1939Route.CAN_6_14_250))
            assertNull(choice.consume(v,true,false,true,false))
        }
        val actualIsuzu=TruckCatalog.candidates.single{it.maker=="Isuzu"}
        assertEquals(listOf("NQR"),actualIsuzu.families.filter{it.equals("NQR",ignoreCase=true)})
        val isuzu=truck("Isuzu","NQR",2021)
        val choice=offer(isuzu)
        assertTrue(choice.vehicleCheck.contains("бензиновый"))
        assertEquals(setOf(CdpJ1939Route.CAN_6_14_500),choice.consume(isuzu,true,true,true,false)!!.routes)
        assertNull(MiniNinePinRead.offer(truck("Isuzu","NQR",2020),false))
        assertNull(MiniNinePinRead.offer(truck("Isuzu","F series",2021),false))
    }

    @Test fun allTruckFamiliesKeepTheSameNetworkRestrictions(){
        var checked=0
        for(make in TruckCatalog.candidates)for(model in make.families){
            val v=requireNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,make,model,2018,null))
            val allowed=MiniNinePinRead.availableLines(v,false)
            val batch=allowed.distinctBy{it.routeCode}
            if(batch.isEmpty())continue
            val choice=requireNotNull(MiniNinePinRead.verifiedLines(v,false,batch))
            assertEquals(batch,choice.consume(v,true,true,true,false)!!.routes.toList())
            assertFalse(batch.any{it.routeCode=="BC"})
            assertNull(MiniNinePinRead.verifiedLines(v.forSystem(TruckSystem.ENGINE),false,batch))
            checked++
        }
        assertTrue(checked>1900)
    }

    @Test fun onlyCompleteVerifiedNetworksAreSuggestedInOriginalOrder(){
        val v=truck("MAN","TGX",2018)
        val a=CdpJ1939Route.CAN_6_14_500
        val b=CdpJ1939Route.CAN_3_11_250
        val routes=linkedSetOf(b,a)
        val events=requireNotNull(MiniNinePinRead.verifiedLines(v,false,routes.toList())).events()
        fun row(r:CdpJ1939Route)=MiniScanBlock(r.name+"/0","EMS",emptyList(),true,
            networkSystem=TruckSystem.ENGINE,activeResult="0",storedResult="0")
        fun answer(vararg rows:MiniScanBlock)=MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,"",blocks=rows.toList())
        val ok=answer(row(a),row(b))
        val hint=v.networkSuggestion(routes,events,ok)
        assertEquals(listOf(b,a),hint)
        assertNull(requireNotNull(MiniNinePinRead.verifiedLines(v,false,hint)).consume(v,true,true,false,false))
        assertTrue(v.networkSuggestion(routes,emptyList(),ok).isEmpty())
        assertTrue(v.networkSuggestion(routes,events.reversed(),ok).isEmpty())
        assertTrue(v.networkSuggestion(routes,events,answer(row(a))).isEmpty())
        assertTrue(v.networkSuggestion(routes,events,answer(row(a),row(b).copy(complete=false))).isEmpty())
        assertTrue(v.networkSuggestion(routes,events,answer(row(a),row(b).copy(storedResult=null))).isEmpty())
        assertTrue(v.networkSuggestion(routes,events,answer(row(a),row(b).copy(id=b.name+"/255"))).isEmpty())
        assertTrue(v.networkSuggestion(routes,events,answer(row(a),row(b),row(CdpJ1939Route.CAN_6_14_250))).isEmpty())
        assertTrue(v.networkSuggestion(routes,events,MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,"",
            blocks=ok.blocks,transportIssue=true)).isEmpty())
        assertTrue(v.forSystem(TruckSystem.ENGINE).networkSuggestion(routes,events,ok).isEmpty())
    }
    @Test fun uralEquipmentUsesTheSameConfirmedNetworkInBothPickers(){
        val lines=listOf(CdpJ1939Route.CAN_6_14_250,CdpJ1939Route.CAN_6_14_500)
        val catalog=TruckCatalog.candidates.single{it.maker=="Урал"}
        for((model,engine) in mapOf("5557" to "ЯМЗ-53622-10","44202" to "ЯМЗ-53622-10",
            "43206" to "ЯМЗ-53622-10","55571" to "ЯМЗ-53642-10",
            "5557 Next" to "ЯМЗ-53623-10","44202 Next" to "ЯМЗ-53613-10")){
            assertTrue(model in catalog.families)
            assertFalse(MiniAdditionalJ1939.ural(truck("Урал",model,2015)))
            for(year in listOf(2016,2020,2026)){
                val v=truck("Урал",model,year)
                assertFalse(MiniAdditionalJ1939.ural(v.forSystem(TruckSystem.ENGINE)))
                assertEquals(MiniNetworkCoverage.CONFIRM,MiniNetworkCoverageIndex.status(v.make,model,year))
                val selected=requireNotNull(MiniSelectedSae.offer(v))
                assertTrue(selected.note.contains(engine))
                assertTrue(selected.note.contains(model.substringBefore(" ")+"-"))
                assertEquals(lines,selected.routes)
                assertEquals(lines,MiniNinePinRead.availableLines(v,false))
                assertFalse(selected.allows(lines,false,false))
                assertFalse(selected.allows(lines,true,false))
                assertNull(MiniNinePinRead.verifiedLines(v,false,lines))
                assertTrue(MiniAutoRead.resolve(v,null,emptyList()) is MiniAutoRead.Blocked)
                for(branch in listOf(MiniReadBranch.AUTO,MiniReadBranch.NETWORK)){
                    val wrong=CdpJ1939Route.CAN_3_11_250
                    assertTrue(branch.resolve(v,null,listOf(wrong),null,false) is MiniAutoRead.Blocked)
                    assertTrue(branch.resolve(v,null,lines,null,false) is MiniAutoRead.Blocked)
                    val plan=branch.resolve(v,null,listOf(lines.last()),wrong,false)
                    assertEquals(MiniAutoRead.Network(setOf(lines.last())),plan)
                }
                for(line in lines){
                    assertTrue(selected.allows(listOf(line),true,true))
                    val choice=requireNotNull(MiniNinePinRead.once(v,false,line))
                    assertTrue(choice.vehicleCheck.contains(engine))
                    assertNull(choice.consume(v,true,false,true,false))
                }
            }
        }
        assertFalse(MiniAdditionalJ1939.ural(truck("Урал","6370",2020)))
    }
}
