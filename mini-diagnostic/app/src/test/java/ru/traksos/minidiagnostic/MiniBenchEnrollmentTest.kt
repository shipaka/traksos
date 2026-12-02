package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
import java.io.ByteArrayInputStream

class MiniBenchEnrollmentTest {
    private val raw="TSMAUTH1".toByteArray(Charsets.US_ASCII)+ByteArray(16){(it+1).toByte()}+ByteArray(32){(it+32).toByte()}
    @Test fun exactFormatAndDeviceId(){
        val e=MiniBenchEnrollment.read(ByteArrayInputStream(raw))!!
        assertEquals("0102030405060708090a0b0c0d0e0f10",e.idHex())
        e.close()
        assertFalse(e.save())
    }
    @Test fun rejectsWrongMagicSizeAndZeroCredentials(){
        val wrong=raw.copyOf().also{it[0]=0}
        val zeroId=raw.copyOf().also{it.fill(0,8,24)}
        val zeroKey=raw.copyOf().also{it.fill(0,24,56)}
        for(b in listOf(wrong,raw.copyOf(55),raw+byteArrayOf(0),zeroId,zeroKey))
            assertNull(MiniBenchEnrollment.read(ByteArrayInputStream(b)))
    }
}
