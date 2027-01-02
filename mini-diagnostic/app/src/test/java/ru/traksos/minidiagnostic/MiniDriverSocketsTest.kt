package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniDriverSocketsTest {
    private val low=CdpJ1939Route.CAN_6_14_250
    private val high=CdpJ1939Route.CAN_6_14_500
    private val kamaz="43114 · Bosch MS6.1"

    private fun plans(make:String,model:String,year:Int)=MiniRouteCatalog.models
        .single{it.make==make && it.model==model}.editions.single{it.year==year}.plans
    private fun sockets(make:String)=MiniDriverSockets.index.entries.single{it.key.maker==make}
        .value.filter{it.group.id.startsWith("socket/")}
    private fun network(p:MiniDriverPlan)=p.steps(true).single() as MiniDriverStep.Network

    @Test fun exactExportVariantsShareOnlyThePermittedReaderWithWorkshop(){
        fun checkPair(make:String,model:String,year:Int,expected:String):MiniDriverPlan {
            val both=plans(make,model,year)
            val auto=both.single{it.socket!=null && !it.requiresMaster}
            val master=both.single{it.diagram!=null || it.engineDiagram!=null}
            assertTrue(auto.permitted(false) && master.permitted(true) && !master.permitted(false))
            assertEquals(master.primary,auto.primary)
            assertTrue(MiniDiagnosticSources.forYear(make,model,year).any{it.kind==MiniDiagnosticSources.Kind.WIRING})
            val prompt=MiniProtocolGuide.cable(auto)
            assertTrue(prompt,expected in prompt)
            assertFalse(prompt,Regex("J1939|J1979|ISO 15765|кбит|UDS").containsMatchIn(prompt))
            return auto
        }
        for((name,year) in mapOf("K108" to 2009,"K200" to 2011,"T408" to 2008,"T608" to 2008,
            "T658" to 2009,"T908" to 2009,"T359" to 2014,"T403" to 2015,"T409" to 2014,
            "T609" to 2015,"T659" to 2014,"T909" to 2015,"C509" to 2014)){
            val p=checkPair("Kenworth",name,year,"C с 6, D с 14")
            assertEquals(low,network(p).route)
            assertTrue(network(p).scope.startsWith("TYPE1_AU_"))
            assertTrue(plans("Kenworth",name,2017).none{it.socket!=null})
        }
        for(name in listOf("FRR","FTR","FTS","FVR","FVM","FVZ")){
            val p=checkPair("Isuzu",name,2009,name+"34")
            assertEquals(MiniDriverStep.Engine(MiniObdVehicle.OTHER),p.primary.single())
            assertTrue("FU23" in p.requirement && "58H/78L" in p.requirement)
            assertTrue(plans("Isuzu",name,2010).none{it.socket!=null})
        }
        for(y in listOf(2014,2015,2018)){
            val p=checkPair("Hino","300",y,"J05E-TP")
            assertEquals(MiniDriverStep.Engine(MiniObdVehicle.DIAGRAM_500),p.primary.single())
        }
        for(y in listOf(2013,2016,2017,2019))assertTrue(plans("Hino","300",y).none{it.socket!=null})
        assertTrue(plans("Hino","300 816",2018).none{it.socket!=null})
    }

    @Test fun fixedLineKeepsItsCableAndTheOriginalMasterChoice(){
        val all=plans("Avia","D100",2009)
        val master=all.single{it.diagram?.scope=="AVIA_ISB_E4"}
        val p=all.single{it.socket!=null}
        assertTrue(master.requiresMaster && master.permitted(true) && !master.permitted(false))
        assertEquals(listOf(p),MiniDriverSockets.project(listOf(master)))
        assertTrue(MiniDriverSockets.project(listOf(p)).isEmpty())
        assertEquals(MiniDriverSockets.Mode.NETWORK,p.socket?.mode)
        assertEquals(master.primary,p.primary)
        assertEquals(low,network(p).route)
        assertTrue("Type I" in MiniDriverRanges.choiceLabel(p))
        val tags=MiniFieldNetwork.events(p,network(p))
        assertTrue("DRIVER_NETWORK_AVIA_ISB_E4" in tags)
        assertTrue("SELECTED_SAE_LINE_CAN_6_14_250" in tags)
        assertFalse("J1939_DIAGRAM_CONFIRMED" in tags)
        val commands=MiniReadCommands.routes(network(p)).single().commands
        assertEquals(listOf(low.initCommand,CdpJ1939Envelope.request(CdpEmissionRead.DM1),
            CdpJ1939Envelope.request(CdpEmissionRead.DM2)),commands)
    }

    @Test fun twoMatchingMasterRatesYieldOneDiscoveryWithoutGuessingTheRate(){
        val all=plans("КамАЗ",kamaz,2010)
        val masters=all.filter{it.diagram!=null}
        assertEquals(setOf(low,high),masters.map{it.diagram?.route}.toSet())
        assertTrue(masters.all{it.permitted(true) && !it.permitted(false)})
        val p=all.single{it.socket!=null}
        assertEquals(listOf(p),MiniDriverSockets.project(masters.reversed()))
        assertTrue(p.discoversNetwork)
        assertTrue("740.65-240" in p.requirement && "MS6.1" in p.requirement)
        val step=network(p)
        assertEquals(MiniDriverSockets.SEARCH_SCOPE+"KAMAZ_740_MS61",step.scope)
        val tags=MiniFieldNetwork.events(p,step)
        assertTrue("DRIVER_EOBD_614" in tags && "DRIVER_KAMAZ_740_MS61" in tags)
        assertFalse(tags.any{it.startsWith("SELECTED_SAE_LINE_") || it=="J1939_DIAGRAM_CONFIRMED"})
        val route=MiniReadCommands.routes(step).single()
        assertEquals(listOf(CdpJ1939Eobd.VERSION,CdpJ1939Eobd.STATUS,CdpJ1939Eobd.PREPARE,
            CdpJ1939Eobd.SEARCH),route.commands)
        assertTrue(CdpJ1939Envelope.request(CdpEmissionRead.DM1) in route.conditional.single())
        assertFalse(route.conditional.any{CdpJ1939Envelope.request(CdpEmissionRead.DM2) in it})
    }

    @Test fun neitherAnUnrelatedPairNorAnUnsupportedCableCreatesDiscovery(){
        val rows=plans("КамАЗ",kamaz,2010).filter{it.diagram!=null}
        val a=rows.single{it.diagram?.route==low}
        val b=rows.single{it.diagram?.route==high}
        val other=plans("КамАЗ",kamaz,2011).single{it.diagram?.route==high}
        for(input in listOf(listOf(a),listOf(b),listOf(a,a),listOf(a,other),listOf(a,b.copy(
            diagram=requireNotNull(b.diagram).copy(check="Другая проводка"))))){
            assertTrue(MiniDriverSockets.project(input).isEmpty())
        }
        val fixed=plans("Avia","D100",2009).single{it.diagram!=null}
        for(line in CdpJ1939Route.entries.filter{it.pins!="6/14"}){
            val wrong=requireNotNull(fixed.diagram).copy(route=line)
            assertTrue(MiniDriverSockets.project(listOf(MiniDriverPlan.byDiagram(wrong))).isEmpty())
        }
        for(all in listOf(plans("BMC","Tughra",2020),plans("Dongfeng","DFL",2020),
            plans("Scania","G",2011))){
            assertTrue(all.any{it.diagram!=null})
            assertTrue(all.none{it.socket!=null})
        }
    }

    @Test fun changedVehicleSocketOrStepCannotBeRunOrJournalled(){
        for(p in listOf(plans("КамАЗ",kamaz,2010),plans("Avia","D100",2009)).map{rows->rows.single{it.socket!=null}}){
            val v=requireNotNull(p.truck)
            val s=requireNotNull(p.socket)
            val step=network(p)
            val changed=listOf(p.copy(socket=s.copy(title=s.title+"!")),p.copy(requirement=""),
                p.copy(truck=v.copy(model=v.model+" ")),p.copy(truck=v.copy(make="Volvo")),
                p.copy(truck=v.copy(year=2016)),p.copy(truck=v.forSystem(TruckSystem.BRAKES)),
                p.copy(extra=listOf(step)),p.copy(primary=listOf(MiniDriverStep.Scania)))
            for(fake in changed){
                assertFalse(fake.current())
                assertFalse(fake.permitted(false) || fake.permitted(true))
                assertThrows(IllegalArgumentException::class.java){MiniFieldNetwork.events(fake,step)}
            }
            val substitutions=CdpJ1939Route.entries.filter{it!=step.route}.map{step.copy(route=it)}+
                step.copy(scope=step.scope+"_OTHER")
            for(bad in substitutions){
                val forged=p.copy(primary=listOf(bad))
                assertFalse(forged.permitted(true))
                assertThrows(IllegalArgumentException::class.java){MiniFieldNetwork.events(p,bad)}
                assertThrows(IllegalArgumentException::class.java){MiniFieldNetwork.events(forged,bad)}
            }
        }
    }

    @Test fun changedGenerationSplitsYearsAndExactScaniaSearchStaysInsideItsBadge(){
        val star=MiniDriverRanges.visible(sockets("Western Star"),"4700").filter{it.series.title=="4700"}
        assertEquals(listOf(2016..2022,2012..2015),star.map{it.years})
        assertEquals(listOf(high,low),star.map{network(it.plans.single()).route})
        val newer=star.first().plans.single()
        val v=requireNotNull(newer.truck)
        for(years in listOf(2012..2022,2017..2022))
            assertFalse(newer.copy(truck=v.inSpan(years)).permitted(true))
        val tags=MiniFieldNetwork.events(newer,network(newer))
        assertTrue("SEL_RANGE_2016_2022" in tags)
        assertFalse(tags.any{it.startsWith("SEL_YEAR_")})
        val common=MiniDriverRanges.visible(sockets("Scania"),"").first{it.series.title.startsWith("G-серия")}
        assertEquals("G-серия",common.plans.single().truck?.model)
        val r=MiniDriverRanges.visible(sockets("Scania"),"R450").single()
        assertTrue(r.plans.single().truck?.model?.startsWith("R450 ")==true)
        assertTrue(r.years.last<=2024 && r.plans.single().current())
        assertTrue(MiniDriverRanges.visible(sockets("Scania"),"R450 2026").isEmpty())
        assertEquals("G540",MiniDriverRanges.visible(sockets("Scania"),"G540 2021").single().plans.single().truck?.model)
        val scania=MiniDriverRanges.visible(sockets("Scania"),"G540").single()
        assertEquals(2019..2024,scania.years)
        val p=scania.plans.single()
        assertEquals("G540",p.truck?.model)
        assertTrue(p.discoversNetwork && p.permitted(false))
        assertTrue("9742A" in p.requirement && "5→6" in p.requirement && "9→14" in p.requirement)
    }

    @Test fun engineAndLegacyProjectionsPreserveTheOriginalReadSteps(){
        val engine=plans("Chevrolet","1500",2014)
        val p=engine.single{it.socket?.mode==MiniDriverSockets.Mode.ENGINE}
        val original=engine.single{it.engineDiagram!=null}
        assertEquals(original.primary,p.primary)
        assertEquals(MiniDriverStep.Engine(MiniObdVehicle.DIAGRAM_500),p.primary.single())
        assertTrue(p.permitted(false) && !original.permitted(false))
        assertFalse(p.copy(primary=listOf(MiniDriverStep.Engine(MiniObdVehicle.DIAGRAM_250))).permitted(true))
        val fe=MiniDriverRanges.visible(sockets("Volvo"),"FE").single{it.series.title=="FE · J1708"}
        assertEquals(2006..2007,fe.years)
        val legacy=fe.plans.single()
        assertEquals(MiniDriverSockets.Mode.LEGACY,legacy.socket?.mode)
        for(y in fe.years){
            val master=plans("Volvo","FE",y).single{it.isVolvo && it.requiresMaster}
            assertEquals(master.primary,legacy.primary)
            assertFalse(master.permitted(false))
        }
        for(step in legacy.primary){
            val request=MiniVolvoBatch.request(legacy,step as MiniDriverStep.Volvo)
            assertTrue(request.route.legacy())
            assertFalse(request.direct || request.d4 || request.detail)
        }
        assertFalse(legacy.copy(primary=legacy.primary.drop(1)).permitted(true))
    }

    @Test fun fm12DisplayDoesNotInheritThePreviousYearsEngineOrBrakes(){
        val rows=MiniDriverRanges.visible(sockets("Volvo"),"FM12").filter{it.series.title=="FM12 · J1708"}
        assertEquals(listOf(2005..2005,2002..2002,2000..2000,1999..1999,1998..1998),rows.map{it.years})
        val display=rows.single{it.years==1999..1999}.plans.single()
        val earlier=rows.last().plans.single()
        assertTrue(display.permitted(false) && earlier.permitted(false))
        assertTrue("TSP135717" in display.requirement)
        val step=MiniDriverStep.Volvo("JAB")
        assertEquals(listOf(step),display.steps(true))
        assertEquals("*66F_AB",MiniVolvoBatch.request(display,step).route.open)
        assertTrue(step in earlier.primary && earlier.primary.size==9)
        assertFalse(display.copy(primary=earlier.primary).current())
        assertFalse(display.forSpan(1998..1999).current())
        for(other in listOf("J80","J88","SAB"))
            assertThrows(IllegalArgumentException::class.java){
                MiniVolvoBatch.request(display,MiniDriverStep.Volvo(other))
            }
    }

    @Test fun everyPublishedSocketIsReachableAndEveryVisibleWindowIsUsableByADriver(){
        val expected=MiniRouteCatalog.models.flatMap{it.active}.flatMap{it.plans}.filter{it.socket!=null}.toSet()
        val indexed=mutableSetOf<MiniDriverPlan>()
        assertTrue(expected.isNotEmpty())
        for((brand,groups) in MiniDriverSockets.index)for(g in groups.filter{it.group.id.startsWith("socket/")}){
            val rows=MiniDriverRanges.visible(listOf(g),"")
            assertEquals(g.plans.keys.sorted(),rows.flatMap{it.years}.sorted())
            for(p in g.exact.values.flatten()){
                assertEquals(brand.maker,p.truck?.make)
                assertTrue(p.title,p.permitted(false))
                indexed.add(p)
            }
            for(row in rows+g.badges.values.flatten()){
                assertTrue(row.label,row.plans.isNotEmpty())
                for(p in row.plans){
                    val v=requireNotNull(p.truck)
                    assertEquals(MiniConnectionYears.label(row.years),v.yearLabel)
                    val grouped=v.make=="Scania" && v.model+" · переходник Scania 16"==row.series.title
                    assertTrue(grouped || v.model in row.series.exactModels)
                    assertTrue(p.title,p.socket!=null && p.permitted(false))
                    assertTrue((p.isVolvo || p.blocks().isEmpty()) && p.standaloneChassis()==null)
                    for(y in row.years)assertTrue(row.label,g.exact.getValue(y).any{
                        (grouped || it.truck?.model==v.model) && it.socket==p.socket && MiniDriverRanges.path(it)==MiniDriverRanges.path(p)
                    })
                }
            }
        }
        assertEquals(expected,indexed)
    }
}
