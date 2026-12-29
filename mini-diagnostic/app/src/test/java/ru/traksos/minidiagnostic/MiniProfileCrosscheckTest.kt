package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniProfileCrosscheckTest {
    @Test fun lookupWithoutChangingTransport(){
        val notes=MiniProfileIndex.rows.filter{it.crosscheck.isNotEmpty()}
        assertEquals(30,notes.size)
        assertFalse(notes.any{it.excluded})
        val volvo=notes.filter{it.make=="Volvo"}
        assertEquals(9,volvo.size)
        assertTrue(volvo.all{it.connection.requestId==null && it.opening.isEmpty()})
        assertEquals(3,MiniProfileIndex.find("1F41FFF2").size)
        assertEquals("1F40F210",MiniProfileIndex.find("1F4110F2").single().key)
        val acm=MiniProfileIndex.find("1F4011F2")
        assertEquals(2,acm.size)
        assertTrue(acm.all{it.key=="1F40F211" && it.crosscheck.contains("Расхождение")})
        assertEquals(2,MiniProfileIndex.find("A176 LPOS").size)
        assertEquals(2,MiniProfileIndex.find("TGX AS Tronic").count{it.make=="ZF"})
        assertTrue(MiniProfileIndex.find("TGS EBS").any{it.state=="conflict" && it.opening.isEmpty()})
    }
}
