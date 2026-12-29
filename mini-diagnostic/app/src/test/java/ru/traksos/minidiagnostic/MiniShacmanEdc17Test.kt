package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniShacmanEdc17Test {
    @Test fun lookup(){
        val db=MiniShacmanEdc17
        assertEquals(359,db.rows.size)
        assertEquals(345,db.rows.count{it.mil.isNotBlank()})
        for(r in db.rows){
            assertEquals(r.shortText(),db.find(r.spn,r.fmi))
            assertTrue(db.manual("SHACMAN "+r.code)!!.contains(r.shortText()))
            assertTrue(r.spn in 1..524286 && r.fmi in 0..31)
        }
        assertEquals(5,db.manual("EDC17 MIL 237")!!.lines().size)
        assertNull(db.manual("P0045"))
        assertNull(db.manual("WISE15C P0045"))
        assertNull(db.find(3597,3))
        assertTrue(MiniLocalCodes.lookup(MiniDtcQuery(false,"Шакман p0045"))!!.contains("обрыв"))
        assertTrue(MiniWabcoProfile.SHACMAN.display(MiniDtcQuery(true,"1188"))!!.contains("P0047"))
        assertFalse(MiniLocalCodes.variants(1188,5,TruckSystem.BRAKES).orEmpty().contains("SHACMAN"))
    }
}
