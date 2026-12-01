package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class AutocomLiveComparisonTest {
    private val rows=listOf(BenchMetaObservation(BenchMetaKey.DEVICE,"CDP+",null),
        BenchMetaObservation(BenchMetaKey.SERIAL,"123456789",null),
        BenchMetaObservation(BenchMetaKey.FIRMWARE,"1622",null),
        BenchMetaObservation(BenchMetaKey.VOLTAGE,"2415",1))
    @Test fun completeProbeMatchesUsb(){
        val live=AutocomLiveComparison.complete(rows)!!
        val usb=live.copy(transport=BenchCaptureTransport.USB)
        val r=AutocomBenchComparison.compare(usb,live)
        assertEquals(BenchComparisonOutcome.MATCHING_OBSERVATIONS,r.outcome)
        assertFalse(r.notes.joinToString().contains("123456789"))
    }
    @Test fun mismatchAndNoSerialLeak(){
        val live=AutocomLiveComparison.complete(rows)!!
        val usb=live.copy(transport=BenchCaptureTransport.USB,
            observations=rows.map{if(it.key==BenchMetaKey.SERIAL)it.copy(value="987654321")else it})
        val r=AutocomBenchComparison.compare(usb,live)
        assertEquals(BenchComparisonOutcome.CONFLICT,r.outcome)
        assertFalse(r.notes.joinToString().contains("987654321"))
    }
    @Test fun rejectIncompleteReorderedAndMalformed(){
        assertNull(AutocomLiveComparison.complete(rows.dropLast(1)))
        assertNull(AutocomLiveComparison.complete(rows.reversed()))
        assertNull(AutocomLiveComparison.complete(rows.dropLast(1)+rows.last().copy(value="9999")))
    }
}
