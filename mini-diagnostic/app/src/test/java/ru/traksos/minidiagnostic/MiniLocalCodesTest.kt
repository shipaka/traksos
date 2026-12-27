package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniLocalCodesTest {
    @Test fun scopedScania() {
        val scopes=MiniScaniaFaultReference
        for((scope,count) in listOf(scopes.coo to 100,scopes.icl to 22)){
            val rows=(1..999).mapNotNull{MiniLocalCodes.scania(scope,it.toString())}
            assertEquals(count,rows.size)
            for(row in rows){
                assertNull(MiniScaniaFieldCandidates.find(scope,row.number))
                val shown=requireNotNull(scopes.display(scope,"Код "+row.number+"\nRAW"))
                assertTrue(shown.contains(row.meaning) && shown.endsWith("RAW"))
                assertNull(MiniLocalCodes.scania(scopes.ems,row.number))
            }
        }
        fun find(s:String)=MiniLocalCodes.lookup(MiniDtcQuery(false,s))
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
}
