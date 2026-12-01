package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class AutocomMetadataExchangeTest {
    @Test fun bareIdentityNumbersAreAcceptedOnlyForMetadata() {
        val serial = AutocomMetadataExchange()
        serial.begin(BenchMetaKey.SERIAL, 0)
        assertEquals(BenchMetaObservation(BenchMetaKey.SERIAL,"100251",null),
            serial.feed("*100251\r".toByteArray(),1).observation)
        val fw = AutocomMetadataExchange()
        fw.begin(BenchMetaKey.FIRMWARE, 0)
        assertEquals(BenchMetaObservation(BenchMetaKey.FIRMWARE,"1622",null),
            fw.feed("*1622\r".toByteArray(),1).observation)
        val voltage = AutocomMetadataExchange()
        voltage.begin(BenchMetaKey.VOLTAGE, 0)
        assertEquals(ExchangeFailure.UNEXPECTED_REPLY,voltage.feed("*1362\r".toByteArray(),1).failure)
        val flagged = AutocomMetadataExchange()
        flagged.begin(BenchMetaKey.VOLTAGE, 0)
        assertEquals(BenchMetaObservation(BenchMetaKey.VOLTAGE,"1366",1),
            flagged.feed("*1 1366\r".toByteArray(),1).observation)
    }
    @Test fun fragmentsCompleteOnlyOnCr() {
        val x = AutocomMetadataExchange()
        assertEquals(ExchangeState.WAITING,x.begin(BenchMetaKey.DEVICE,100).state)
        assertEquals(ExchangeState.WAITING,x.feed("*CDP+".toByteArray(),101).state)
        assertNull(x.snapshot().observation)
        val r = x.feed(byteArrayOf(13),102)
        assertEquals(ExchangeState.COMPLETE,r.state)
        assertEquals(BenchMetaObservation(BenchMetaKey.DEVICE,"CDP+",null),r.observation)
    }
    @Test fun exactDeadlineAndLateReplyCannotRecover() {
        val x = AutocomMetadataExchange(100)
        x.begin(BenchMetaKey.FIRMWARE,100)
        x.feed("*1 1622".toByteArray(),199)
        assertEquals(ExchangeFailure.TIMEOUT,x.feed(byteArrayOf(13),200).failure)
        assertEquals(ExchangeFailure.TIMEOUT,x.feed("*1 1622\r".toByteArray(),201).failure)
        assertNull(x.snapshot().observation)
    }
    @Test fun malformedAndExtraFramesAreRejected() {
        val x = AutocomMetadataExchange()
        x.begin(BenchMetaKey.DEVICE,0)
        assertEquals(ExchangeFailure.EXTRA_DATA,x.feed("*CDP+\r*CDP+\r".toByteArray(),1).failure)
        val y = AutocomMetadataExchange()
        y.begin(BenchMetaKey.DEVICE,0)
        assertEquals(ExchangeFailure.MALFORMED,y.feed(byteArrayOf(42,0,13),1).failure)
        val z = AutocomMetadataExchange()
        z.begin(BenchMetaKey.DEVICE,0)
        assertEquals(ExchangeFailure.MALFORMED,z.feed(("*"+"a".repeat(64)).toByteArray(),1).failure)
    }
    @Test fun wrongReplyAndVoltageRangeFail() {
        val x = AutocomMetadataExchange()
        x.begin(BenchMetaKey.DEVICE,0)
        assertEquals(ExchangeFailure.UNEXPECTED_REPLY,x.feed("*1 1622\r".toByteArray(),1).failure)
        val y = AutocomMetadataExchange()
        y.begin(BenchMetaKey.VOLTAGE,0)
        assertEquals(ExchangeFailure.UNEXPECTED_REPLY,y.feed("*0 9999\r".toByteArray(),1).failure)
    }
    @Test fun cancelledOverlappingAndUnsolicitedExchangesFailClosed() {
        val x = AutocomMetadataExchange()
        x.begin(BenchMetaKey.DEVICE,0)
        assertEquals(ExchangeFailure.OVERLAP,x.begin(BenchMetaKey.SERIAL,1).failure)
        val y = AutocomMetadataExchange()
        assertEquals(ExchangeFailure.UNSOLICITED,y.feed("*CDP+\r".toByteArray(),1).failure)
        val z = AutocomMetadataExchange()
        z.begin(BenchMetaKey.DEVICE,0)
        assertEquals(ExchangeFailure.CANCELLED,z.cancel().failure)
        assertNull(z.feed("*CDP+\r".toByteArray(),1).observation)
    }
    @Test fun clockRegressionAndTrailingDataInvalidateResult() {
        val x = AutocomMetadataExchange()
        x.begin(BenchMetaKey.DEVICE,10)
        assertEquals(ExchangeFailure.CLOCK,x.tick(9).failure)
        val y = AutocomMetadataExchange()
        y.begin(BenchMetaKey.SERIAL,0)
        assertEquals("00123",y.feed("*1 00123\r".toByteArray(),1).observation?.value)
        assertEquals(ExchangeFailure.EXTRA_DATA,y.feed("*1 123\r".toByteArray(),2).failure)
        assertNull(y.snapshot().observation)
    }
}
