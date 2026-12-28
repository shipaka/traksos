package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniBendix80Test {
    @Test fun lookup(){
        val db=MiniBendix80
        assertEquals(171,db.rows.map{it.spn to it.fmi}.distinct().size)
        for(r in db.rows){
            assertNotNull(db.find(r.spn,r.fmi))
            assertTrue(db.manual("EC80 "+r.blink)!!.contains(r.label))
        }
        assertNull(db.manual("2-3"))
        assertNull(db.manual("EC60 2-3"))
        assertTrue(MiniLocalCodes.lookup(MiniDtcQuery(false,"EC80 2-3"))!!.contains("SPN 789 / FMI 2"))
        assertTrue(MiniWabcoProfile.EC80.display(MiniDtcQuery(true,"789","2"))!!.contains("слева"))
        assertTrue(db.find(1056,5)!!.contains("общий провод"))
        assertTrue(db.find(1056,5)!!.contains("сброс"))
        assertFalse(MiniLocalCodes.variants(789,2,TruckSystem.ENGINE).orEmpty().contains(db.title))
    }
}
