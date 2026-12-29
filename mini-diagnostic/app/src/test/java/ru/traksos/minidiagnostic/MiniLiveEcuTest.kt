package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniLiveEcuTest {
    private val vin="ABCDEF12345678901"
    private val frame="*01 49 02 11 "+vin.map{it.code.toString(16)}.joinToString(" ")
    private val sent=mutableListOf<String>()
    private val events=mutableListOf<String>()
    private fun read(vararg changes:Pair<String,String>):MiniBenchResult {
        sent.clear()
        events.clear()
        val replies=mapOf("*650" to "*1","*652_9_8" to "*ISO 15765-4 (CAN 29-250)",
            "*608 02 01 00" to "*01 41 00 D8 3A 00 11","*608 01 03" to "*01 43 01 06 50",
            "*608 01 07" to "*01 47 00","*608 02 09 00" to "*01 49 00 50 00 00 00",
            "*608 02 01 01" to "*01 41 01 89 06 01 01","*608 02 01 0C" to "*01 41 0C 00 00",
            "*608 02 01 1C" to "*01 41 1C 0F",
            MiniObdIdentity.request to frame,"*607" to "*1","*203" to "*0 2447")+mapOf(*changes)
        return MiniObdCan.read(MiniObdVehicle.ACTROS,{cmd,_->
            sent.add(cmd)
            val rx=replies.getValue(cmd)
            if(rx=="timeout")throw java.io.IOException()
            rx
        },{events.add(it)},identify=true)
    }
    @Test fun ecuMaskMustPrecedePrivateReadAndIsNotAnEcuModel(){
        val r=read()
        val b=r.blocks.single()
        assertTrue(r.message,b.listRead)
        assertTrue("ABC" in b.ecuIdentity.orEmpty())
        assertFalse(vin in r.message || vin in b.toString() || vin in events.joinToString())
        assertEquals(listOf("*650","*652_9_8","*608 02 01 00","*608 01 03","*608 01 07",
            "*608 02 01 01","*608 02 01 0C","*608 02 01 1C",
            "*608 02 09 00","*608 02 09 02","*607","*203"),sent)
        assertTrue("0x0F · не определён" in b.ecuIdentity.orEmpty())
        assertFalse("WWH" in r.message)
        assertTrue("Обороты двигателя · 0 об/мин" in r.message && "Счётчик ошибок ЭБУ · 9" in r.message)
        for(bad in listOf("*01 49 00 10 00 00 00","*02 49 00 50 00 00 00","*FF","*01 49 01 50 00 00 00")){
            assertTrue(read("*608 02 09 00" to bad).blocks.single().listRead)
            assertFalse(MiniObdIdentity.request in sent)
        }
        assertTrue(read("*608 02 01 00" to "*FF").blocks.isEmpty())
        assertFalse("*608 01 03" in sent)
    }
    @Test fun lateFailuresKeepCodesButDoNotConfirmAnEmptyList(){
        for(bad in listOf(frame+" 00",frame.dropLast(3),frame.replace("11 ","10 "),frame.replace("41 ","49 "))){
            val r=read(MiniObdIdentity.request to bad)
            assertFalse("VIN получен" in r.message)
            assertFalse("OBD614_VIN_FORMAT_OK" in events)
        }
        val failed=read(MiniObdIdentity.request to "timeout")
        assertTrue(failed.transportIssue)
        assertTrue(failed.blocks.single().codes.single().startsWith("P0650"))
        assertFalse(failed.blocks.single().listRead)
        assertEquals(MiniObdIdentity.request,sent.last())
        val partial=read("*608 01 03" to "*01 43 00","*608 01 07" to "*FF")
        assertFalse(partial.blocks.single().listRead)
        assertFalse("*608 02 09 00" in sent)
        assertFalse(read("*607" to "*!").blocks.single().listRead)
    }
    @Test fun manX200MustBeChosenSeparatelyFromTheBaseTruck(){
        val truck=miniDriverIndex.keys.single{it.maker=="MAN"}
        for(model in listOf("TGX","TGS")){
            val variants=miniDriverIndex.getValue(truck).flatMap{it.plans[2016].orEmpty()}
            val plan=variants.single{it.truck?.model?.startsWith(model+" · X200")==true}
            assertEquals(MiniDriverStep.Network(CdpJ1939Route.CAN_6_14_250,"MAN_X200_J1939_614_250"),plan.primary.single())
            assertTrue(plan.current())
            assertTrue("X200" in plan.requirement && "250" in plan.requirement)
            assertFalse(variants.any{it.truck?.model==model && it.primary==plan.primary})
        }
    }
    @Test fun volvoConnectsToTheTwoRecordedEndpointsInSeparateSessions(){
        val engine=CdpBtBenchProfile.VOLVO_FH4_ENGINE
        val ebs=CdpBtBenchProfile.VOLVO_FH4_EBS
        fun attempt(p:CdpBtBenchProfile)=CdpFieldRead.attempt(p,{cmd,_->
            when(cmd){
                p.opening->if(p==engine)"*98 241 145 49 50" else "*255"
                p.closing->"*1"
                "*203"->"*0 2447"
                else->error(cmd)
            }
        },{})
        val rows=CdpFieldRead.pair{attempt(it)}.blocks
        assertEquals(2,rows.size)
        assertTrue(rows.first().responded && rows.first().linkOnly)
        assertFalse(rows.last().responded)
        assertTrue(rows.none{it.listRead})
        assertNull(rows.last().ecuIdentity)
    }

    @Test fun noUnsupportedOrRepeatedPidAndNoFallbackOnBadStandard(){
        val pid="*608 02 01 1C"
        val mask="*608 02 01 00"
        read(mask to "*01 41 00 08 00 00 00")
        assertFalse(sent.any{it in setOf(pid,"*608 02 01 01","*608 02 01 0C")})
        val yes=read(mask to "*01 41 00 00 00 00 10",pid to "*01 41 1C 15")
        assertEquals(1,sent.count{it==pid})
        assertTrue("WWH-OBD" in yes.blocks.single().ecuIdentity.orEmpty())
        for(bad in listOf("*FF","*02 41 1C 15","*01 41 1D 15","*01 41 1C 15 00")){
            val row=read(pid to bad).blocks.single()
            assertTrue(row.listRead && row.codes.size==1)
            assertFalse("*608 02 09 00" in sent)
            assertFalse("WWH-OBD" in row.ecuIdentity.orEmpty())
        }
        val failed=read(pid to "timeout")
        assertTrue(failed.transportIssue && !failed.blocks.single().complete)
        assertEquals(pid,sent.last())
        assertTrue("P0650" in failed.message)
        read("*608 02 01 01" to "*FF")
        assertFalse(pid in sent || "*608 02 01 0C" in sent)
        read(mask to "*01 41 00 FF FF FF FF")
        assertFalse(pid in sent || "*608 02 01 01" in sent)
    }
}
