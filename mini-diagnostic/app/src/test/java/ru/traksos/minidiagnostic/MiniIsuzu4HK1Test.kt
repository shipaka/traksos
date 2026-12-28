package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniIsuzu4HK1Test {
    @Test fun scopedLookup(){
        val db=MiniIsuzu4HK1
        assertEquals(144,db.labels.size)
        for((code,label) in db.labels){
            assertTrue(MiniLocalCodes.lookup(MiniDtcQuery(false,"Isuzu $code"))!!.contains(label))
            assertTrue(db.fromBlock("Isuzu 4HK1-TC","Код $code")!!.contains(label))
            assertNull(db.fromBlock("Isuzu 6HK1",code))
            assertNull(db.manual(code))
        }
        assertTrue(db.manual("исузу p0087")!!.contains("ниже нормы"))
        assertTrue(db.manual("4HK1 U010C")!!.contains("турбины"))
        assertNull(db.fromBlock("4HK1","Активная · SPN 157 / FMI 18"))
        assertNull(db.fromBlock("4HK10","P0087"))
        assertNull(db.manual("Isuzu 6HK1 P0087"))
        assertNull(db.manual("4HK1 PFFFF"))
    }
}
