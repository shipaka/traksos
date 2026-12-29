package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniFieldNetworkTest {
    private val groups get()=miniDriverIndex.entries.single{it.key.maker=="Isuzu"}.value
    private val route=CdpJ1939Route.CAN_6_14_500
    private val f get()=MiniFieldKind.FORWARD.choices(groups).single{it.first.contains("B6.7")}.second
    private val n get()=MiniFieldKind.ELF.choices(groups).single{it.first.contains("PSI")}.second

    @Test fun nonstandardNovusSocketHasAWarningAndNeverBecomesANetwork(){
        val text=MiniFieldKind.NOVUS.warning
        assertTrue("D-Basic" in text && "8 и 5" in text && "12 и 13" in text)
        val choice=MiniFieldKind.NOVUS.choices(groups).single().second
        assertTrue(choice.current())
        assertNull(MiniFieldNetwork.from(choice))
        assertTrue(runCatching{MiniFieldNetwork.events(choice,MiniFieldNetwork.fStep)}.isFailure)
    }

    @Test fun noInferenceFromModelEngineOrObd(){
        for(kind in MiniFieldKind.entries){
            val p=MiniDriverPlan.field(kind)
            assertNull(MiniFieldNetwork.from(p))
            assertEquals(listOf(MiniDriverStep.Engine(MiniObdVehicle.FIELD_AUTO)),p.steps(true))
            assertNotNull(MiniFieldNetwork.guide(p))
            if(kind==MiniFieldKind.NOVUS)assertTrue("AS Tronic" in MiniFieldNetwork.guide(p).orEmpty())
        }
        val candidates=MiniFieldKind.entries.flatMap{it.choices(groups)}.map{it.second}
        assertEquals(setOf(n,f),candidates.filter{it.steps(true).any{s->s is MiniDriverStep.Network}}.toSet())
        assertNull(f.truck)
        assertTrue("2022–2023" in f.title)
        assertTrue("B6.7" in f.requirement && "Type II" in f.requirement && "C/D" in f.requirement)
        assertEquals(MiniFieldNetwork.ISUZU_PSI_2021,MiniFieldNetwork.from(n))
        assertEquals(MiniFieldNetwork.ISUZU_F_B67,MiniFieldNetwork.from(f))
        for(plan in listOf(n,f)){
            val step=plan.steps(true).single() as MiniDriverStep.Network
            assertEquals(route,step.route)
            val events=MiniFieldNetwork.events(plan,step)
            assertTrue(events.all{it.matches(Regex("[A-Z0-9_]{1,64}"))})
            assertEquals(listOf("SELECTED_SAE_LINE_CAN_6_14_500"),events.filter{it.startsWith("SELECTED_SAE_LINE_")})
            for(other in CdpJ1939Route.entries-route){
                val wrong=step.copy(route=other)
                assertFalse(plan.copy(primary=listOf(wrong)).current())
                assertTrue(runCatching{MiniFieldNetwork.events(plan,wrong)}.isFailure)
            }
        }
        assertFalse(f.copy(fieldKind=MiniFieldKind.NOVUS).current())
        assertFalse(f.copy(fieldKind=MiniFieldKind.ELF).current())
        assertFalse(f.copy(requirement="").current())
        assertFalse(f.copy(extra=n.primary).current())
        assertTrue(runCatching{MiniFieldNetwork.events(n,MiniFieldNetwork.fStep)}.isFailure)
    }

    private val clean="00 FF 00 00 00 00 FF FF"
    private val code="00 FF 6E 00 03 02 FF FF"
    private fun simulated(active:String,stored:String):CdpJ1939ReferenceReport {
        val port=CdpJ1939ReferencePort{frame,_->when(frame.toString(Charsets.US_ASCII).trim()){
            "*607" -> "1"
            "*65B_6E_500" -> "2"
            "*608V00_FE_CA" -> active
            "*608V00_FE_CB" -> stored
            else -> error("Unexpected command")
        }}
        return CdpJ1939ReferenceSession.run(port,activeDm1Only=true,route=route,includeStored=true)
    }
    private fun rows(r:CdpJ1939ReferenceReport)=miniScanRows(route,r.results[CdpEmissionRead.DM1],
        r.results[CdpEmissionRead.DM2],true,r.closeConfirmed && r.failure==null)

    @Test fun simulatedSeveralSourcesAndDifferentLists(){
        val r=simulated("00 $clean&03 $code&0B $clean&17 $clean&79 $code",
            "00 $clean&03 $clean&0B $code&17 $clean&79 $clean")
        assertNull(r.failure)
        assertEquals(listOf("*607","*65B_6E_500","*608V00_FE_CA","*608V00_FE_CB","*607"),r.steps.map{it.command})
        val blocks=rows(r)
        assertEquals(5,blocks.size)
        val tcm=blocks.single{it.networkSystem==TruckSystem.TRANSMISSION}
        val abs=blocks.single{it.networkSystem==TruckSystem.BRAKES}
        assertEquals("1",tcm.activeResult)
        assertEquals("1",abs.storedResult)
        assertTrue(tcm.listRead && abs.listRead)
        assertTrue(blocks.any{it.title=="Блок №121" && it.codes.isNotEmpty()})
        val summary=MiniFieldNetwork.ISUZU_F_B67.summary(blocks)
        assertTrue("КПП · списки прочитаны" in summary)
        assertTrue("Тормоза / ABS · списки прочитаны" in summary)
        assertTrue("блоков · 2" in summary)
    }

    @Test fun silencePartialArchiveAndUnknownSourceStayDistinct(){
        val r=simulated("00 $clean&03 $code","00 $clean&0B $code")
        val blocks=rows(r)
        val summary=MiniFieldNetwork.ISUZU_PSI_2021.summary(blocks)
        assertTrue("КПП · ответ неполный" in summary)
        assertTrue("Тормоза / ABS · ответ неполный" in summary)
        assertTrue(blocks.single{it.networkSystem==TruckSystem.BRAKES}.codes.isNotEmpty())
        assertFalse(blocks.single{it.networkSystem==TruckSystem.TRANSMISSION}.complete)
        val silent=rows(simulated("03 $code","03 $clean"))
        assertTrue("Тормоза / ABS · ответ не подтверждён" in MiniFieldNetwork.ISUZU_F_B67.summary(silent))
        val partial=simulated("03 $code&#","0B $code")
        assertFalse(CdpEmissionRead.DM2 in partial.results)
        assertFalse(rows(partial).single().listRead)
        assertTrue(rows(simulated("#","#")).isEmpty())
    }

    @Test fun visitsStaySeparatedAndRequireMatchedEvents(){
        for(plan in listOf(n,f)){
            val v=requireNotNull(MiniFieldVisit.start(plan))
            val events=MiniFieldNetwork.events(plan,plan.primary.single() as MiniDriverStep.Network)
            val lines=listOf("START UTC_EPOCH_MS=123 MODE=j1939pilot")+
                events.map{"10 EVENT "+it}+
                listOf("22 END SPP_NO_ECU_DATA test | SELECTED "+v.journalLabel(plan.title))
            assertTrue(MiniFieldVisit.row(lines).orEmpty().startsWith(v.id+","+v.group+",j1939pilot,SPP_NO_ECU_DATA,"))
            assertNull(MiniFieldVisit.row(lines.map{it.replace("MODE=j1939pilot","MODE=obdCan")}))
            if(plan.isFNetwork)assertNull(MiniFieldVisit.row(lines.filterNot{"HDOBD" in it}))
        }
    }
}
