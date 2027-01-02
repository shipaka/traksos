package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniProtocolGuideTest {
    private fun truck(make:String,model:String,y:Int)=requireNotNull(MiniDriverPlan.forTruck(requireNotNull(
        MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,y,null))))
    private val tech=Regex("""(?i)\b(UDS|WWH-OBD|OBD|J1939|J1708|J1587|CAN|K-line|KWP2000|кбит)\b""")

    @Test fun availableByMakeWithoutProtocolQuestions(){
        val brands=MiniProtocolGuide.brands(MiniDriverSockets.index.keys)
        val plans=brands.flatMap{MiniProtocolGuide.additional(it.maker,"")}
        assertTrue(plans.containsAll(MiniUdsAuto.plans.values))
        assertTrue(MiniDriverPlan.manK3 in plans)
        assertTrue(MiniProtocolGuide.additional("MAN","X200")==listOf(MiniDriverPlan.manK3))
        for(plan in plans){
            val text=MiniProtocolGuide.title(plan)+" "+MiniProtocolGuide.cable(plan)
            assertFalse(text,tech.containsMatchIn(text))
            assertTrue(plan.permitted(false))
            for(b in plan.blocks()){
                val single=requireNotNull(plan.onlyBlock(b))
                assertTrue(single.current())
                assertEquals(MiniProtocolGuide.info(b.step),MiniProtocolGuide.info(single.primary.single()))
                assertTrue(MiniProtocolGuide.info(b.step).pins.isNotBlank())
            }
        }
    }
    @Test fun bothAddressExtensionsAreIncludedWithTheirOriginalVehicle(){
        for((p,n) in listOf(truck("Volvo","FH",2019) to 31,truck("Scania","S",2018) to 28)){
            assertTrue(p.title,MiniProtocolGuide.includeExtra(p))
            assertEquals(n,p.steps(true).size)
            assertEquals(setOf("500 кбит/с"),p.steps(true).map{MiniProtocolGuide.info(it).rate}.toSet())
            assertFalse(MiniProtocolGuide.includeExtra(p.copy(extra=p.extra.reversed())))
            val one=requireNotNull(p.onlyBlock(p.blocks().last()))
            assertFalse(MiniProtocolGuide.includeExtra(one))
            assertEquals(1,one.steps(true).size)
        }
    }
    @Test fun manualRateIsBoundToApprovedSocketAndMaster(){
        val p=MiniRouteCatalog.models.single{it.make=="КамАЗ" && it.model=="43114 · Bosch MS6.1"}
            .editions.single{it.year==2010}.plans.single{it.socket!=null}
        val choices=MiniDriverSockets.rateChoices(p)
        assertEquals(listOf(null,250,500),choices.map{it.socket?.manual?.kbps})
        assertEquals(p,choices.first())
        for(q in choices.drop(1)){
            assertTrue(q.permitted(true))
            assertFalse(q.permitted(false))
            val step=q.primary.single() as MiniDriverStep.Network
            assertEquals(q.socket?.manual,step.route)
            assertTrue(MiniFieldNetwork.events(q,step).contains("SELECTED_SAE_LINE_"+step.route.name))
            assertFalse(q.copy(primary=listOf(step.copy(scope="FOREIGN"))).current())
            assertFalse(q.copy(primary=listOf(step.copy(route=CdpJ1939Route.CAN_3_11_250))).current())
            assertFalse(q.copy(socket=p.socket).current())
            assertFalse(q.copy(requirement="").current())
            assertEquals(choices,MiniDriverSockets.rateChoices(q))
        }
        assertTrue(MiniDriverSockets.rateChoices(MiniDriverPlan.manK3).isEmpty())
    }
    @Test fun labelComesFromReplyAndDoesNotChangeCodes(){
        val s=MiniDriverStep.Engine(MiniObdVehicle.YMZ_AUTO)
        val row=MiniScanBlock("OBD_ENGINE","Двигатель",listOf("P0123"),true)
        val tagged=MiniProtocolGuide.tag(s,row)
        assertEquals("ISO 15765-4",tagged.protocolLabel)
        assertEquals(row,tagged.copy(protocolLabel=null))
        assertEquals("J1939",MiniProtocolGuide.tag(s,row.copy(id="EOBD_6_14/00")).protocolLabel)
        assertNull(MiniProtocolGuide.tag(s,row.copy(responded=false)).protocolLabel)
        assertNull(MiniProtocolGuide.tag(s,row.copy(refused=true)).protocolLabel)
        assertNull(MiniProtocolGuide.tag(s,row.copy(id="UNKNOWN")).protocolLabel)
    }

    @Test fun garageAndFieldMenusReachOnlyMatchingExecutions(){
        val v=MiniGarageVehicle("1","Mercedes","Actros MP4","",2019)
        val group=MiniProtocolGuide.additional("Mercedes-Benz","").filter{MiniProtocolGuide.matches(v,it)}.single()
        assertEquals("MB_60",group.udsGroup?.key)
        assertFalse(MiniProtocolGuide.matches(v.copy(year=2020),group))
        assertFalse(MiniProtocolGuide.matches(v.copy(brand="Volvo"),group))
        assertFalse(miniMatches(MiniGarageCard("user",true,v),group))
        assertTrue(MiniProtocolGuide.matches(v.copy(brand="MAN",model="TGX"),MiniDriverPlan.manK3))
        val all=MiniDriverSockets.index.entries.single{it.key.maker=="Isuzu"}.value
        val rows=MiniProtocolGuide.extraFamilies("Isuzu",all)
        for(model in listOf("i-290","i-370"))assertTrue(model,MiniDriverRanges.visible(rows,model).isNotEmpty())
    }

    @Test fun yamzCanSelectEitherReaderOnlyOnTheVerifiedPair(){
        val p=MiniRouteCatalog.models.first{it.make=="Урал" && it.model=="4320-5981-72"}
            .editions.first{it.year==2018}.plans.single{it.socket!=null}
        val options=MiniDriverSockets.rateChoices(p)
        assertEquals(4,options.size)
        assertTrue(p.permitted(false))
        assertTrue(options[1].socket!!.obdOnly)
        assertEquals(listOf(250,500),options.drop(2).map{it.socket?.manual?.kbps})
        for(q in options.drop(1)){
            assertTrue(q.permitted(true))
            assertFalse(q.permitted(false))
            assertFalse(q.copy(socket=p.socket).current())
            assertEquals(options,MiniDriverSockets.rateChoices(q))
        }
    }
}
