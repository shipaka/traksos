package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class AutocomFtdiPacketTest {
    @Test fun stripsTwoStatusBytes(){
        val p=AutocomFtdiPacket.decode(byteArrayOf(0x01,0x60,42,13),4,64)!!
        assertArrayEquals(byteArrayOf(42,13),p.payload)
        assertEquals(0,p.lineErrors)
    }
    @Test fun statusOnly(){
        assertTrue(AutocomFtdiPacket.decode(byteArrayOf(1,0x60),2,64)!!.payload.isEmpty())
    }
    @Test fun lineError(){
        assertEquals(0x04,AutocomFtdiPacket.decode(byteArrayOf(1,4,42),3,64)!!.lineErrors)
    }
    @Test fun rejectsShortOrAmbiguous(){
        assertNull(AutocomFtdiPacket.decode(byteArrayOf(1),1,64))
        assertNull(AutocomFtdiPacket.decode(ByteArray(65),65,64))
        assertNull(AutocomFtdiPacket.decode(ByteArray(2),2,8))
    }
}
