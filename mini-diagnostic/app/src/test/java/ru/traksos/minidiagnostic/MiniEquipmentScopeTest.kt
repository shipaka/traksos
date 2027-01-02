package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniEquipmentScopeTest {
    private val seen=setOf("00","0B","17","2F","30","1E","27","19")
    private fun yes(id:String)=MiniScanBlock(id,"Ответ "+id,emptyList(),true)
    private fun no(id:String)=MiniScanBlock(id,"ЭБУ "+id,emptyList(),false,readNote=CdpReadObservation.NO_DATA.label)
    private fun board(rows:List<MiniScanBlock>,known:Set<String> = emptySet(),gear:MiniGearbox=MiniGearbox.UNKNOWN)=
        miniBlockBoard(rows,rows.map{it.id to it.title},null,false,false,known=known,gearbox=gear)

    @Test fun live26AndReplay27HaveEightRespondingBlocksAndTheSameDriverResult(){
        val truck=requireNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate("Scania",listOf("G")),"G",2011,null))
        val plan=requireNotNull(MiniDriverPlan.forTruck(truck))
        val meter=MiniDriverProgress(plan,plan.steps(false))
        for(addresses in listOf(ScaniaS6.trucks(),ScaniaS6.addresses())){
            val rows=addresses.map{if(it in seen)yes("S6_"+it) else no("S6_"+it)}
            val b=board(rows)
            assertFalse(b.incomplete)
            assertEquals("Результаты опроса",b.title)
            assertEquals(8,b.read)
            assertEquals(8,b.items.count(MiniBlockFilter.ALL::includes))
            assertEquals(addresses.size-8,b.items.count{it.option})
            assertFalse(b.items.any(MiniBlockFilter.MISSING::includes))
            assertFalse(miniReadAttention(b.items).warning)
            assertEquals(AutocomRecordedOutcome.DECODED,miniLiveSummary(rows,false,true).outcome)
            assertEquals(AutocomRecordedOutcome.PARTIAL,miniLiveSummary(rows,true,true).outcome)
            val reply=MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,"",blocks=rows)
            assertFalse(meter.missing(MiniDriverStep.Scania,reply))
            assertTrue(meter.missing(MiniDriverStep.Scania,reply,setOf("S6_44")))
            assertTrue(meter.missing(MiniDriverStep.Scania,reply.copy(blocks=rows.dropLast(1))))
            assertTrue(meter.missing(MiniDriverStep.Scania,reply.copy(journalIssue=true)))
            assertTrue(meter.missing(MiniDriverStep.Scania,reply.copy(transportIssue=true)))
            assertFalse(meter.summary(rows,false).contains("8 из "))
        }
    }

    @Test fun failedKnownCoreAndIncompleteReadsAreNotOptions(){
        val option=no("S6_44")
        for(problem in listOf(no("S6_00"),no("S6_0B"),no("S6_27"),option.copy(responded=true),
            option.copy(codes=listOf("Код 42")),option.copy(refused=true),option.copy(title="ЭБУ 44 · отказ открытия"),
            option.copy(ecuIdentity="ID"),option.copy(readNote=null),option.copy(readNote="Ошибка транспорта"),
            no("UNKNOWN"),no("CAN/3"))){
            val b=board(listOf(yes("S6_17"),problem))
            assertTrue(problem.toString(),b.incomplete)
            assertTrue(b.items.none{it.option})
        }
        val expected=board(listOf(yes("S6_17"),option),setOf(option.id))
        assertTrue(expected.items.single{it.seenBefore}.noAnswer)
        assertTrue(expected.incomplete)
        val history=miniLiveSummary(listOf(yes("S6_17"),option),false,true,known=setOf(option.id))
        assertEquals(AutocomRecordedOutcome.PARTIAL,history.outcome)
        assertTrue(history.details.any{"раньше отвечал" in it})
        val sameArchive=board(listOf(yes("S6_17"),option))
        assertEquals("Результаты опроса",sameArchive.title)
        assertEquals(1,expected.items.count(MiniBlockFilter.MISSING::includes))
        assertTrue(board(listOf(option)).items.none{it.option})
        assertEquals("Нет подтверждённых ответов",board(listOf(option,no("S6_19"))).title)
        val stopped=miniBlockBoard(listOf(yes("S6_00"),option),miniScaniaPlan(),null,false,false)
        assertTrue(stopped.incomplete)
        assertTrue(stopped.items.any{it.phase==MiniBlockPhase.SKIPPED})
        assertEquals("Частичное чтение",miniBlockBoard(listOf(yes("S6_00"),option),emptyList(),null,false,false,incomplete=true).title)
    }

    @Test fun gearboxAlternativesNeverCreateTwoMissingGearboxes(){
        val list=listOf(yes("S6_00"),no("S6_03"),no("S6_DC"))
        assertFalse(board(list).incomplete)
        assertFalse(board(list,gear=MiniGearbox.MANUAL).incomplete)
        val robot=board(list,gear=MiniGearbox.ROBOT)
        assertTrue(robot.incomplete)
        assertEquals(2,robot.items.count(MiniBlockFilter.OPTIONS::includes))
        assertEquals(0,robot.items.count(MiniBlockFilter.MISSING::includes))
        assertEquals(listOf("коробка передач"),miniReadAttention(robot.items,MiniGearbox.ROBOT).missing)
        for(active in miniGearAlternatives){
            val b=board(list.map{if(it.id==active)yes(active) else it},miniGearAlternatives,MiniGearbox.ROBOT)
            assertFalse(b.incomplete)
            assertEquals(2,b.read)
            assertEquals(1,b.items.count{it.option})
            assertFalse(miniReadAttention(b.items,MiniGearbox.ROBOT).warning)
        }
    }

    @Test fun explicitOptionalScania500NeedsACleanNoDataStep(){
        val v=MiniSelectedRead.truck(VehicleKind.TRUCK,MiniTruckPicker.candidates.single{it.maker=="Scania"},"S",2018,null)!!
        val plan=MiniDriverPlan.forTruck(v)!!
        val meter=MiniDriverProgress(plan,plan.steps(true))
        val step=MiniDriverStep.Catalog500(MiniScania500.WTA2)
        val row=no(step.profile.id).copy(readNote="Нет идентификации")
        val response=MiniBenchResult(MiniBenchOutcome.SPP_NO_ECU_DATA,"",blocks=listOf(row))
        assertFalse(meter.missing(step,response))
        assertTrue(meter.missing(step,response,setOf(row.id)))
        assertTrue(meter.missing(step,response.copy(blocks=listOf(row.copy(responded=true)))))
        assertTrue(meter.missing(step,response.copy(transportIssue=true)))
        assertTrue(meter.missing(step,response.copy(outcome=MiniBenchOutcome.FAILED)))
        val option=meter.resultRow(step,response,row)
        assertTrue(board(listOf(yes("S6_00"),option)).items.any{it.option})
        val single=plan.onlyBlock(plan.blocks().single{it.step==step})!!
        assertTrue(MiniDriverProgress(single,single.steps(false)).missing(step,response))
        val brake=MiniDriverStep.Catalog500(MiniScania500.EBS7)
        assertTrue(meter.missing(brake,response.copy(blocks=listOf(no(brake.profile.id)))))
    }
}
