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

    @Test fun allSharedAddressesKeepTheThreeAmbiguousSimPairs(){
        val ids="10 11 18 20 21 22 23 24 26 28 30 40 41 50 51 52 53 60 61 62 63 80 98 A0 A1 A2 C0 E6 EE".split(" ")
        for(id in ids){
            val start=open.replace("10F2",id+"F2").replace("F210","F2"+id)
            pair(start+"19_02_01","*89 2 255 1 2 3 1")
            pair("*607","*1")
            val result=routes.faults().last()
            assertTrue("18DAF2$id" in result && "активная" in result && "закрытие TX" in result)
            assertEquals(id in listOf("28","51","52"),"SIM 1/2" in result)
        }
        assertEquals(29,routes.faults().size)
        assertEquals(3,routes.faults().count{"SIM 1/2" in it})
    }
    @Test fun maskedListNeedsIntersectingSupportAndStatus(){
        pair(open+"19_02_00",uds)
        pair(open+"19_02_01",uds)
        pair(open+"19_02_08","*89 2 1")
        assertTrue(routes.faults().isEmpty())
        pair(open+"22_F1_90","*98 241 144 65")
        pair("*608_19_02_08",uds)
        assertTrue("сохранённая" in routes.faults().single())
    }
    @Test fun allSixteenManOpeningsMatchOnlyTheirOwnListFormat(){
        val short="10 21 38 9A 9C A8 FB 14 2D D0 61".split(" ")
        val longIds="20 98 31 1B 2C".split(" ")
        for(id in short+longIds){
            val start=when{
                id=="61" -> "*64B_03_83_61_F0_30_3E_01"
                id in short -> "*64B_03_81_${id}_F0_3E"
                else -> "*64B_03_80_${id}_F0_01_3E"
            }
            val compact=manList.replace("_10_","_${id}_")
            val extended="*608_80_${id}_F0_04_18_02_FF_FF"
            pair(start,"*2")
            pair(if(id in short)extended else compact,"*88 0")
            pair(start,"*2")
            pair(if(id in short)compact else extended,"*88 1 3 13 229")
            pair(if(id in short)manEnd.replace("_10_","_${id}_") else "*607_80_${id}_F0_01_82","*1")
            val result=routes.faults().last()
            assertTrue("поле $id" in result && "030D/E5" in result && "закрытие TX" in result)
        }
        assertEquals(16,routes.faults().size)
    }
}
