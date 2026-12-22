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
}
