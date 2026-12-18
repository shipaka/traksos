package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class AutocomMetadataDriverTest {
    private class Fake(private val replies: List<ByteArray?>) : AutocomMetadataPort {
        val sent = mutableListOf<String>()
        private val rx = java.util.ArrayDeque<Byte>()
        var live = true
        override fun connected() = live
        override fun available() = rx.size
        override fun send(bytes: ByteArray) {
            sent.add(bytes.toString(Charsets.US_ASCII))
            replies.getOrNull(sent.lastIndex)?.forEach { rx.add(it) }
        }
        override fun receive(maxBytes: Int): ByteArray =
            ByteArray(minOf(maxBytes, rx.size, 2)) { rx.removeFirst() }
    }
    private fun execute(fake: Fake, active: () -> Boolean = { true }): AutocomDriverReport {
        var time = 0L
        return AutocomMetadataDriver.run(fake, { time }, { time += it }, active)
    }
    private fun bytes(s: String) = s.toByteArray(Charsets.US_ASCII)
    @Test fun failedSendIsUnconfirmedAndNeverRetried() {
        var attempts=0
        val p=object:AutocomMetadataPort {
            override fun connected()=true
            override fun available()=0
            override fun send(bytes:ByteArray){attempts++;throw java.io.IOException()}
            override fun receive(maxBytes:Int):ByteArray?=error("Unexpected read")
        }
        var time=0L
        val r=AutocomMetadataDriver.run(p,{time},{time+=it},{true})
        assertEquals("TX_FAILED_OR_UNCONFIRMED",r.failure)
        assertEquals(1,attempts)
        assertTrue(r.observations.isEmpty())
        assertTrue(r.frames.isEmpty())
    }
    @Test fun failedReceiveDoesNotBecomeNoFaults() {
        var attempts=0
        val p=object:AutocomMetadataPort {
            override fun connected()=true
            override fun available()=if(attempts==0)0 else 1
            override fun send(bytes:ByteArray){attempts++}
            override fun receive(maxBytes:Int):ByteArray?=throw java.io.IOException()
        }
        var time=0L
        val r=AutocomMetadataDriver.run(p,{time},{time+=it},{true})
        assertEquals("RX_IO",r.failure)
        assertEquals(1,attempts)
        assertTrue(r.observations.isEmpty())
        assertEquals(1,r.frames.size)
    }
    @Test fun fragmentedMetadata() {
        val p = Fake(listOf(bytes("*CDP+\r"), bytes("*1 1234\r"), bytes("*1622\r"), bytes("*1 2400\r")))
        val r = execute(p)
        assertNull(r.failure)
        assertEquals(4, r.observations.size)
        assertEquals(listOf("*20A\r","*200\r","*201\r","*203\r"),p.sent)
        assertEquals("2400",r.observations.last().value)
    }
    @Test fun timeoutStopsWithoutRetry() {
        val p = Fake(listOf(null))
        assertEquals("TIMEOUT",execute(p).failure)
        assertEquals(1,p.sent.size)
    }
    @Test fun unknownDeviceStopsBeforeNextCommand() {
        val p = Fake(listOf(bytes("*UNKNOWN\r")))
        assertNotNull(execute(p).failure)
        assertEquals(1,p.sent.size)
    }
    @Test fun cancelledDoesNotTransmit() {
        val p = Fake(emptyList())
        assertNotNull(execute(p) { false }.failure)
        assertTrue(p.sent.isEmpty())
    }
    @Test fun unexpectedSuffixStops() {
        val p = Fake(listOf(bytes("*CDP+\r*EXTRA\r")))
        assertNotNull(execute(p).failure)
        assertEquals(1,p.sent.size)
    }
    @Test fun identityOnlyNeverRequestsVoltageOrSerial() {
        val p=Fake(listOf(bytes("*CDP+\r"),bytes("*1622\r")))
        var time=0L
        val r=AutocomMetadataDriver.run(p,{time},{time+=it},{true},identityOnly=true)
        assertNull(r.failure)
        assertEquals(listOf("*20A\r","*201\r"),p.sent)
        assertEquals(listOf(BenchMetaKey.DEVICE,BenchMetaKey.FIRMWARE),r.observations.map{it.key})
    }
    @Test fun identityOnlyStopsOnOtherDevice() {
        val p=Fake(listOf(bytes("*ELM327\r")))
        var time=0L
        val r=AutocomMetadataDriver.run(p,{time},{time+=it},{true},identityOnly=true)
        assertNotNull(r.failure)
        assertEquals(listOf("*20A\r"),p.sent)
    }
    @Test fun cancelledReadDoesNotRecordOrContinue() {
        var live=true
        var sends=0
        val p=object:AutocomMetadataPort {
            override fun connected()=live
            override fun available()=if(sends==0)0 else 6
            override fun send(bytes:ByteArray){sends++}
            override fun receive(maxBytes:Int):ByteArray {
                live=false
                return bytes("*CDP+\r")
            }
        }
        var time=0L
        val r=AutocomMetadataDriver.run(p,{time},{time+=it},{true})
        assertEquals("DISCONNECTED_OR_CANCELLED",r.failure)
        assertEquals(1,sends)
        assertEquals(1,r.frames.size)
        assertTrue(r.observations.isEmpty())
    }
    @Test fun expiredReadDoesNotRecordOrContinue() {
        var time=0L
        var sends=0
        val p=object:AutocomMetadataPort {
            override fun connected()=true
            override fun available()=if(sends==0)0 else 6
            override fun send(bytes:ByteArray){sends++}
            override fun receive(maxBytes:Int):ByteArray {
                time+=AutocomMetadataDriver.TIMEOUT_MS
                return bytes("*CDP+\r")
            }
        }
        val r=AutocomMetadataDriver.run(p,{time},{time+=it},{true})
        assertEquals("TIMEOUT",r.failure)
        assertEquals(1,sends)
        assertEquals(1,r.frames.size)
        assertTrue(r.observations.isEmpty())
    }
    @Test fun cancellationDuringProgressRejectsObservation(){
        val p=Fake(listOf(bytes("*CDP+\r")))
        var time=0L
        val r=AutocomMetadataDriver.run(p,{time},{time+=it},{true},progress={
            if(it.frames.any{frame->!frame.tx})p.live=false
        })
        assertEquals("DISCONNECTED_OR_CANCELLED",r.failure)
        assertTrue(r.observations.isEmpty())
        assertEquals(1,p.sent.size)
    }
    @Test fun expiredProgressRejectsObservation(){
        val p=Fake(listOf(bytes("*CDP+\r")))
        var time=0L
        val r=AutocomMetadataDriver.run(p,{time},{time+=it},{true},progress={
            if(it.frames.any{frame->!frame.tx})time+=AutocomMetadataDriver.TIMEOUT_MS
        })
        assertEquals("TIMEOUT",r.failure)
        assertTrue(r.observations.isEmpty())
        assertEquals(1,p.sent.size)
    }
}
