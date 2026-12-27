package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniFamilyRoutesTest {
    private val routes=MiniFamilyRoutes()
    private var frame=0
    private val open="*668_1_500_18DA10F2_18DAF210_000_0_"
    private val uds="*89 2 255 1 2 3 8"
    private val scania="*66A_1_250_18DA00FA_18DAFA00_000_0"
    private fun send(tx:Boolean,text:String,device:String="A",delay:Long=0){
        frame++
        routes.feed(device,tx,text,frame,frame.toLong()+delay)
    }
    private fun pair(cmd:String,reply:String,device:String="A"){
        send(true,cmd,device)
        send(false,reply,device)
    }
    @Test fun firstRequestIsEmbeddedAndAckIsNotData(){
        pair(open+"19_02_FF","*256")
        pair("*608_19_02_FF",uds)
        assertTrue(routes.faults().isEmpty())
        pair(open+"19_02_FF",uds)
        assertTrue("010203" in routes.faults().single())
        assertTrue("18DAF210" in routes.routes().single())
        val notes=CdpTranscriptReview.review("TX "+open+"19_02_FF\nRX "+uds)!!.protocolNotes
        assertTrue(notes.any{"010203" in it})
    }
    @Test fun verifiedEchoDoesNotLeakIdentityOrCarryBetweenConnections(){
        pair(open+"22_F1_90","*98 241 145 65 66 67 68")
        pair("*608_19_02_FF",uds)
        assertTrue(routes.faults().isEmpty())
        pair(open+"22_F1_90","*98 241 144 65 66 67 68")
        pair("*608_19_02_FF",uds,"B")
        assertTrue(routes.faults().isEmpty())
        pair("*608_19_02_FF",uds)
        pair("*607","*1")
        pair("*608_19_02_FF",uds)
        assertTrue("010203" in routes.faults().single())
        assertFalse(routes.routes().any{"65 66" in it || "ABCD" in it})
    }
    @Test fun wrongAddressUnlistedIdBadLengthMaskAndNegativeDoNotGiveZero(){
        for(bad in listOf(open.replace("10F2","11F2"),open.replace("10","FF"),open.replace("500","250"))){
            pair(bad+"19_02_FF",uds)
        }
        assertTrue(routes.routes().isEmpty())
        for(bad in listOf("*89 2 0","*89 2 255 1","*127 34 51","*87 0"))pair(open+"19_02_FF",bad)
        pair(open+"19_02_FF","*127 25 51")
        assertTrue("отрицательный ответ 33" in routes.faults().single())
    }
    @Test fun overlapTimeoutAndMismatchedDeviceDiscardAnswers(){
        send(true,open+"19_02_FF")
        send(true,open+"19_02_FF")
        send(false,uds)
        send(true,open+"19_02_FF")
        send(false,uds,delay=10_000_000L)
        send(true,open+"19_02_FF")
        send(false,uds,"B")
        assertTrue(routes.faults().isEmpty())
    }
    @Test fun scaniaRequiresIdentityButNotSpecificEngineVersion(){
        pair(scania,"*256")
        pair("*608_17_FF_FF","*87 0")
        pair("*608_1A_80","*90 128 65 66 67 68")
        pair("*608_17_FF_FF","*87 1 16 10 231 1 32 9 10 12 88 41")
        assertTrue("4106" in routes.faults().single())
    }
    @Test fun trailerRequiresOpeningSessionAndOrderedRecords(){
        pair("*66C_6E_125_0_4F0_4F1","*2")
        pair("*608_10_01","*80 1 255 255 255 255 255")
        pair("*606_1_A1_01","*225 254 198 12 143 0 255 225 1 198 12 2 1 255")
        pair("*606_1_A1_02","*225 255 255 255 255 255 255")
        pair("*606_1_A1_03","*225 255 255 255 255 255 255")
        assertTrue("143" in routes.faults().single())
    }
    @Test fun manRequiresExactHeaderAndNeverClaimsFaultList(){
        pair("*64B_07_81_10_F0_3E","*2")
        pair("*64B_03_81_2AA_F0_3E","*2")
        pair("*64B_03_81_10_F0_3E","*2")
        assertTrue("EDC7" in routes.routes().single())
        assertTrue(routes.faults().isEmpty())
    }

    @Test fun manCatalogMismatchStaysVisibleWithoutInventingAnAddress(){
        pair("*64B_03_81_2A_F0_3E","*2")
        assertTrue("ID 2AA и поле 2A различаются" in routes.routes().single())
        pair("*64B_03_81_14_F0_3E","*2")
        assertTrue("EDC7 C32" in routes.routes().last())
        pair("*608_17_FF_FF","*87 0")
        assertTrue(routes.faults().isEmpty())
    }

    @Test fun speedAndBothFullCanIdentifiersArePartOfTheFamily(){
        fun probe(speed:Int,tx:String,rx:String){
            pair("*66A_1_"+speed+"_"+tx+"_"+rx+"_000_0","*256")
            pair("*608_1A_80","*90 128 65 66 67 68")
            pair("*608_17_FF_FF","*87 0")
        }
        probe(250,"18DA55FA","18DAFA55")
        probe(500,"1CDA03FA","18DAFA03")
        probe(500,"1CDA03FA","1CDAFA0B")
        probe(500,"18DA03FA","18DAFA03")
        assertTrue(routes.routes().isEmpty())
        probe(500,"1CDA03FA","1CDAFA03")
        probe(500,"18DA00FA","18DAFA00")
        assertEquals(2,routes.routes().size)
        assertTrue(routes.routes().all{"500 кбит/с" in it})
        assertTrue(routes.faults().isEmpty())
        probe(250,"18DA03FA","18DAFA03")
        assertTrue("пустой список" in routes.faults().single())
    }

    @Test fun captured500ProbeAckDoesNotHideIdentificationRefusal(){
        for(id in listOf("18","1C")){
            val cmd="*66A_1_500_"+id+"DA00FA_"+id+"DAFA00_000_18DBFFFA_02_3E_80_FF_FF_FF_FF_FF_400"
            pair(cmd,"*256")
            pair("*608_1A_80","*! 0x02")
            pair("*608_17_FF_FF","*87 0")
            pair("*607","*1")
            assertTrue(routes.routes().any{id+"DAFA00" in it && "отказ идентификации" in it})
        }
        assertTrue(routes.faults().isEmpty())
    }

    // Synthetic input for the importer, not requests authorised for transmission.
    private val manOpen="*64B_03_81_10_F0_3E"
    private val manList="*608_84_10_F0_18_02_FF_FF"
    private val manEnd="*607_81_10_F0_82"
    @Test fun manListUsesAddressAndStatusWithoutClaimingIdentity(){
        pair(manOpen,"*2")
        pair(manList,"*88 1 3 13 229")
        val early=routes.faults().single()
        assertTrue("030D/E5" in early && "закрытие не подтверждено" in early)
        pair("*203","*1 2450")
        pair(manEnd,"*1")
        val result=routes.faults().single()
        assertTrue("открытие TX 1" in result && "закрытие TX 7 / RX 8" in result)
        pair(manList,"*88 0")
        assertEquals(listOf(result),routes.faults())
    }
    @Test fun explicitLengthAndAmbiguousSimRemainSeparate(){
        pair("*64B_03_80_20_F0_01_3E","*2")
        pair("*608_80_20_F0_04_18_02_FF_FF","*88 0")
        pair("*607_80_20_F0_01_82","*1")
        assertTrue("записей 0" in routes.faults().single())
        pair("*64B_03_81_2A_F0_3E","*2")
        pair(manList.replace("_10_","_2A_"),"*88 0")
        pair(manEnd,"*1")
        assertTrue("ID 2AA" in routes.faults().last())
        assertTrue("закрытие не подтверждено" in routes.faults().last())
    }
    @Test fun manRejectsWrongTargetTesterBodyAndMissingBytes(){
        for(bad in listOf(manList.replace("_10_","_20_"),manList.replace("F0","F2"),
                manList.replace("_84_","_80_"),manList+"_00")){
            pair(manOpen,"*2")
            pair(bad,"*88 0")
            pair(manList,"*88 0")
        }
        for(bad in listOf("*88 1","*88 0 0","*88 256","*255","*!")){
            pair(manOpen,"*2")
            pair(manList,bad)
        }
        pair(manOpen,"*!")
        pair(manList,"*88 0")
        assertTrue(routes.faults().isEmpty())
    }
    @Test fun directUdsReadAndClosingMustShareOneSession(){
        pair(open+"19_02_FF",uds)
        pair("*607","*1","B")
        assertTrue("закрытие не подтверждено" in routes.faults().single())
        pair("*607","*1")
        assertTrue("закрытие TX 5 / RX 6" in routes.faults().single())
        pair(open+"19_02_FF",uds)
        pair("*607","*!")
        assertTrue("закрытие не подтверждено" in routes.faults().last())
    }
    @Test fun newEchoAndLongGapInvalidateOldEvidence(){
        for(invalid in listOf("*98 241 145 33","*98 241 144 255 0 32")){
            pair(open+"22_F1_90","*98 241 144 65")
            pair("*608_22_F1_90",invalid)
            pair("*608_19_02_FF",uds)
        }
        pair(open+"22_F1_90","*98 241 144 65")
        send(true,"*608_19_02_FF",delay=11_000_000L)
        send(false,uds,delay=11_000_000L)
        assertTrue(routes.faults().isEmpty())
    }
    @Test fun newOpeningCannotCloseEarlierList(){
        pair(open+"22_F1_90","*98 241 144 65")
        pair("*608_22_F1_91","*98 241 145 66")
        pair("*608_19_02_FF",uds)
        pair(manOpen,"*2")
        pair(manList,"*88 0")
        pair(manEnd,"*1")
        val rows=routes.faults()
        assertEquals(2,rows.size)
        assertTrue("эхо TX 3" in rows.first() && "закрытие не подтверждено" in rows.first())
        assertTrue("закрытие TX 11 / RX 12" in rows.last())
    }

    @Test fun volvoOnlyNamesAreNotPromotedToSharedOrShortIdMatches(){
        for((id,title) in listOf("25" to "TPM","82" to "SEM")){
            val start=open.replace("10F2",id+"F2").replace("F210","F2"+id)
            pair(start+"19_02_FF",uds)
            pair("*607","*1")
            val row=routes.faults().last()
            assertTrue("Volvo · $title" in row && "18DAF2$id" in row)
            assertFalse("Renault" in row)
            pair(start.replace("18DAF2","1F40F2")+"19_02_FF",uds)
        }
        assertEquals(2,routes.faults().size)
    }
    @Test fun adapterAckNeverBecomesLegacyFaultEvidence(){
        pair(manOpen,"*2")
        pair("*66F_80_1C","*1")
        pair(manList,"*88 0")
        pair("*66F_8Z","*1")
        pair("*66F","*Wrong cable!")
        assertEquals(3,routes.routes().size)
        assertTrue("селектор 1C" in routes.routes()[1])
        assertTrue("отклонил кабель" in routes.routes().last())
        assertTrue(routes.faults().isEmpty())
    }
    @Test fun manIdentityAndNegativeResponseAreScoped(){
        pair(manOpen,"*2")
        pair("*608_82_10_F0_1A_80","*90 128 65 66")
        pair(manList,"*88 1 1 2 3")
        assertTrue("эхо TX 3" in routes.faults().single())
        pair(manList,"*127 24 49")
        assertTrue("ответ 31" in routes.routes().last())
        pair(manList,"*88 0")
        pair(manOpen,"*2")
        pair("*608_80_10_F0_04_18_02_FF_FF","*88 0")
        assertEquals(1,routes.faults().size)
    }
    @Test fun pid194UsesOnlyAnAdjacentAddressedRead(){
        pair("*66F_80","*1")
        pair("*608_00_C2","*194 5 12 179 7 42 100 ")
        val row=routes.faults().single()
        assertTrue("MID 128" in row && "SID 12 FMI 3" in row && "повторений 7" in row)
        assertTrue("PID 42 FMI 4" in row && "сохранённая" in row)
        pair("*608_00_C2","*194 0")
        assertEquals(1,routes.faults().size)
    }
    @Test fun rejectUnboundStaleAndBrokenTables(){
        for(opening in listOf("*66F","*66F_00","*66F_AC","*66F_FF","*66FN80")){
            pair(opening,"*1")
            pair("*608_00_C2","*194 0")
        }
        for(reply in listOf("*255","*194 1 4","*194 2 4 128","*194 0 0","*194 2 -1 32","*194 2 256 32","*195 0")){
            pair("*66F_80","*1")
            pair("*608_00_C2",reply)
        }
        pair("*66F_80","*1")
        send(true,"*608_00_C2",delay=11000000)
        send(false,"*194 0",delay=11000000)
        assertTrue(routes.faults().isEmpty())
        pair("*66F_81","*1")
        pair("*608_00_C2","*194 0")
        assertTrue("пустая таблица" in routes.faults().single())
    }
    @Test fun manWrongTargetDoesNotStartSession(){
        pair(manOpen,"*Wrong target")
        pair(manList,"*88 0")
        assertTrue("отклонил адрес" in routes.routes().single())
        assertTrue(routes.faults().isEmpty())
    }
    @Test fun exactLongFh4BenchRefusalIsVisibleAndDoesNotBecomeFaults(){
        for(profile in listOf(CdpBtBenchProfile.VOLVO_FH4_ENGINE,CdpBtBenchProfile.VOLVO_FH4_EBS)){
            pair(profile.opening,"*255")
            pair("*607","*1")
            pair("*608_19_02_FF",uds)
        }
        assertTrue(routes.faults().isEmpty())
        assertEquals(2,routes.routes().count{"данных ЭБУ нет, не ноль ошибок" in it})
        assertEquals(2,routes.routes().count{"закрытие TX" in it && "список ЭБУ не получен" in it})
        assertTrue(routes.routes().any{"18DAF210" in it})
        assertTrue(routes.routes().any{"18DAF228" in it})
        val review=CdpTranscriptReview.review("TX "+CdpBtBenchProfile.VOLVO_FH4_ENGINE.opening+"\nRX *255\nTX *607\nRX *1")!!
        assertTrue(review.protocolNotes.any{"18DAF210" in it && "не ноль ошибок" in it})
    }
    @Test fun longFh4OnlyExactOpeningAndF191EchoBindOfflineUds(){
        val long=CdpBtBenchProfile.VOLVO_FH4_ENGINE.opening
        for(bad in listOf(long.replace("18DAF210","18DAF211"),long.replace("_500_","_250_"),long.replace("_050_","_051_"))){
            pair(bad,"*98 241 145 65")
            pair("*608_19_02_FF",uds)
        }
        assertTrue(routes.routes().isEmpty())
        pair(long,"*98 241 144 65")
        pair("*608_19_02_FF",uds)
        assertTrue(routes.faults().isEmpty())
        // Synthetic positive fixture; the actual bench exchange was *255.
        pair(long,"*98 241 145 65")
        pair("*608_19_02_FF",uds)
        pair("*607","*1")
        assertTrue(routes.faults().single().contains("010203"))
        assertTrue(routes.faults().single().contains("закрытие TX"))
        pair(long,"*98 241 145 65")
        pair("*608_19_02_FF","*255")
        assertEquals(1,routes.faults().size)
        assertTrue(routes.routes().any{"нет данных, не ноль ошибок" in it})
    }
    private val f3Shape="*243 31 "+List(31){"1"}.joinToString(" ")
    private fun prefix(mid:String,table:String,close:String?=null){
        pair("*66F_$mid","*1")
        pair("*605T215","*215")
        pair("*605R03","*3")
        pair("*608_00_F3",f3Shape)
        pair("*203","*1")
        pair("*608_00_C2",table)
        if(close!=null)pair("*607",close)
    }
    @Test fun observedDemoPrefixAllowsOnlyBoundTableAndHonestClose(){
        // F3 values here are deliberately synthetic; real private payload not stored.
        prefix("88","*194 0","*94")
        prefix("A3","*194 0","*1")
        prefix("E8","*255","*25")
        assertEquals(2,routes.faults().size)
        assertTrue(routes.faults().all{"совпал префикс тестовой записи" in it && "источник не указан" in it && "пустая таблица" in it})
        assertTrue(routes.faults().first().contains("MID 136") && routes.faults().first().contains("закрытие не подтверждено"))
        assertTrue(routes.faults().last().contains("MID 163") && routes.faults().last().contains("закрытие TX"))
        assertTrue(routes.routes().any{"MID 232" in it && "не ноль ошибок" in it})
        assertTrue(routes.routes().any{"MID 232" in it && "закрытие не подтверждено" in it})
        val transcript="TX *66F_88\nRX *1\nTX *605T215\nRX *215\nTX *605R03\nRX *3\nTX *608_00_F3\nRX $f3Shape\nTX *203\nRX *1\nTX *608_00_C2\nRX *194 0\nTX *607\nRX *94"
        assertTrue(CdpTranscriptReview.review(transcript)!!.protocolNotes.any{"MID 136" in it && "закрытие не подтверждено" in it})
    }
    @Test fun demoPrefixRejectsWrongMidOrderShapeDeviceAndTime(){
        prefix("80","*194 0")
        pair("*66F_88_1C","*1");pair("*605T215","*215");pair("*605R03","*3");pair("*608_00_F3",f3Shape);pair("*608_00_C2","*194 0")
        pair("*66F_88","*1");pair("*605R03","*3");pair("*608_00_C2","*194 0")
        pair("*66F_88","*1");pair("*605T215","*215");pair("*608_00_C2","*194 0")
        pair("*66F_88","*1");pair("*605T215","*215");pair("*605R03","*3");pair("*608_00_F3",f3Shape.replace("243 31","243 30"));pair("*608_00_C2","*194 0")
        pair("*66F_88","*1");pair("*605T215","*215");pair("*605R03","*3");pair("*608_00_F3",f3Shape,"B");pair("*608_00_C2","*194 0")
        pair("*66F_88","*1");pair("*605T215","*215");pair("*605R03","*3");pair("*608_00_F3",f3Shape);pair("*203","*1")
        send(true,"*608_00_C2",delay=11_000_000L);send(false,"*194 0",delay=11_000_000L)
        pair("*66F_88","*1");pair("*605T215","*215");pair("*605R03","*3");pair("*608_00_F3",f3Shape);pair("*608_00_C2","*194 0")
        pair("*66F_88","*1");pair("*605T215","*215");pair("*605R03","*3");pair("*608_00_F3",f3Shape);pair("*203","*0 2400");pair("*608_00_C2","*194 0")
        assertTrue(routes.faults().isEmpty())
        // Existing direct adjacent path remains valid without a demo prefix.
        pair("*66F_80","*1");pair("*608_00_C2","*194 0");pair("*607","*1")
        assertTrue(routes.faults().single().contains("MID 128"))
    }
}
