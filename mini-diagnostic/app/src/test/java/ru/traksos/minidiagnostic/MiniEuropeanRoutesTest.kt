package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniEuropeanRoutesTest {
    private val entries get()=MiniEuropeanRoutes.europeanApplications
    private fun vehicle(make:String,model:String,year:Int) = requireNotNull(
        MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,year,null))

    @Test fun exactEquipmentHasOneOrdinaryReadAndKeepsItsOwnSources() {
        assertEquals(96,entries.size)
        assertEquals(18,entries.map { it.make to it.model }.distinct().size)
        assertEquals(mapOf("DAF" to 30,"IVECO" to 21,"Mercedes-Benz" to 14,"MAN" to 28,"Tatra" to 3),
            entries.groupingBy { it.make }.eachCount())
        val menu=MiniRouteCatalog.models.associateBy { it.pick }
        for(a in entries) {
            val v=vehicle(a.make,a.model,a.year)
            val row=menu.getValue(MiniTruckPick(a.make,a.model))
            val p=row.editions.single { it.year==a.year }.plans.single { !it.requiresMaster }
            assertEquals(v,p.truck)
            assertTrue(p.title,p.permitted(false))
            val profile=if(a.make=="MAN") MiniObdVehicle.EU_HD_AUTO else MiniObdVehicle.EU_HD_250
            assertEquals(listOf(MiniDriverStep.Engine(profile)),p.steps(true))
            assertTrue(p.extra.isEmpty())
            assertTrue(p.requirement.contains("6/14"))
            if(a.make=="MAN"){
                assertTrue("HD-OBD X200 на 16 контактов" in p.requirement)
                assertTrue("250 или 500 кбит/с" in p.requirement)
            }else assertTrue("250 кбит/с" in p.requirement)
            assertTrue(p.blocks().isEmpty())
            assertFalse(p.copy(primary=listOf(MiniDriverStep.Engine(MiniObdVehicle.DIAGRAM_250))).current())
            assertNull(MiniSelectedSae.offer(v))
            val sources=MiniDiagnosticSources.forYear(v.make,v.model,v.year)
            assertTrue(v.label,sources.any { it.fact.contains("6 H") && it.fact.contains("14 L") })
            assertTrue(v.label,sources.any { it.url.contains("32005L0078") })
        }
    }

    @Test fun phoenixMatchesItsOwnA100AndOnlyTheEuroFiveDiesel() {
        val name="Phoenix · Евро-5 · PACCAR MX · A100"
        for(year in 2012..2014) {
            val v=vehicle("Tatra",name,year)
            val plan=requireNotNull(MiniDriverPlan.forTruck(v))
            assertEquals(listOf(MiniDriverStep.Engine(MiniObdVehicle.EU_HD_250)),plan.steps(true))
            assertTrue("DMCI" in plan.requirement && "VIC-3" in plan.requirement)
            val docs=MiniDiagnosticSources.forYear(v.make,name,year)
            assertTrue(docs.any { "tatra-phoenix-lkw" in it.url && "D358 B12" in it.fact && "D358 B06" in it.fact })
            assertTrue(docs.any { it.kind==MiniDiagnosticSources.Kind.UNITS && "tatratrucks.com" in it.url })
        }
        assertNull(MiniObdVehicle.offer(vehicle("DAF",name,2012)))
        assertNull(MiniObdVehicle.offer(vehicle("Tatra",name.replace("Евро-5","Евро-6"),2014)))
        assertNull(MiniObdVehicle.offer(vehicle("Tatra","Phoenix",2015)))
    }

    @Test fun extraEnginesPreserveManKeysAndNeverBorrowTheV8ForTgs() {
        val tga=vehicle("MAN","TGA · Евро-4/5 · D20 · HD-OBD X200",2006)
        val tgx=vehicle("MAN","TGX · Евро-4/5 · D20 или D26 · HD-OBD X200",2011)
        val tgs=vehicle("MAN","TGS · Евро-4/5 · D20 или D26 · HD-OBD X200",2011)
        for((v,engine) in listOf(tga to "D2676",tgx to "D2868")) {
            val plan=requireNotNull(MiniDriverPlan.forTruck(v))
            assertEquals(v,plan.truck)
            assertEquals(MiniObdVehicle.EU_HD_AUTO,MiniObdVehicle.offer(v))
            assertTrue(engine in plan.requirement)
            val display=requireNotNull(MiniEuropeanRoutes.displayLabel(v))
            assertTrue(engine in display)
            assertNull(MiniObdVehicle.offer(vehicle(v.make,display,v.year)))
            val docs=MiniDiagnosticSources.forYear(v.make,v.model,v.year)
            assertTrue(docs.any { "man.eu" in it.url && engine in it.fact })
            assertTrue(docs.any { "mann-filter.com" in it.url && engine in it.fact })
        }
        assertFalse("D2868" in requireNotNull(MiniDriverPlan.forTruck(tgs)).requirement)
        assertEquals(tgs.model,MiniEuropeanRoutes.displayLabel(tgs))
    }

    @Test fun aBareNameAnotherYearOrASystemCannotChooseTheseInstallations() {
        for((key,window) in entries.groupBy { it.make to it.model }) {
            val (make,model)=key
            val start=window.minOf { it.year }
            val end=window.maxOf { it.year }
            for(year in listOf(start-1,end+1)) {
                val v=vehicle(make,model,year)
                assertNull(MiniObdVehicle.offer(v))
                assertNull(MiniDriverPlan.forTruck(v))
                assertTrue(MiniDiagnosticSources.forYear(make,model,year).isEmpty())
            }
            val v=vehicle(make,model,start)
            assertNull(MiniObdVehicle.offer(v.forSystem(TruckSystem.BRAKES)))
            assertNull(MiniObdVehicle.offer(vehicle("Scania",model,start)))
            assertNull(MiniObdVehicle.offer(vehicle(make,model.substringBefore(" · "),start)))
            assertNull(MiniObdVehicle.offer(vehicle(make,model+" ",start)))
        }
        // Existing diagram choices remain inaccessible in ordinary mode.
        val bare=vehicle("IVECO","Eurocargo",2008)
        val original=MiniEngineDiagram.choices(bare).single()
        val manual=MiniDriverPlan.byEngineDiagram(original)
        assertTrue(manual.permitted(true))
        assertFalse(manual.permitted(false))
        assertNull(MiniDriverPlan.forTruck(bare))
    }

    @Test fun freightlinerChoosesOnlyByTheFactorySocketAndNeverRetriesTheOtherSpeed() {
        val make="Freightliner"
        val groups=miniDriverIndex.entries.single { it.key.maker==make }.value
        val low=CdpJ1939Route.CAN_6_14_250
        val high=CdpJ1939Route.CAN_6_14_500
        for(model in listOf("Business Class M2","108SD","114SD")) {
            val family=groups.single { it.group.title==model }
            assertEquals(2017..2020,family.ranges.single().years)
            assertEquals(2,family.ranges.single().plans.size)
            assertNull(MiniDriverPlan.forTruck(vehicle(make,model,2018)))
            for((colour,route) in listOf("чёрный" to low,"зелёный" to high)) {
                val label="$model · $colour разъём"
                val opposite=if(route==low)high else low
                for(year in 2017..2020) {
                    val v=vehicle(make,label,year)
                    val plan=family.plans.getValue(year).single { it.truck==v }
                    assertTrue(v.label,plan.permitted(false))
                    val step=plan.steps(true).single() as MiniDriverStep.Network
                    assertEquals(route,step.route)
                    assertTrue("SELECTED_SAE_"+step.scope in MiniFieldNetwork.events(plan,step))
                    assertEquals(listOf(route),requireNotNull(MiniSelectedSae.offer(v)).automaticRoutes())
                    assertEquals(MiniAutoRead.Network(setOf(route)),MiniAutoRead.networkPlan(v,listOf(route),null))
                    for(lines in listOf(emptyList(),listOf(opposite),listOf(route,opposite),listOf(route,route)))
                        assertTrue(MiniAutoRead.networkPlan(v,lines,null) is MiniAutoRead.Blocked)
                    val docs=MiniDiagnosticSources.forYear(make,label,year)
                    assertTrue(docs.any { "MC-10216931" in it.url })
                    assertTrue(docs.any { "C → 6" in it.fact && "D → 14" in it.fact })
                }
                for(v in listOf(vehicle(make,label,2016),vehicle(make,label,2021),
                    vehicle("Western Star",label,2019),vehicle(make,label+" ",2017),
                    vehicle(make,label,2020).forSystem(TruckSystem.BRAKES))) {
                    assertNull(v.label,MiniSelectedSae.offer(v))
                    assertNull(v.label,MiniDriverPlan.forTruck(v))
                    assertTrue(v.label,MiniAutoRead.networkPlan(v,listOf(route),null) is MiniAutoRead.Blocked)
                }
            }
        }
    }

    @Test fun detectionMustConfirmBothTheIsoChannelAndTheEcuBeforeReading() {
        val sent=mutableListOf<String>()
        fun simulate(channel:String,pid00:String="*01 41 00 D8 3A 00 11",
                     profile:MiniObdVehicle=MiniObdVehicle.EU_HD_250):MiniBenchResult {
            sent.clear()
            return MiniObdCan.read(profile,{cmd,_->
                sent.add(cmd)
                when(cmd) {
                    "*650","*607" -> "*1"
                    "*652_9_8" -> channel
                    "*608 02 01 00" -> pid00
                    "*608 01 03" -> "*01 43 01 06 50"
                    "*608 01 07" -> "*01 47 00"
                    "*203" -> "*0 2447"
                    else -> throw AssertionError(cmd)
                }
            })
        }
        for(width in listOf(11,29)) {
            val r=simulate("*ISO 15765-4 (CAN $width-250)")
            assertEquals(MiniBenchOutcome.SPP_CONNECTED,r.outcome)
            assertTrue(r.blocks.single().complete)
            assertTrue("P0650" in r.message)
            assertEquals(listOf("*650","*652_9_8","*608 02 01 00","*608 01 03","*608 01 07","*607","*203"),sent)
        }
        for(channel in listOf("*ISO 15765-4 (CAN 11-500)","*ISO 15765-4 (CAN 29-500)","*J1939","*FF")) {
            assertTrue(simulate(channel).blocks.isEmpty())
            assertEquals(listOf("*650","*652_9_8","*607","*203"),sent)
        }
        assertTrue(simulate("*ISO 15765-4 (CAN 29-250)","*01 41 00 00 00 00 00").blocks.isEmpty())
        assertEquals(listOf("*650","*652_9_8","*608 02 01 00","*607","*203"),sent)
        val man=MiniObdVehicle.EU_HD_AUTO
        for(width in listOf(11,29))for(rate in listOf(250,500)){
            val r=simulate("*ISO 15765-4 (CAN $width-$rate)",profile=man)
            assertTrue(r.blocks.single().complete)
        }
        for(channel in listOf("*ISO 15765-4 (CAN 29-125)","*J1939","*FF")){
            assertTrue(simulate(channel,profile=man).blocks.isEmpty())
            assertEquals(listOf("*650","*652_9_8","*607","*203"),sent)
        }
    }
}
