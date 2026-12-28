package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniLocalCodesTest {
    @Test fun scopedScania() {
        val scopes=MiniScaniaFaultReference
        for((scope,count) in listOf(scopes.coo to 100,scopes.icl to 55)){
            val rows=(1..9999).mapNotNull{MiniLocalCodes.scania(scope,it.toString())}
            assertEquals(count,rows.size)
            for(row in rows){
                assertNull(MiniScaniaFieldCandidates.find(scope,row.number))
                val shown=requireNotNull(scopes.display(scope,"Код "+row.number+"\nRAW"))
                assertTrue(shown.contains(row.meaning) && shown.endsWith("RAW"))
                assertNull(MiniLocalCodes.scania(scopes.ems,row.number))
            }
        }
        fun find(s:String)=MiniLocalCodes.lookup(MiniDtcQuery(false,s))
        assertTrue(find("ICL 4194")!!.contains("дисплея"))
        assertTrue(find("ICL 550")!!.contains("массы"))
        assertNull(find("520"))
        assertNull(find("MAN COO 520"))
        assertTrue(find("COO 520")!!.contains("топлива"))
        assertTrue(find("Scania ICL 576")!!.contains("INFO"))
        assertTrue(find("EMS 4106")!!.contains("NOx"))
        assertTrue(find("EMS 4108")!!.contains("SCR"))
        assertTrue(find("COO 681")!!.contains("хладагента"))
        for(code in listOf(620,624,628,632))assertTrue(find("COO $code")!!.contains("высокое"))
    }

    @Test fun specificPairsOnly(){
        val n=(564..2622).sumOf{spn->(0..31).count{MiniLocalCodes.bendix(spn,it)!=null}}
        assertEquals(104,n)
        assertTrue(MiniLocalCodes.bendix(810,7)!!.contains("Перепутаны"))
        assertNull(MiniLocalCodes.bendix(795,3))
        assertNull(MiniLocalCodes.bendix(789,5))
        assertNull(MiniLocalCodes.lookup(MiniDtcQuery(true,"789","32")))
        val text=MiniLocalCodes.lookup(MiniDtcQuery(true,"789","2"))!!
        assertTrue(text.contains("Bendix") && text.contains("обрыв") && text.contains("слева"))
        assertFalse(MiniLocalCodes.lookup(MiniDtcQuery(true,"789"))!!.contains("FMI"))
    }

    @Test fun oemKeysStayScoped(){
        val brakes=TruckSystem.BRAKES
        val engine=TruckSystem.ENGINE
        assertNull(MiniLocalCodes.variants(789,5,engine))
        assertNull(MiniLocalCodes.variants(100,1,brakes))
        assertNull(MiniLocalCodes.variants(789,5,TruckSystem.UNKNOWN))
        assertTrue(MiniLocalCodes.variants(100,1,engine)!!.contains("Критически"))
        val text=MiniLocalCodes.variants(789,1,brakes)!!
        assertTrue(text.contains("12 В") && text.contains("Bendix"))
        assertTrue(MiniWabcoMbsp.find(789,5)!!.contains("Обрыв"))
        assertTrue(MiniWabcoMbsp.find(1067,5)!!.contains("или"))
        assertTrue(MiniWabcoMbsp.find(520516,10)!!.contains("ось 8 справа"))
        assertNull(MiniWabcoMbsp.find(520516,11))
        assertNull(MiniWabcoMbsp.find(524272,8))
        assertNull(MiniMaxxForce2010.find(651,6))
        assertTrue(MiniMaxxForce2010.find(651,5)!!.contains("открывающая"))
        assertTrue(MiniMaxxForce2010.find(3659,5)!!.contains("закрывающая"))
        assertEquals(452,listOf(627,629,639,701,702,703,704,705,706,789,795,523100,790,796,791,797,792,798,793,799,794,800,801,810,1066,1067,1068,1243,1351,1807,1808,1809,1810,3509,520210,520213,520214,520216,520240,520247,520272,520290,520310,520501,520502,520503,520504,520505,520506,520507,520508,520509,520510,520511,520512,520513,520514,520515,520516,520517,520520,520521,520522,520523,520524,520525,520526,520527,520530,520531,520532,520533,520534,520535,520536,520800,523000,523101,523102,523103,523104,523105,523106,523107,523108,523109,523110,523111,523112,523114,523115,523116,523117,523118,523119,524270,524271,524272).sumOf{n->(0..31).count{MiniWabcoMbsp.find(n,it)!=null}})
        assertEquals(211,listOf(27,51,91,94,100,102,105,108,110,111,132,158,164,172,173,175,190,191,521,593,596,597,609,628,629,636,637,639,651,3659,3387,652,3660,3388,653,3661,3389,654,3662,3390,655,3663,3391,656,3664,3392,679,931,974,1136,1189,1209,1231,1378,2623,2659,2791,2797,2798,3242,3246,4765,3251,3464,3471,3479,3480,3482,3509,3510,3511,3512,3556,3719,3936,4077,4192,4287,5456,5541,5543).sumOf{n->(0..31).count{MiniMaxxForce2010.find(n,it)!=null}})
    }
}
