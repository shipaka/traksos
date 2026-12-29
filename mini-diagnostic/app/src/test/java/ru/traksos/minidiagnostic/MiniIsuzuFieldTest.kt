package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniIsuzuFieldTest {
    private val engine=MiniDriverStep.Engine(MiniObdVehicle.FIELD_AUTO)
    private fun truck(model:String,year:Int,make:String="Isuzu")=requireNotNull(
        MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,year,null))
    private val sent=mutableListOf<String>()
    private val events=mutableListOf<String>()
    // CDP data from the Actros recording, not an Isuzu test vehicle.
    private val trace=mapOf("*650" to "*1","*652_9_8" to "*ISO 15765-4 (CAN 29-250)",
        "*608 02 01 00" to "*01 41 00 D8 3A 00 11",
        "*608 01 03" to "*01 43 09 06 50 C0 01 20 4D 20 63 20 3F 19 50 19 51 19 56 19 57",
        "*608 01 07" to "*01 47 06 06 50 C0 01 20 4D 20 63 D1 40 20 3F",
        "*608 02 01 01" to "*01 41 01 89 06 01 01",
        "*608 02 01 0C" to "*01 41 0C 00 00","*607" to "*1","*203" to "*0 2447")
    private fun replay(vararg overrides:Pair<String,String>):MiniBenchResult {
        sent.clear()
        events.clear()
        val rx=trace+mapOf(*overrides)
        return MiniObdCan.read(engine.profile,{command,_->
            sent.add(command)
            when(val answer=rx[command]){
                null -> throw AssertionError(command)
                "timeout" -> throw java.io.IOException()
                else -> answer
            }
        },{events.add(it)})
    }

    @Test fun noVehicleGuessOrSilentFallback(){
        val p=MiniDriverPlan.field(MiniFieldKind.ELF)
        assertTrue(p.current())
        assertNull(p.truck)
        assertEquals("Isuzu · ELF · N-серия",p.title)
        assertTrue("6/14" in p.requirement)
        assertTrue("B-79" in MiniIsuzuField.warning)
        assertEquals(listOf(engine),p.steps(false))
        assertEquals(p.steps(false),p.steps(true))
        assertFalse(p.copy(extra=listOf(MiniDriverStep.Scania)).current())
        assertFalse(p.copy(requirement="").current())
        assertFalse(p.copy(primary=listOf(MiniDriverStep.Engine(MiniObdVehicle.OTHER))).current())
        assertFalse(p.copy(truck=truck("NQR",2021)).current())
        assertTrue("OBD614_FIELD_AUTO" in engine.profile.events())
        assertThrows(IllegalArgumentException::class.java){
            MiniObdCan.run(engine.profile,false,{_,_->throw AssertionError()},{},{})
        }
    }

    @Test fun exactBranchesUseOneApprovalForAutomaticQueue(){
        val groups=miniDriverIndex.entries.single{it.key.maker=="Isuzu"}.value
        for((model,year,profile) in listOf(
                Triple("F series",2016,CdpBtBenchProfile.ISUZU_F_ENGINE),
                Triple("N series",2011,CdpBtBenchProfile.ISUZU_N_ENGINE))){
            val v=truck(model,year)
            val p=groups.flatMap{it.plans[year].orEmpty()}.single{it.truck==v}
            val link=MiniDriverStep.Field(profile)
            assertEquals(listOf(engine,link),p.steps(false))
            assertEquals(listOf(engine,link),p.steps(true))
            assertTrue("6/14" in p.requirement && p.current() && p.extra.isEmpty())
            assertNull(MiniIsuzuField.fieldProfile(truck(model,year+1)))
            assertNull(MiniIsuzuField.fieldProfile(v.forSystem(TruckSystem.BRAKES)))
            assertNull(MiniIsuzuField.fieldProfile(truck(model,year,"Other")))
        }
        assertNull(MiniIsuzuField.fieldProfile(truck("NQR75",2011)))
        val gas=requireNotNull(MiniDriverPlan.forTruck(truck("NQR",2021)))
        assertTrue(gas.steps(true).single() is MiniDriverStep.Network)
        assertEquals(CdpJ1939Route.CAN_6_14_500,(gas.primary.single() as MiniDriverStep.Network).route)
    }

    @Test fun recordedBytesProduceCodesAndStatusWithNoExtraServices(){
        val r=replay()
        assertEquals(MiniBenchOutcome.SPP_CONNECTED,r.outcome)
        assertTrue(r.message,listOf("P0650","U1140","Сохранённые · 9","Ожидающие · 6",
            "CHECK по данным ЭБУ · включён","Счётчик ошибок ЭБУ · 9","0 об/мин").all{it in r.message})
        assertEquals(trace.keys.toList(),sent)
        assertTrue("FIELD_OBD_PID_MASK_D83A0011" in events)
        assertTrue(events.all{it.matches(Regex("[A-Z0-9_]{1,64}"))})
        assertFalse("FIELD_OBD_COUNT_MISMATCH" in events)
    }

    @Test fun allFourChannelsNeedTheirOwnHandshake(){
        for(channel in listOf("11-250","11-500","29-250","29-500")){
            val r=replay("*652_9_8" to "*ISO 15765-4 (CAN "+channel+")",
                "*608 02 01 00" to "*01 41 00 00 00 00 01")
            assertEquals(MiniBenchOutcome.SPP_CONNECTED,r.outcome)
            assertEquals(listOf("*650","*652_9_8","*608 02 01 00","*608 01 03","*608 01 07","*607","*203"),sent)
        }
        for(rx in listOf("*1","*255","*J1939","*ISO 15765-4 (CAN 11-125)")){
            val r=replay("*652_9_8" to rx)
            assertEquals(MiniBenchOutcome.SPP_NO_ECU_DATA,r.outcome)
            assertEquals(listOf("*650","*652_9_8","*607","*203"),sent)
        }
        for(rx in listOf("*01 41 00 00 00 00 00","*02 41 00 D8 3A 00 11","*FF")){
            val r=replay("*608 02 01 00" to rx)
            assertTrue("FIELD_OBD_PID00_INVALID" in events)
            assertFalse("*608 01 03" in sent)
            assertTrue("Ошибки не прочитаны" in r.message)
        }
    }

    @Test fun noFalseParametersOrSilentDataLossOnInterruptedReads(){
        val rpm=replay("*608 02 01 00" to "*01 41 00 00 10 00 00",
            "*608 02 01 0C" to "*01 41 0C 0C 81")
        assertTrue("800,25 об/мин" in rpm.message)
        assertFalse("*608 02 01 01" in sent)
        val count=replay("*608 02 01 00" to "*01 41 00 80 00 00 00",
            "*608 02 01 01" to "*01 41 01 03 00 00 00")
        assertTrue("Счётчик и список расходятся" in count.message)
        assertFalse("*608 02 01 0C" in sent)
        for(rx in listOf("*01 41 0C 00 00","*01 41 01 80 00","*02 41 01 80 00 00 00","*FF")){
            val r=replay("*608 02 01 01" to rx)
            assertTrue("Статус CHECK не получен" in r.message)
            assertFalse("*608 02 01 0C" in sent)
        }
        val invalid=replay("*608 02 01 0C" to "*01 41 0C 00")
        assertTrue("Обороты не получены" in invalid.message)
        val lost=replay("*608 02 01 0C" to "timeout")
        assertFalse(MiniDriverPlan.canContinue(lost))
        assertEquals("*608 02 01 0C",sent.last())
        assertTrue("P0650" in lost.message && "U1140" in lost.message && "обороты двигателя" in lost.message)
        val partial=replay("*608 01 07" to "timeout")
        assertTrue("P0650" in partial.message && "U1140" !in partial.message && partial.transportIssue)
        assertFalse("*608 02 01 01" in sent)
    }
}
