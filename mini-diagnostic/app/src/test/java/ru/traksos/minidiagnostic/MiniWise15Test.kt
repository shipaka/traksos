package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniWise15Test {
    @Test fun lookup(){
        val db=MiniWise15
        assertEquals(206,db.rows.size)
        for(r in db.rows){
            assertEquals(r.shortText(),db.find(r.spn,r.fmi))
            assertTrue(db.manual("WISE15C "+r.code)!!.contains(r.shortText()))
            assertTrue(r.spn in 1..524286 && r.fmi in 0..31)
        }
        assertNull(db.manual("P0090"))
        assertNull(db.manual("EDC17 P0090"))
        assertNull(db.find(572,3))
        assertTrue(MiniLocalCodes.lookup(MiniDtcQuery(false,"Шакман P0090"))!!.contains("WISE15C"))
        assertTrue(MiniWabcoProfile.WISE15C.display(MiniDtcQuery(true,"520264"))!!.contains("P2269"))
        assertFalse(MiniLocalCodes.variants(520264,11,TruckSystem.BRAKES).orEmpty().contains("WISE15C"))
    }
}
