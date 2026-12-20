package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class Mp3PrecheckTraceTest {
    // Consecutive lines from USB captures A (first three) and B, with original frame numbers.
    private val chains=listOf(
        "38570:*644_07_81_BA_F2_3E|38710:*2|39090:*608_83_BA_F2_22_F1_86|39130:*98 241 134 0 20 70 18 88 0 20 23 18 8 4 1 0 20 1 20|39362:*607_81_BA_F2_82|39404:*1|39408:*203|39414:*0 2469|39714:*203|39726:*0 2471|39730:*644_07_81_BA_F2_3E|39870:*2|40310:*203|40322:*1 2468|40330:*608_84_BA_F2_18_02_FF_FF|40396:*88 5 64 68 101 65 68 229 16 35 38 178 35 37 160 97 37",
        "54104:*64B_07_87_A8_F2_3E_FF_FF_FF_FF_FF_FF|54294:*2|54674:*608_87_A8_F2_21_03_FF_FF_FF_FF_FF|54752:*97 3 57 50 13 245 1|54756:*608_87_A8_F2_21_03_FF_FF_FF_FF_FF|54838:*97 3 57 50 13 245 1|54882:*607_87_A8_F2_82_FF_FF_FF_FF_FF_FF|54986:*1|54988:*203|54996:*0 2446|55152:*203|55164:*0 2446|55180:*64B_07_87_A8_F2_3E_FF_FF_FF_FF_FF_FF|55614:*2|56056:*203|56068:*1 2445|56072:*609_114_3_87_A8_F2_A1_FF_FF_FF_FF_FF_FF|56236:*34 225 63 27 64 0 2 4 64 0 84 15 64 0 39 6 66 0 28 4 66 0 60 29 64 0 10 15 0 4 25 9 1 105",
        "64712:*644_07_81_A4_F2_3E|64934:*2|65316:*608_87_A4_F2_21_03_FF_FF_FF_FF_FF|65398:*97 3 10 3 14 255 255|65412:*607_81_A4_F2_82|65456:*1|65460:*203|65472:*0 2446|65552:*203|65564:*0 2445|65570:*644_07_87_A4_F2_3E_FF_FF_FF_FF_FF_FF|65746:*2|66394:*203|66404:*1 2446|66418:*609_114_3_87_A4_F2_A1_FF_FF_FF_FF_FF_FF|66510:*6 225 43 40 66 0",
        "14274:*64B_07_87_A8_F2_3E_FF_FF_FF_FF_FF_FF|14522:*2|14908:*608_87_A8_F2_21_03_FF_FF_FF_FF_FF|15004:*97 3 57 50 13 245 1|15227:*608_87_A8_F2_21_03_FF_FF_FF_FF_FF|15342:*97 3 57 50 13 245 1|15404:*607_87_A8_F2_82_FF_FF_FF_FF_FF_FF|15490:*1|15492:*203|15506:*0 2543|15632:*203|15644:*0 2545|15650:*64B_07_87_A8_F2_3E_FF_FF_FF_FF_FF_FF|15844:*2|16292:*203|16304:*1 2552|16310:*609_114_3_87_A8_F2_A1_FF_FF_FF_FF_FF_FF|16452:*22 225 67 21 64 0 63 27 64 0 84 15 64 0 28 4 66 0 39 9 66 0",
        "47540:*644_07_81_A4_F2_3E|47746:*2|48132:*608_87_A4_F2_21_03_FF_FF_FF_FF_FF|48218:*97 3 10 3 14 255 255|48232:*607_81_A4_F2_82|48276:*1|48278:*203|48286:*0 2541|48372:*203|48384:*0 2543|48390:*644_07_87_A4_F2_3E_FF_FF_FF_FF_FF_FF|48582:*2|48910:*203|48922:*1 2542|48924:*609_114_3_87_A4_F2_A1_FF_FF_FF_FF_FF_FF|49044:*2 225",
        "68364:*644_07_81_15_F2_3E|68514:*2|68894:*608_83_15_F2_22_F1_86|68956:*98 241 134 0 84 70 54 33 9 18 49 17 8 1 6 0 20 1 20|68972:*607_81_15_F2_82|69016:*1|69018:*203|69026:*0 2542|69066:*203|69080:*0 2544|69084:*644_07_81_15_F2_3E|69238:*2|69560:*203|69572:*1 2542|69578:*608_84_15_F2_18_02_FF_FF|69652:*88 0",
        "74614:*644_07_81_89_F2_3E|75094:*2|75610:*608_87_89_F2_21_03_FF_FF_FF_FF_FF|75716:*97 3 19 49 13 6 70|75734:*607_81_89_F2_82|75782:*1|75784:*203|75798:*0 2549|75948:*203|75960:*0 2550|75968:*644_07_81_89_F2_3E|76116:*2|76530:*203|76544:*1 2542|76554:*609_114_3_87_89_F2_A1_FF_FF_FF_FF_FF_FF|76724:*2 225",
        "132546:*64B_07_81_02_F2_3E|132770:*2|133226:*608_87_02_F2_21_03_FF_FF_FF_FF_FF|133390:*97 3 59 49 13 1 144|133444:*607_81_02_F2_82|133502:*1|133504:*203|133516:*0 2540|133668:*203|133680:*0 2543|133686:*64B_07_87_02_F2_3E_FF_FF_FF_FF_FF_FF|133874:*2|134202:*203|134214:*1 2548|134220:*609_115_3_87_02_F2_A1_FF_FF_FF_FF_FF_FF|134348:*12 225 5 8 66 0 255 40 41 1 1 255",
        "144042:*644_07_81_BA_F2_3E|144338:*2|144784:*608_83_BA_F2_22_F1_86|144854:*98 241 134 0 20 70 18 88 0 20 23 18 8 4 1 0 20 1 20|144872:*607_81_BA_F2_82|144922:*1|144926:*203|144938:*0 2540|145272:*203|145286:*0 2543|145290:*644_07_81_BA_F2_3E|145434:*2|145764:*203|145776:*1 2540|145782:*608_84_BA_F2_18_02_FF_FF|145854:*88 3 112 68 99 113 68 99 21 64 37",
    ).map { chain -> chain.split('|').map { it.substringBefore(':').toInt() to it.substringAfter(':') } }
    private fun replay(index:Int,breakAt:Int=-1,replaceAt:Int=-1,value:String="",other:Int=-1,
                       regress:Int=-1,reverse:Int=-1):List<String>{
        val trace=UsbSessionTrace()
        chains[index].forEachIndexed { i,(frame,text) ->
            if(i==breakAt)trace.boundary("1/5")
            trace.line(if(i==other)"1/9" else "1/5",i%2==0,
                if(i==replaceAt)value else text,if(reverse==i)1 else frame,
                if(regress==i)0L else frame.toLong())
        }
        return trace.rows()
    }
    private fun List<String>.paired()=filter { "Предварительный опрос и первый список" in it }

    @Test fun firstListsFromBothCaptures(){
        assertEquals(9,chains.size)
        chains.forEachIndexed { i,lines ->
            val evidence=replay(i).paired().single()
            assertTrue("TX "+lines.first().first+" → TX "+lines[lines.lastIndex-1].first+" · RX "+lines.last().first in evidence)
            assertFalse("Закрытие подтверждено" in evidence)
        }
    }
    @Test fun noStitchingAcrossGapsDevicesAndReordering(){
        chains.forEachIndexed { i,lines ->
            for(j in 1..lines.lastIndex){
                assertTrue(replay(i,breakAt=j).paired().isEmpty())
                assertTrue(replay(i,other=j).paired().isEmpty())
                assertTrue(replay(i,regress=j).paired().isEmpty())
                assertTrue(replay(i,reverse=j).paired().isEmpty())
            }
        }
    }
    @Test fun noFalsePairAfterCorruption(){
        chains.forEachIndexed { i,lines ->
            for(j in lines.indices)assertTrue(replay(i,replaceAt=j,value="*255").paired().isEmpty())
            assertTrue(replay(i,replaceAt=lines.lastIndex-2,value="*0 2450").paired().isEmpty())
            assertTrue(replay(i,replaceAt=lines.lastIndex-4,value="*0 0").paired().isEmpty())
        }
        assertTrue(replay(3,replaceAt=5,value="*97 3 57 50 13 245 2").paired().isEmpty())
    }
    @Test fun refusalIsAttributedToTheObservedStage(){
        for(i in listOf(1,2,7)){
            val failed=replay(i,replaceAt=3,value="*!")
            assertTrue(failed.any { "отказ на опросе №1" in it })
            assertTrue(failed.paired().isEmpty())
            assertTrue(replay(i,replaceAt=chains[i].lastIndex,value="*!").any { "отказ на запросе списка" in it })
        }
    }
    @Test fun routeRejectionDoesNotBecomeAnAddressedRead(){
        val t=UsbSessionTrace()
        repeat(17){
            t.line("SPP №1",true,CdpJ1939Route.CAN_6_14_250.initCommand,it*2+1,it*2L)
            t.line("SPP №1",false,"*!",it*2+2,it*2L+1)
        }
        assertTrue("Отказы 65B · 17" in t.rows().first())
        assertTrue(t.rows().paired().isEmpty())
        assertTrue(t.faults.rows().isEmpty())
    }
}
