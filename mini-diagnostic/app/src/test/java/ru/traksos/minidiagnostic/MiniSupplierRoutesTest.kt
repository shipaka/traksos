package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniSupplierRoutesTest {
    private val low=CdpJ1939Route.CAN_6_14_250
    private val high=CdpJ1939Route.CAN_6_14_500
    private fun truck(make:String,model:String,year:Int) = requireNotNull(
        MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,year,null))
    private val menu by lazy { MiniRouteCatalog.models.associateBy { it.pick } }
    private fun plans(v:MiniSelectedRead)=menu.getValue(MiniTruckPick(v.make,v.model)).editions
        .single { it.year==v.year }.plans

    @Test fun directVariantsReachOneNetworkAndValidateTheJournalAgain(){
        for((make,model,years) in listOf(
            Triple("КамАЗ","65111 · 740.62-280 · Bosch MS6.1",2008..2011),
            Triple("ГАЗ","ГАЗон NEXT · ЯМЗ-53443 / 53445 · Bosch EDC17",2021..2022)
        )){
            val raw=MiniTruckPicker.candidates.single { it.maker==make }
            val expanded=MiniSupplierRoutes.expand(raw)
            assertEquals(expanded,MiniSupplierRoutes.expand(expanded))
            assertTrue(model in expanded.families)
            for(year in years){
                val v=truck(make,model,year)
                val p=plans(v).single()
                assertTrue(v.label,p.permitted(false))
                val step=p.steps(true).single() as MiniDriverStep.Network
                assertEquals(low,step.route)
                assertTrue("SELECTED_SAE_"+step.scope in MiniFieldNetwork.events(p,step))
                val offer=requireNotNull(MiniSelectedSae.offer(v))
                assertEquals(listOf(low),offer.routes)
                assertTrue("CAN1 250" in offer.note)
                assertFalse("J1939-ENG" in offer.note)
                assertTrue(MiniSelectedSae.requiresDocumentConfirmation(v))
                assertFalse(offer.allows(listOf(low),false,true))
                assertEquals(MiniAutoRead.Network(setOf(low)),MiniAutoRead.networkPlan(v,listOf(low),null))
                for(lines in listOf(emptyList(),listOf(high),listOf(low,high),listOf(low,low)))
                    assertTrue(MiniAutoRead.networkPlan(v,lines,null) is MiniAutoRead.Blocked)
                assertTrue(MiniDiagnosticSources.forYear(make,model,year).any { it.url.contains("fmsvega") })
            }
            for(v in listOf(truck(make,model,years.first-1),truck(make,model,years.last+1),
                truck("МАЗ",model,years.first),truck(make,model+" ",years.first),
                truck(make,model,years.first).forSystem(TruckSystem.BRAKES))){
                assertNull(v.label,MiniSelectedSae.offer(v))
                assertNull(v.label,MiniDriverPlan.forTruck(v))
                assertTrue(v.label,MiniAutoRead.networkPlan(v,listOf(low),null) is MiniAutoRead.Blocked)
            }
        }
        // The unqualified GAS model still requires a manual speed choice.
        assertNull(MiniDriverPlan.forTruck(truck("ГАЗ","ГАЗон NEXT",2021)))
    }

    @Test fun premiumDxiUsesOnlyTheDocumentedEngineNetwork(){
        val make="Renault Trucks"
        val labels=listOf("Premium · Lander DXi · Евро-4","Premium · Distribution DXi · Евро-4")
        val raw=MiniTruckPicker.candidates.single { it.maker==make }
        val expanded=MiniSupplierRoutes.expand(raw)
        assertEquals(expanded,MiniSupplierRoutes.expand(expanded))
        assertTrue(expanded.families.containsAll(labels))
        val group=MiniVehicleSeriesCatalog.groups(make,labels).single()
        for(year in 2007..2008){
            // Both names remain searchable, with one common route for drivers.
            assertEquals(1,MiniDriverPlan.candidates(expanded,group,year).size)
            for(label in labels){
                val v=truck(make,label,year)
                val plan=plans(v).single()
                assertTrue(plan.permitted(false))
                val step=plan.steps(true).single() as MiniDriverStep.Network
                assertEquals(low,step.route)
                assertEquals("RENAULT_PREMIUM_DXI_E4",step.scope)
                assertTrue("SELECTED_SAE_"+step.scope in MiniFieldNetwork.events(plan,step))
                assertNull(MiniObdVehicle.offer(v))
                val offer=requireNotNull(MiniSelectedSae.offer(v))
                assertEquals(listOf(low),offer.routes)
                assertTrue(MiniSelectedSae.requiresDocumentConfirmation(v))
                assertFalse(offer.allows(listOf(low),false,true))
                assertTrue("J1939-ENG 250" in offer.note && "0462/0463" in offer.note)
                assertFalse("CAN1" in offer.note)
                assertEquals(MiniAutoRead.Network(setOf(low)),MiniAutoRead.networkPlan(v,listOf(low),null))
                for(lines in listOf(emptyList(),listOf(high),listOf(low,high),listOf(low,low)))
                    assertTrue(MiniAutoRead.networkPlan(v,lines,null) is MiniAutoRead.Blocked)
                val docs=MiniDiagnosticSources.forYear(make,label,year)
                assertTrue(docs.any { "BB06021" in it.scope && "6H" in it.fact && "14L" in it.fact })
                assertTrue(docs.any { "70 627" in it.scope })
                assertTrue(docs.any { "volvogroup.com" in it.url })
                assertFalse(docs.any { "fmsvega" in it.url || "scanmatik" in it.url })
            }
        }
        for(label in labels){
            for(v in listOf(truck(make,label,2006),truck(make,label,2009),
                truck("КамАЗ",label,2007),truck("ГАЗ",label,2008),truck(make,label+" ",2007),
                truck(make,label.replace("Евро-4","Евро-5"),2008),
                truck(make,label,2008).forSystem(TruckSystem.BRAKES))){
                assertNull(v.label,MiniSelectedSae.offer(v))
                assertNull(v.label,MiniDriverPlan.forTruck(v))
                assertTrue(v.label,MiniAutoRead.networkPlan(v,listOf(low),null) is MiniAutoRead.Blocked)
            }
        }
        assertNull(MiniSupplierRoutes.offer(truck(make,"Premium",2007)))
        assertNull(MiniSupplierRoutes.offer(truck(make,"Premium · Route DXi · Евро-4",2007)))
    }

    @Test fun wiringSourcesUseSeparateScanmatikSections(){
        val links=MiniSupplierRoutes.sources.filter { "scanmatik.ru" in it.url }
        assertEquals(2,links.size)
        assertTrue(links.single { it.make=="КамАЗ" }.url.endsWith("#page=79"))
        assertTrue(links.single { it.make=="МАЗ" }.url.endsWith("#page=83"))
        assertFalse(MiniSupplierRoutes.sources.any { it.make!="Renault Trucks" && "BB06021" in it.scope })
    }

    @Test fun exactSupplierEntriesOfferDriverDiscoveryAndSeparateManualRates(){
        val rows=MiniSupplierRoutes.entries
        assertEquals(mapOf("КамАЗ" to 26,"МАЗ" to 31,"Урал" to 132),rows.groupingBy { it.make }.eachCount())
        for(row in rows){
            for(year in row.years){
                val v=truck(row.make,row.model,year)
                assertNull(MiniDriverPlan.forTruck(v))
                val auto=plans(v).single{it.socket!=null}
                assertTrue(v.label,auto.permitted(false))
                if(v.make=="МАЗ" || row.scope=="URAL_536_EDC7")assertEquals(MiniDriverStep.Engine(MiniObdVehicle.YMZ_AUTO),auto.primary.single())
                else assertTrue(v.label,auto.discoversNetwork)
                val variants=plans(v).filter{it.socket==null}
                assertEquals(v.label,listOf(low,high),variants.map { it.diagram?.route })
                for(p in variants){
                    assertFalse(p.permitted(false))
                    assertTrue(p.permitted(true))
                    assertTrue("H6/L14" in p.requirement)
                    assertTrue("J1939_DIAGRAM_CONFIRMED" in
                        MiniFieldNetwork.events(p,p.steps(true).single() as MiniDriverStep.Network))
                    assertFalse(p.copy(truck=v.forSystem(TruckSystem.BRAKES)).permitted(true))
                }
                assertTrue(MiniDiagnosticSources.forYear(v.make,v.model,v.year).any { it.kind==MiniDiagnosticSources.Kind.WIRING })
            }
            for(year in listOf(row.years.first-1,row.years.last+1).filter { it in TruckReadChoice.years })
                assertTrue(MiniVerifiedNetworkChoice.choices(truck(row.make,row.model,year)).isEmpty())
        }
        assertTrue(MiniVerifiedNetworkChoice.choices(truck("МАЗ","6312C3-587-011",2021)).isEmpty())
        assertTrue(MiniVerifiedNetworkChoice.choices(truck("Урал","4320-0111-63",2015)).isEmpty())
    }

    @Test fun pickupKeysPreserveGasolineChecksAndCannotSelectBrakeSystems(){
        assertEquals(112,MiniSupplierRoutes.obd.size)
        for(a in MiniSupplierRoutes.obd){
            val v=truck(a.make,a.model,a.year)
            assertNull(MiniTruckPicker.exclusionReason(v.make,v.model))
            val p=plans(v).single()
            assertTrue(v.label,p.permitted(false))
            assertEquals(listOf(MiniDriverStep.Engine(MiniObdVehicle.US_DIESEL)),p.steps(true))
            assertTrue("500 кбит/с" in p.requirement)
            assertTrue(MiniDiagnosticSources.forYear(v.make,v.model,v.year).any { "scangauge" in it.url })
            assertNull(MiniSelectedSae.offer(v))
            assertNull(MiniObdVehicle.offer(v.forSystem(TruckSystem.BRAKES)))
            assertNull(MiniObdVehicle.offer(truck(v.make,v.model,2023)))
        }
        val bare=truck("Ford","F-250",2014)
        assertNull(MiniDriverPlan.forTruck(bare))
        assertTrue(MiniDriverPlan.byEngineDiagram(MiniEngineDiagram.choices(bare).single()).requiresMaster)
        assertNull(MiniDriverPlan.forTruck(truck("Ford","F-450 · дизель США",2015)))
    }

    @Test fun pickupScanStopsAtWrongChannelAndReadsOnlyStandardLists(){
        val commands=mutableListOf<String>()
        fun simulate(channel:String):MiniBenchResult {
            commands.clear()
            return MiniObdCan.read(MiniObdVehicle.US_DIESEL,{cmd,_->
                commands.add(cmd)
                when(cmd){
                    "*650","*607" -> "*1"
                    "*652_9_8" -> "*ISO 15765-4 (CAN $channel)"
                    "*608 02 01 00" -> "*01 41 00 D8 3A 00 11"
                    "*608 01 03" -> "*01 43 01 06 50"
                    "*608 01 07" -> "*01 47 00"
                    "*203" -> "*0 2447"
                    else -> throw AssertionError(cmd)
                }
            })
        }
        assertTrue(simulate("11-500").blocks.single().complete)
        assertEquals(listOf("*650","*652_9_8","*608 02 01 00","*608 01 03","*608 01 07","*607","*203"),commands)
        for(channel in listOf("11-250","29-250","29-500")){
            assertTrue(simulate(channel).blocks.isEmpty())
            assertEquals(listOf("*650","*652_9_8","*607","*203"),commands)
        }
    }
}
