package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniAllisonCumminsTest {
    @Test fun crossReference(){
        val db=MiniAllisonCummins
        assertEquals(251,db.rows.map{it.code}.distinct().size)
        for(r in db.rows){
            val prefix=if(r.series.isEmpty()) "Cummins FC " else "Allison "
            assertTrue(MiniLocalCodes.lookup(MiniDtcQuery(false,prefix+r.code))!!.contains(r.description()))
            for(k in "BCD")assertEquals(k in r.series,db.find(r.n,r.f,k)?.contains(r.description())==true)
            assertEquals(r.series.isEmpty(),db.find(r.n,r.f,null)?.contains(r.description())==true)
        }
        assertNull(db.manual("B161 C1313"))
        assertNull(db.manual("P0713"))
        assertNull(db.manual("Cummins 1899"))
        assertTrue(db.manual("камминз 143")!!.contains("FMI 18"))
        assertTrue(db.manual("C161 P088A")!!.contains("FMI 18"))
        assertTrue(db.manual("C161 P2789")!!.contains("FMI 1 ·"))
        assertTrue(db.find(91,8,'B')!!.contains("P1891"))
        assertTrue(db.find(91,8,'B')!!.contains("P1892"))
        assertTrue(db.find(639,9,null)!!.contains("FC 427"))
        assertTrue(db.find(639,9,null)!!.contains("FC 285"))
        assertTrue(db.variants(177,3,TruckSystem.BRAKES).isEmpty())
        assertTrue(MiniLocalCodes.variants(177,3,TruckSystem.TRANSMISSION)!!.contains("P0713"))
        assertTrue(MiniLocalCodes.variants(100,18,TruckSystem.ENGINE)!!.contains("FC 143"))
    }
}
