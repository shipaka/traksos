package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniObdCanTest {
    private val stored="*01 43 09 06 50 C0 01 20 4D 20 63 20 3F 19 50 19 51 19 56 19 57"
    private val pending="*01 47 06 06 50 C0 01 20 4D 20 63 D1 40 20 3F"
    private val replies=mapOf("*203" to "*0 2447","*20A" to "*CDP+","*200" to "*123456",
        "*201" to "*3201","*60b" to "*128","*60bc" to "*121",
        "*650" to "*1","*652_9_8" to "*ISO 15765-4 (CAN 29-250)",
        "*608 02 01 00" to "*01 41 00 D8 3A 00 11","*608 01 03" to stored,
        "*608 01 07" to pending,"*607" to "*1")
    private val sent=mutableListOf<String>()
    private fun replay(overrides:Map<String,String> = emptyMap(),vehicle:MiniObdVehicle=MiniObdVehicle.ACTROS):MiniBenchResult {
        sent.clear()
        return MiniObdCan.run(vehicle,true,{cmd,_->
            sent.add(cmd)
            val rx=overrides[cmd] ?: replies[cmd] ?: throw AssertionError(cmd)
            if(rx=="timeout")throw java.io.IOException()
            rx
        },{},{})
    }
    @Test fun yamzChoosesOneFaultReadOnlyAfterAnExactProtocolReply(){
        val y=MiniObdVehicle.YMZ_AUTO
        val dm1="*608V00_FE_CA"
        val sae=mapOf("*652_9_8" to "*SAE J1939-21",dm1 to "*00 00 FF 6E 00 03 02 FF FF")
        val iso=replay(vehicle=y)
        assertTrue(iso.blocks.single().complete)
        assertEquals(listOf("*608 02 01 00","*608 01 03","*608 01 07"),sent.filter{it.startsWith("*608")})
        val report=replay(sae,y)
        assertEquals(MiniBenchOutcome.SPP_CONNECTED,report.outcome)
        val plan=MiniRouteCatalog.models.first{it.pick.make=="МАЗ" && it.pick.model=="5340С3-520-000"}
            .active.first().plans.single{it.socket!=null}
        val meter=MiniDriverProgress(plan,plan.primary)
        assertFalse(meter.missing(plan.primary.single(),report))
        assertFalse(meter.missing(plan.primary.single(),iso))
        val block=report.blocks.single()
        assertTrue(block.complete && block.id=="EOBD_6_14/0")
        assertTrue(block.codes.size==1 && 110 in block.faultSpns && block.storedResult==null)
        assertEquals(listOf("*650","*652_9_8",dm1,"*607","*203"),sent.dropWhile{it!="*650"})
        assertFalse(sent.any{it.startsWith("*65B")})
        assertEquals(block,replay(sae+(dm1 to "*0 0 255 110 0 3 2 255 255"),y).blocks.single())
        assertEquals(MiniBenchOutcome.FAILED,replay(sae+(dm1 to "*10 10 10 10 10 10 10"),y).outcome)
        assertEquals(MiniBenchOutcome.SPP_NO_ECU_DATA,replay(sae+(dm1 to "*#"),y).outcome)
        replay(sae,MiniObdVehicle.OTHER)
        assertFalse(sent.any{it.startsWith("*608")})
        for(bad in listOf("*SAE J1939-21 extra","*SAE J1939","*1","*FF","*ISO 15765-4 (CAN 11-125)")){
            replay(mapOf("*652_9_8" to bad),y)
            assertFalse(sent.any{it.startsWith("*608")})
        }
        for(bad in listOf("*#","*FF","00 00 FF 6E 00 03 02 FF FF","*00 00 FF","*00 00 FF 6E 00 03 02 FF FF&#")){
            val r=replay(sae+(dm1 to bad),y)
            assertFalse(r.blocks.any{it.complete})
            assertEquals(listOf(dm1),sent.filter{it.startsWith("*608")})
        }
        assertFalse(replay(sae+("*607" to "*FF"),y).blocks.single().complete)
        val timeout=replay(sae+(dm1 to "timeout"),y)
        assertTrue(timeout.transportIssue)
        assertEquals(dm1,sent.last())
    }

    @Test fun actrosReplay(){
        val result=replay()
        assertEquals(result.message,MiniBenchOutcome.SPP_CONNECTED,result.outcome)
        assertEquals(listOf("*650","*652_9_8","*608 02 01 00","*608 01 03","*608 01 07","*607","*203"),sent.dropWhile{it!="*650"})
        assertEquals(listOf("P0650","U0001","P204D","P2063","P203F","P1950","P1951","P1956","P1957"),MiniObdCan.codes(stored,3))
        assertEquals(listOf("P0650","U0001","P204D","P2063","U1140","P203F"),MiniObdCan.codes(pending,7))
        assertTrue("Сохранённые · 9" in result.message && "Ожидающие · 6" in result.message)
    }
    @Test fun denyUnknownOrStaleFrames(){
        for(rx in listOf("*1","*255","*ISO 15765-4 (CAN 29-125)","*J1939","*ISO 15765-4 (CAN 29-250) extra")){
            assertEquals(MiniBenchOutcome.SPP_NO_ECU_DATA,replay(mapOf("*652_9_8" to rx)).outcome)
            assertFalse(sent.any{it.startsWith("*608")})
        }
        for(rx in listOf("*1","*01 41 01 D8 00 00 11","*01 41 00 00 00 00 00","*01 41 00 D8")){
            replay(mapOf("*608 02 01 00" to rx))
            assertFalse("*608 01 03" in sent)
        }
        for(rx in listOf("*FF","*01 43 01","*01 43 00 00 00","*01 43 01 00 00",pending,"*02 43 00","*01 43 +0")){
            assertNull(MiniObdCan.codes(rx,3))
        }
        assertEquals(emptyList<String>(),MiniObdCan.codes("*01 43 00",3))
    }
    @Test fun isoVariantsAndFawRestriction(){
        for(p in listOf("11-250","11-500","29-250","29-500")){
            val answer=mapOf("*652_9_8" to "*ISO 15765-4 (CAN "+p+")")
            assertEquals(MiniBenchOutcome.SPP_CONNECTED,replay(answer,MiniObdVehicle.OTHER).outcome)
            replay(answer,MiniObdVehicle.FAW_J7)
            assertEquals(p=="29-500","*608 01 03" in sent)
        }
    }
    @Test fun partialResultsRetained(){
        val interrupted=replay(mapOf("*608 01 07" to "timeout"))
        assertTrue(interrupted.transportIssue && "P0650" in interrupted.message && "U1140" !in interrupted.message)
        assertEquals("*608 01 07",sent.last())
        val badClose=replay(mapOf("*607" to "*!"))
        assertTrue(badClose.transportIssue && "P0650" in badClose.message)
        val missing=replay(mapOf("*608 01 07" to "*FF"))
        assertTrue("неполный" in missing.message && "список пуст" !in missing.message)
    }
    @Test fun confirmationBeforeTxAndSeparateVehicleScope(){
        assertThrows(IllegalArgumentException::class.java){
            MiniObdCan.run(MiniObdVehicle.OTHER,false,{cmd,_->throw AssertionError(cmd)},{},{})
        }
        fun truck(make:String,model:String,year:Int)=MiniSelectedRead.truck(
            VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,year,null)!!
        val mercedes=truck("Mercedes-Benz","Actros MP3",2012)
        assertEquals(MiniObdVehicle.ACTROS,MiniObdVehicle.offer(mercedes))
        assertNull(MiniObdVehicle.offer(mercedes.forSystem(TruckSystem.BRAKES)))
        assertNull(MiniObdVehicle.offer(truck("Volvo","FH4",2019)))
        assertNull(MiniObdVehicle.offer(truck("FAW","J6",2023)))
        assertEquals(MiniObdVehicle.FAW_J6V,MiniObdVehicle.offer(truck("FAW","J6V · LNG CA6SM4 · J1939 CAN2",2023)))
        assertNull(MiniObdVehicle.offer(truck("Isuzu","NQR",2011)))
        assertTrue(MiniObdVehicle.entries.all{it.events().all{e->e.matches(Regex("[A-Z0-9_]{1,64}"))}})
    }

    @Test fun exact11BitProfileRejectsDifferentWidthsAndSpeedsBeforeProbing(){
        val v=MiniObdVehicle.DIAGRAM_11_500
        for(rate in listOf("29-500","11-250","29-250","11-500")){
            val result=replay(mapOf("*652_9_8" to "*ISO 15765-4 (CAN "+rate+")"),v)
            val valid=rate=="11-500"
            assertEquals(valid,result.blocks.any{it.complete})
            assertEquals(if(valid)listOf("*608 02 01 00","*608 01 03","*608 01 07") else emptyList<String>(),
                sent.filter{it.startsWith("*608")})
        }
        replay(mapOf("*652_9_8" to "*ISO 15765-4 (CAN 11-500)","*608 02 01 00" to "*FF"),v)
        assertEquals(listOf("*608 02 01 00"),sent.filter{it.startsWith("*608")})
    }

    @Test fun applicationsReuseOnlyTheConfirmedReadCommands(){
        val rates=mapOf(
            MiniObdVehicle.EU_HD_250 to setOf("11-250","29-250"),
            MiniObdVehicle.EU_HD_AUTO to setOf("11-250","29-250","11-500","29-500"),
            MiniObdVehicle.US_DIESEL to setOf("11-500"),
            MiniObdVehicle.CA_PERMANENT to setOf("11-500","29-500"),
            MiniObdVehicle.DIAGRAM_500 to setOf("11-500","29-500"),
            MiniObdVehicle.DAILY_12 to setOf("29-250"),
            MiniObdVehicle.JUMPER_13 to setOf("29-500"),
            MiniObdVehicle.SPRINTER_906 to setOf("11-500"),
            MiniObdVehicle.TRANSIT to setOf("11-500"),
            MiniObdVehicle.MASTER_M9T to setOf("11-500"),
            MiniObdVehicle.VOLVO_V5 to setOf("11-500","29-500"),
            MiniObdVehicle.MACK_V4 to setOf("11-500","29-500"))
        assertEquals(rates.keys,MiniObdApplications.applications.map{it.profile}.toSet())
        for((vehicle,allowed) in rates){
            for(channel in listOf("11-250","11-500","29-250","29-500")){
                val answer=mapOf("*652_9_8" to "*ISO 15765-4 (CAN "+channel+")",
                    "*608 01 03" to "*01 43 00","*608 01 07" to "*01 47 00","*608 01 0A" to "*01 4A 00")
                val r=replay(answer,vehicle)
                val tail=sent.dropWhile{it!="*650"}
                val expected=if(channel in allowed) listOf("*608 02 01 00","*608 01 03","*608 01 07")+listOfNotNull(if(vehicle==MiniObdVehicle.CA_PERMANENT)"*608 01 0A" else null) else emptyList()
                assertEquals(vehicle.name+channel,listOf("*650","*652_9_8")+expected+listOf("*607","*203"),tail)
                assertEquals(if(channel in allowed)MiniBenchOutcome.SPP_CONNECTED else MiniBenchOutcome.SPP_NO_ECU_DATA,r.outcome)
                if(channel in allowed){
                    val bad=replay(answer+("*608 02 01 00" to "*01 41 00 00 00 00 00"),vehicle)
                    assertEquals(MiniBenchOutcome.SPP_NO_ECU_DATA,bad.outcome)
                    assertFalse("*608 01 03" in sent)
                }
            }
            replay(mapOf("*652_9_8" to "*J1939"),vehicle)
            assertFalse(sent.any{it.startsWith("*608")})
        }
    }
    @Test fun liveObdDriverCards(){
        val row=replay().blocks.single{it.id=="OBD_ENGINE"}
        val cards=row.codes.indices.map{requireNotNull(miniDriverFault(row,it))}
        assertEquals(15,cards.size)
        assertEquals(10,cards.map{it.code}.distinct().size)
        assertEquals(9,cards.count{it.status=="Сохранённая"})
        assertEquals(6,cards.count{it.status=="Ожидает подтверждения"})
        cards.forEach{
            assertNotNull(it.code,row.obdDescriptions[it.code])
            assertEquals(row.obdDescriptions[it.code],it.description)
        }
        assertTrue("пустой бак" in cards.single{it.code=="P1950"}.description)
        assertTrue("Нет связи" in cards.single{it.code=="U1140"}.description)
        val partial=replay(mapOf("*608 01 07" to "timeout")).blocks.single()
        assertFalse(partial.complete)
        assertEquals(9,partial.codes.size)
        assertEquals("Сохранённая",miniDriverFault(partial,0)?.status)
        assertFalse("U1140" in partial.obdDescriptions)
    }

    @Test fun genericObdAcrossEveryProfile(){
        for(profile in MiniObdVehicle.entries){
            val labels=MiniObdCan.descriptions(profile,listOf("P0650","U0001","P1950","U1140"))
            assertTrue(profile.name,labels.keys.containsAll(listOf("P0650","U0001")))
            if(profile!=MiniObdVehicle.ACTROS){
                assertFalse(labels["P1950"].orEmpty().contains("пустой бак AdBlue"))
                assertFalse(labels["U1140"].orEmpty().contains("Конкретный узел"))
            }
        }
    }

    @Test fun permanentListHasItsOwnStatusAndOnlyFollowsTwoValidLists(){
        val v=MiniObdVehicle.CA_PERMANENT
        val reply=mapOf("*652_9_8" to "*ISO 15765-4 (CAN 11-500)","*608 01 03" to "*01 43 01 01 23",
            "*608 01 07" to "*01 47 00","*608 01 0A" to "*01 4A 01 01 23")
        val row=replay(reply,v).blocks.single()
        assertTrue(row.complete)
        assertEquals(listOf("P0123\nСохранённая","P0123\nПостоянная"),row.codes)
        assertEquals("Постоянная",miniDriverFault(row,1)?.status)
        assertTrue(row.origins.last().method.endsWith("0A"))
        for(bad in listOf("*01 47 00","*01 4A 01","*01 4A 01 FF FF","*01 4A 01 00 00","*FF","timeout")){
            val partial=replay(reply+("*608 01 0A" to bad),v).blocks.single()
            assertFalse(partial.complete)
            assertEquals(row.codes.take(1),partial.codes)
            if(bad=="timeout")assertEquals("*608 01 0A",sent.last())
        }
        replay(reply+("*608 01 07" to "*FF"),v)
        assertFalse("*608 01 0A" in sent)
        for(bad in listOf("*608 02 01 00" to "*01 41 00 FF FF FF FF","*608 01 03" to "*01 43 01 FF FF",
            "*608 01 07" to "*01 47 02 01 23 01 23")){
            replay(reply+bad,v)
            assertFalse("*608 01 0A" in sent)
        }
        replay(reply,MiniObdVehicle.DIAGRAM_500)
        assertFalse("*608 01 0A" in sent)
    }
}
