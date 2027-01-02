package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniCumminsApplicationsTest {
    private val catalog = MiniCumminsApplications
    private val engine = MiniEngineIdentity
    private val route = CdpJ1939Route.CAN_6_14_250
    private fun truck(label:String, year:Int, make:String="КамАЗ") =
        requireNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate(make,listOf(label)),label,year,null))
    private fun wire(sa:Int,value:String) = (listOf(sa)+value.map{it.code}).joinToString(" "){MiniKwpServices.hex(it)}

    @Test fun exactMenuReachesOnlyOneConfirmedNetwork() {
        val groups = miniDriverIndex.entries.single { it.key.maker=="КамАЗ" }.value
        assertEquals(36,catalog.variants.size)
        assertEquals(13,catalog.variants.map{it.model}.distinct().size)
        var windows=0
        for (f in catalog.variants) {
            val group = groups.single { f.label in it.group.exactModels }
            for (year in f.series.years) {
                val v = truck(f.label,year)
                val p = group.plans[year].orEmpty().single { it.truck==v }
                val offer = requireNotNull(MiniSelectedSae.offer(v))
                val network = MiniDriverStep.Network(route,offer.scope)
                assertEquals(f,catalog.find(v))
                assertTrue(p.current())
                assertEquals(listOf(network),p.steps(true))
                assertFalse(MiniProtocolSearch.paired(p))
                assertTrue(MiniSelectedSae.requiresDocumentConfirmation(v))
                assertTrue("C → 6" in p.requirement && "D → 14" in p.requirement && f.series.ecu in p.requirement)
                assertEquals(listOf(route),offer.routes)
                assertFalse(offer.allows(listOf(route),false,true))
                assertEquals(MiniAutoRead.Network(setOf(route)),MiniAutoRead.resolve(v,null,listOf(route)))
                val events = MiniFieldNetwork.events(p,network)
                assertTrue("SELECTED_SAE_LINE_CAN_6_14_250" in events && "SELECTED_SAE_"+offer.scope in events)
                assertTrue(events.all { it.matches(Regex("[A-Z0-9_]{1,64}")) })
                windows++
            }
        }
        assertEquals(171,windows)
    }

    @Test fun wrongVehicleDateSystemAndStaleCableCannotFallBack() {
        for(f in catalog.variants) {
            val y=f.series.years.first
            val v=truck(f.label,y)
            val bad = listOf(truck(f.label,y-1),truck(f.label,f.series.years.last+1),
                truck(f.label,y,"МАЗ"),truck(f.label+" (другой)",y),v.forSystem(TruckSystem.BRAKES))
            for (b in bad) {
                assertNull(catalog.find(b))
                assertNull(MiniDriverPlan.forTruck(b))
                assertNull(MiniSelectedSae.offer(b))
                assertTrue(MiniAutoRead.networkPlan(b,listOf(route),null) is MiniAutoRead.Blocked)
            }
            for (other in CdpJ1939Route.entries.filter { it!=route }) {
                assertTrue(MiniAutoRead.networkPlan(v,listOf(other),null) is MiniAutoRead.Blocked)
                assertTrue(MiniAutoRead.networkPlan(v,listOf(route,other),null) is MiniAutoRead.Blocked)
            }
            assertTrue(MiniAutoRead.networkPlan(v,emptyList(),route) is MiniAutoRead.Blocked)
            assertNull(catalog.find(truck(f.model,y)))
        }
    }

    @Test fun partNumbersPreserveManufacturerAndAmbiguity() {
        val keys=engine.entries.flatMap{it.numbers}.distinct()
        assertEquals(93,keys.size)
        assertEquals(2,keys.count{engine.exact(it).size>1})
        assertEquals("CM2150C",engine.exact("4988820").single().family)
        assertEquals("CM2150E",engine.exact("4995445").single().family)
        assertEquals("CM2880",engine.exact("5348867").single().family)
        assertEquals("EDC7C32",engine.exact("51.25803-7397").single().family)
        assertEquals(engine.exact("51258037397"),engine.exact("51.25803-7397"))
        assertEquals(engine.exact("0281020048"),engine.exact("0 281 020 048"))
        assertEquals("MCM2",engine.exact("A 001 446 49 35").single().family)
        for(s in listOf("281020048","0281020048-01","234988820","CM2150C","0*281020048","51.25803-"))assertTrue(engine.exact(s).isEmpty())
        fun line(p:String,make:String="CUMMINS",sa:Int=0,type:String="ECM") =
            engine.hint(sa,64965,arrayOf(p,"",type,make))
        assertTrue("CM2150E" in line("4995445"))
        assertTrue("Неоднозначный" in line("4921776"))
        assertTrue("расходятся" in line("4988820",type="CM2150E"))
        assertEquals("",line("4988820",sa=3))
        assertEquals("",line("4988820",make=""))
        assertEquals("",line("4988820",make="BOSCH"))
        assertEquals("",line("4988820",make="CUMMINS OTHER"))
        assertEquals("",engine.hint(0,65242,arrayOf("4988820")))
        assertEquals("",engine.hint(0,64965,arrayOf("4988820","CM2150C")))
    }

    @Test fun actualIdentityPgnOnSourceZeroPreservesCodeOrigin() {
        val seen=mutableListOf<String>()
        val report=CdpJ1939ReferenceSession.run({ frame,_ ->
            val cmd=frame.decodeToString().trim()
            seen+=cmd
            when(cmd) {
                "*607" -> "1"
                "*65B_6E_250" -> "2"
                "*608V00_FE_CA","*608V00_FE_CB" -> "00 00 FF 6E 00 03 02 FF FF"
                "*608V00_FD_C5" -> wire(0,"4995445*PRIVATE*LOCATION*ECM*Cummins*")+"&"+wire(3,"4995445*SECRET*LOCATION*TCM*Cummins*")
                "*608V00_FE_EB" -> wire(0,"CMMNS*ISB*SERIAL*UNIT*")
                "*608V00_FE_DA" -> wire(0,"\u0001PRIVATE*")
                "*608V00_EE_00" -> "#"
                else -> error(cmd)
            }
        },activeDm1Only=true,route=route,includeStored=true,includeParameters=true,extra=ExtraSnapshot.IDENTITY)
        assertTrue(report.closeConfirmed && report.failure==null)
        assertEquals(listOf("*607","*65B_6E_250","*608V00_FE_CA","*608V00_FE_CB","*608V00_FD_C5",
            "*608V00_FE_EB","*608V00_FE_DA","*608V00_EE_00","*607"),seen)
        val rows=identifiedNetworkRows(route,report,true,true)
        val main=rows.single{it.id.endsWith("/0")}
        val info=requireNotNull(main.ecuIdentity)
        assertTrue("CM2150E" in info && "Cummins по коду" in info)
        for (x in listOf("SECRET","SERIAL","UNIT","LOCATION","PRIVATE"))assertFalse(x in info)
        assertTrue("DM1" in main.originAt(0)!!.method && "DM2" in main.originAt(1)!!.method)
        val other=rows.single{it.id.endsWith("/3")}
        assertTrue(other.linkOnly && !other.listRead && "CM2150E" !in other.ecuIdentity.orEmpty())
        assertNull(CdpJ1939Identity.group(64965,wire(0,"4995445*BAD*ECM*Cummins*"),setOf(0)))
        assertNull(CdpJ1939Identity.group(64965,wire(0,"4995445***ECM*CUMMINS*")+"&00 EE",setOf(0)))
    }

    @Test fun timeAndPowerCannotBeInferredFromSeries() {
        assertEquals(46,engine.fit.size)
        assertEquals(41,engine.fit.count{it.model.startsWith("IVECO ")})
        assertEquals(46,engine.fit.distinct().size)
        for(v in engine.fit) {
            assertEquals(1,engine.exact(v.part).size)
            assertTrue(v.covers(v.since))
            assertFalse(v.covers(201513))
            v.until?.let { assertTrue(v.covers(it)) }
        }
        val model="EuroCargo 100 E 22"
        assertEquals(2,engine.filter(model,null,201310).size)
        assertEquals("0281020048",engine.filter(model,160,201310).single().second.single().part)
        assertEquals("0281020146",engine.filter(model,162,201310).single().second.single().part)
        assertTrue(engine.filter(model,162,200812).isEmpty())
        assertTrue(engine.filter(model,160,201402).isEmpty())
        assertTrue(engine.filter("FAW J6",309,201106).isEmpty())
        assertEquals("0281020190",engine.filter("FAW J6",309,201107).single().second.single().part)
        assertTrue(engine.filter("MAN",null,null,true).isEmpty())
        assertTrue(engine.filter("MCM2",300,null).isEmpty())
    }
}
