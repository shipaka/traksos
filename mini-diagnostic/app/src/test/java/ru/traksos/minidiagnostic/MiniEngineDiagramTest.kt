package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniEngineDiagramTest {
    private val index get()=MiniEngineDiagram.index
    private fun plans(make:String,model:String,year:Int) =
        index.entries.singleOrNull { it.key.maker==make }?.value
            ?.singleOrNull { it.group.title==model }?.plans?.get(year).orEmpty()

    @Test fun mergedMenuKeepsExactSingleStepsAndRechecksPermissions() {
        assertEquals(63,index.size)
        val all=index.values.flatten()
        assertEquals(933,all.size)
        assertEquals(4227,all.sumOf { it.plans.size })
        assertEquals(7606,all.sumOf { it.plans.values.sumOf { list->list.size } })
        for ((make,groups) in index) {
            assertEquals(groups.size,groups.distinctBy { it.group.id }.size)
            for (g in groups) for ((year,options) in g.plans) {
                val model=g.group.exactModels.single()
                assertEquals(options.size,options.distinctBy { it.modelLabel }.size)
                assertEquals(MiniVerifiedNetworkChoice.index.entries.singleOrNull { it.key.maker==make.maker }
                    ?.value?.singleOrNull { it.group.title==model }?.plans?.get(year).orEmpty(),
                    options.filter { it.diagram!=null })
                for (p in options) {
                    assertTrue(p.requiresMaster)
                    assertTrue(p.blocks().isEmpty())
                    assertNull(p.standaloneChassis())
                    assertNull(p.scaniaSeven())
                    assertFalse(p.copy(pgrSeven=true).current())
                    assertFalse(p.copy(chassisOnly=true).current())
                    assertFalse(p.permitted(false))
                    assertTrue(p.permitted(true))
                    assertTrue(p.extra.isEmpty())
                    assertEquals(1,p.steps(true).size)
                    val d=p.engineDiagram ?: continue
                    assertEquals(make.maker,d.vehicle.make)
                    assertEquals(model,d.vehicle.model)
                    assertEquals(year,d.vehicle.year)
                    assertEquals(d.vehicle,p.truck)
                    assertNull(p.diagram)
                    assertNull(MiniDriverPlan.forTruck(d.vehicle))
                    assertNull(MiniObdVehicle.offer(d.vehicle))
                    assertFalse(MiniProtocolSearch.paired(p))
                    assertEquals(listOf(d.step),p.steps(true))
                    assertEquals(d.profile.events(),d.events(p,d.step))
                    assertTrue("6/L14" in p.requirement && "ISO 15031-5" in p.requirement)
                    assertTrue(MiniEngineDiagram.choices(d.vehicle.forSystem(TruckSystem.BRAKES)).isEmpty())
                    assertFalse(p.copy(engineDiagram=null).current())
                    assertFalse(p.copy(extra=p.primary).current())
                    assertFalse(p.copy(truck=d.vehicle.forSystem(TruckSystem.ENGINE)).current())
                    assertFalse(p.copy(engineDiagram=d.copy(equipment="")).current())
                    assertThrows(IllegalArgumentException::class.java) {
                        d.events(p,MiniDriverStep.Engine(MiniObdVehicle.ACTROS))
                    }
                }
            }
        }
        assertFalse(miniDriverIndex.values.flatten().any { group ->
            group.plans.values.flatten().any { it.requiresMaster }
        })
    }

    @Test fun samePinsOnEurocargoAreAlternativesNeverARetry() {
        val options=plans("IVECO","Eurocargo",2008)
        assertEquals(2,options.size)
        val eobd=options.single { it.engineDiagram!=null }
        val channel=requireNotNull(eobd.engineDiagram).profile
        assertTrue(channel.acceptsChannel("11-250"))
        assertTrue(channel.acceptsChannel("29-250"))
        assertFalse(channel.acceptsChannel("11-500"))
        assertFalse(channel.acceptsChannel("29-500"))
        assertFalse(channel.acceptsChannel("J1939"))
        val sae=options.single { it.diagram!=null }
        assertEquals(CdpJ1939Route.CAN_6_14_250,requireNotNull(sae.diagram).route)
        assertFalse(sae.copy(engineDiagram=eobd.engineDiagram).current())
        assertFalse(eobd.copy(primary=sae.primary).current())
        assertTrue(plans("IVECO","Eurocargo",2003).isEmpty())
        assertTrue(plans("IVECO","Eurotrakker",2008).isEmpty())
        assertTrue(plans("IVECO","Stralis",2015).single().engineDiagram==null)
    }

    @Test fun doNotBorrowNamesEnginesOrGenerations() {
        assertEquals(3,plans("КамАЗ","43118",2014).size)
        assertTrue(plans("КамАЗ","5490 NEO дизель",2018).single().requirement.contains("5490-024-87"))
        assertTrue(plans("КамАЗ","54901",2019).isEmpty())
        assertTrue(plans("КамАЗ","К5",2023).isEmpty())
        assertTrue(plans("MAN","TGA",2003).isEmpty())
        assertTrue(plans("MAN","TGS",2011).single().requirement.contains("X200"))
        assertTrue(plans("MAN","TGS",2020).isEmpty())
        assertTrue(plans("Mercedes-Benz","Atego 3",2014).isEmpty())
        assertTrue(plans("Mercedes-Benz","Atego 2",2011).single().requirement.contains("X13"))
        assertTrue(plans("Kenworth","T600",2006).single().requirement.contains("C/D"))
        assertTrue(plans("International","7400",2008).isEmpty())
    }

    @Test fun chinaSixIsRestrictedToNamedDieselsWithIndependentProof() {
        val rows=index.values.flatten().filter { g -> g.plans.values.flatten().any {
            it.diagram?.scope?.startsWith("CN6_")==true
        }}
        assertEquals(38,rows.size)
        for(g in rows) for((year,options) in g.plans) {
            assertTrue(year in 2021..2026)
            assertEquals(listOf(250,500),options.map { requireNotNull(it.diagram).route.kbps })
            assertTrue(options.all { "GB 17691" in it.requirement && "J1939-73" in it.requirement &&
                "WWH-OBD" in it.requirement && it.engineDiagram==null })
        }
        assertTrue(plans("FAW","J6",2023).isEmpty())
        assertTrue(plans("FAW","J6P",2020).isEmpty())
        assertTrue(plans("SITRAK","C9H",2023).all { "MC13H.57-61" in it.requirement })
        assertTrue(plans("SITRAK","C7H",2023).isEmpty())
        assertTrue(plans("HOWO","NX",2024).isEmpty())
        assertTrue(plans("JAC","K5",2024).all { "YCK08350-60" in it.requirement })
    }

    @Test fun ecbReplayStopsBeforeListsOnWrongRateOrNoPidResponse() {
        val p=plans("IVECO","Eurocargo",2008).single { it.engineDiagram!=null }
        val vehicle=requireNotNull(p.engineDiagram).profile
        val sent=mutableListOf<String>()
        fun simulate(channel:String,mask:String):MiniBenchResult {
            sent.clear()
            return MiniObdCan.read(vehicle,{ cmd,_ ->
                sent.add(cmd)
                when(cmd) {
                    "*650","*607" -> "*1"
                    "*203" -> "*0 2447"
                    "*652_9_8" -> "*ISO 15765-4 (CAN "+channel+")"
                    "*608 02 01 00" -> mask
                    "*608 01 03" -> "*01 43 01 06 50"
                    "*608 01 07" -> "*01 47 01 20 4D"
                    "*608 02 09 00" -> "*01 49 00 00 00 00 00"
                    else -> throw AssertionError(cmd)
                }
            },identify=true)
        }
        val ok="*01 41 00 40 00 00 00"
        assertTrue(simulate("29-500",ok).blocks.isEmpty())
        assertEquals(listOf("*650","*652_9_8","*607","*203"),sent)
        assertTrue(simulate("29-250","*FF").blocks.isEmpty())
        assertFalse("*608 01 03" in sent)
        val block=simulate("29-250",ok).blocks.single()
        assertTrue(block.complete)
        assertEquals(listOf("P0650","P204D"),block.codes.map { it.substringBefore('\n') })
        assertEquals(listOf("*650","*652_9_8","*608 02 01 00","*608 01 03","*608 01 07",
            "*608 02 09 00","*607","*203"),sent)
    }

    @Test fun californiaObdRequiresTheRightMarketYearAnd500Kbps() {
        val selected=index.values.flatten().flatMap{it.plans.values.flatten()}
            .filter{it.engineDiagram?.profile==MiniObdVehicle.DIAGRAM_500}
        val (sprinter,other)=selected.partition{it.truck?.make=="Mercedes-Benz"}
        assertEquals(mapOf(2007 to 3,2012 to 9,2017 to 1),sprinter.groupingBy{it.truck!!.year}.eachCount())
        assertTrue(sprinter.all{"W906" in it.requirement && "D-CAN" in it.requirement})
        val (toyota,rest)=other.partition{it.truck?.make=="Toyota" && it.truck?.model in setOf("Hilux","Hiace")}
        assertEquals(10,toyota.size)
        assertTrue(toyota.all{"DLC3" in it.requirement && "Euro-OBD" in it.requirement})
        val (l5d,remaining)=rest.partition{"L5D" in it.requirement}
        assertEquals(3,l5d.size)
        assertTrue(l5d.all{it.truck?.year==2023 && "§1971.1(h)" in it.requirement && "500 кбит/с" in it.requirement})
        val (heavy,restLight)=remaining.partition { it.truck?.make in setOf("Ford","International") && "§1971.1(h)" in it.requirement }
        assertEquals(setOf("F-450","F550","F-600","E-450","CV"),heavy.map{it.truck!!.model}.toSet())
        assertEquals(5,heavy.size)
        assertTrue(heavy.all{"500 кбит/с" in it.requirement && "J1979" in it.requirement && !it.permitted(false)})
        val (hino,light)=restLight.partition{it.truck?.make=="Hino"}
        assertEquals(listOf(2014,2015,2018),hino.map{it.truck!!.year}.sorted())
        assertTrue(hino.all { "§1971.1(h)" in it.requirement && "500 кбит/с" in it.requirement &&
            "J05E-TP" in it.requirement && it.requiresMaster && it.extra.isEmpty() })
        assertEquals(50,light.size)
        for(p in light){
            assertTrue("§1968.2" in p.requirement && "500 кбит/с" in p.requirement)
            assertFalse(p.permitted(false))
            assertNull(p.diagram)
            assertTrue(p.extra.isEmpty())
        }
        assertTrue(plans("Ford","F-350",2013).isEmpty())
        assertTrue(plans("Ford","F-450",2014).isEmpty())
        assertTrue(plans("Ford","Ranger",2014).isEmpty())
        assertTrue(plans("GMC","Sierra",2014).single().requirement.contains("K15"))
        val vehicle=requireNotNull(plans("Ford","F-350",2014).single().engineDiagram).profile
        val sent=mutableListOf<String>()
        fun simulate(channel:String,mask:String="*01 41 00 40 00 00 00",pending:String="*01 47 00"):MiniBenchResult {
            sent.clear()
            return MiniObdCan.read(vehicle,{ cmd,_ ->
                sent.add(cmd)
                when(cmd) {
                    "*650","*607" -> "*1"
                    "*203" -> "*0 2447"
                    "*652_9_8" -> "*ISO 15765-4 (CAN "+channel+")"
                    "*608 02 01 00" -> mask
                    "*608 01 03" -> "*01 43 01 06 50"
                    "*608 01 07" -> pending
                    else -> throw AssertionError(cmd)
                }
            })
        }
        for(rate in listOf("11-250","29-250")){
            assertTrue(simulate(rate).blocks.isEmpty())
            assertEquals(listOf("*650","*652_9_8","*607","*203"),sent)
        }
        assertTrue(simulate("11-500","*FF").blocks.isEmpty())
        assertFalse("*608 01 03" in sent)
        val partial=simulate("11-500",pending="*FF").blocks.single()
        assertFalse(partial.complete)
        assertTrue(partial.codes.single().startsWith("P0650"))
        for(rate in listOf("11-500","29-500")){
            val block=simulate(rate).blocks.single()
            assertTrue(block.complete)
            assertTrue(block.codes.single().startsWith("P0650"))
            assertEquals(listOf("*650","*652_9_8","*608 02 01 00","*608 01 03","*608 01 07","*607","*203"),sent)
        }
    }
}
