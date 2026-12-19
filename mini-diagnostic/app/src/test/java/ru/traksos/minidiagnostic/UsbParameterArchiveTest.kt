package ru.traksos.minidiagnostic

import java.io.ByteArrayOutputStream
import org.junit.Assert.*
import org.junit.Test

class UsbParameterArchiveTest {
    private val tx="*608_87_A8_F2_21_03_FF_FF_FF_FF_FF\r"
    private val rx="*97 3 57 50 13 245 1\r"
    private fun capture(vararg records:Pair<Int,String>):ByteArray {
        val out=ByteArrayOutputStream()
        fun le(n:Int,size:Int=4) { repeat(size) { out.write(n ushr (8*it)) } }
        le(0xa1b2c3d4.toInt());le(2,2);le(4,2);le(0);le(0);le(65535);le(249)
        for ((device,line) in records) {
            val reply=device<0
            val data=if (reply) line.chunked(62).joinToString("") { "\u0011\u0060"+it } else line
            val n=27+data.length
            le(1);le(0);le(n);le(n)
            le(27,2);repeat(15){out.write(0)}
            le(1,2);le(kotlin.math.abs(device),2);le(if(reply)129 else 2,1);le(3,1)
            le(data.length);out.write(data.toByteArray())
        }
        return out.toByteArray()
    }
    private fun read(vararg lines:Pair<Int,String>)=UsbParameterArchive.parse(capture(*lines).inputStream())

    @Test fun splitAndInterleaved() {
        val r=read(5 to tx,6 to tx,-5 to rx.take(3),-6 to rx,-5 to rx.drop(3))
        assertEquals(2,r.answers)
        assertEquals(2,r.rows.size)
        assertTrue(r.rows.all { "501" in it })
    }
    @Test fun noCrossDeviceOrEchoGuessing() {
        val r=read(5 to tx,-6 to rx,5 to tx,-5 to "*97 4 1 2 3 4 5\r",5 to tx,-5 to "*97 3 256\r")
        assertEquals(0,r.answers)
        assertEquals(3,r.rejected)
    }
    @Test fun overlappingAddressesHaveNoReliableAttribution() {
        val other=tx.replace("_A8_","_A4_")
        val r=read(5 to tx,5 to other,-5 to rx,5 to tx,-5 to rx,-5 to rx,5 to other,-5 to rx)
        assertEquals(3,r.rejected)
        assertEquals(1,r.answers)
        assertTrue("ЭБУ A4" in r.rows.single())
    }
    @Test fun blankAndChanges() {
        val q="*608_80_91_F2_03_22_1D_01\r"
        val r=read(5 to q,-5 to "*98 29 1 34 200 97 0 0 140\r",
            5 to q,-5 to "*98 29 1 34 236 97 0 0 140\r",
            5 to q,-5 to "*98 29 1 255 255 255 255 255 255\r")
        assertTrue("Менялись байты · 2" in r.rows.single())
        assertTrue("FF · 1" in r.rows.single())
    }
    @Test fun serviceDataStaysHidden() {
        val r=read(5 to "*608_83_91_F2_22_F1_90\r",-5 to "*98 241 144 "+"111 ".repeat(16)+"222\r")
        assertTrue("скрыто" in r.rows.single())
        assertFalse("222" in r.rows.single())
    }
    @Test(expected=java.io.EOFException::class) fun incomplete() {
        UsbParameterArchive.parse(capture(5 to tx).dropLast(1).toByteArray().inputStream())
    }
}
