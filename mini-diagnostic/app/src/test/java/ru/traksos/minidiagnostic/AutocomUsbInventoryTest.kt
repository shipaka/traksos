package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class AutocomUsbInventoryTest {
    private val rx = AutocomUsbEndpoint(0x81, 2, 64)
    private val tx = AutocomUsbEndpoint(0x02, 2, 64)
    private fun iface(endpoints: List<AutocomUsbEndpoint>, n: Int = 0, alt: Int = 0) =
        AutocomUsbInterface(n, alt, endpoints)
    private fun layout(vararg interfaces: AutocomUsbInterface, pid: Int = 0xD6DA) =
        AutocomUsbLayout(0x0403, pid, interfaces.toList())
    @Test fun exactObservedIdAndSinglePairIsCandidateOnly() {
        assertEquals(AutocomUsbAssessment(AutocomUsbStatus.CANDIDATE, 1),
            AutocomUsbLayoutReview.review(layout(iface(listOf(rx, tx)))))
        assertEquals(AutocomUsbStatus.OTHER_DEVICE,
            AutocomUsbLayoutReview.review(layout(iface(listOf(rx, tx)), pid = 0x6001)).status)
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun missingDirectionAndInterruptEndpointDoNotMakeBulkPair() {
        assertEquals(AutocomUsbStatus.NO_BIDIRECTIONAL_BULK,
            AutocomUsbLayoutReview.review(layout(iface(listOf(rx)))).status)
        assertEquals(AutocomUsbStatus.NO_BIDIRECTIONAL_BULK,
            AutocomUsbLayoutReview.review(layout(iface(listOf(rx, tx.copy(transferType = 3))))).status)
    }
    @Test fun noAutomaticSelectionForMultipleEndpointsOrInterfaces() {
        assertEquals(AutocomUsbStatus.AMBIGUOUS_LAYOUT,
            AutocomUsbLayoutReview.review(layout(iface(listOf(rx, tx, rx.copy(address = 0x83))))).status)
        assertEquals(AutocomUsbAssessment(AutocomUsbStatus.AMBIGUOUS_LAYOUT, 2),
            AutocomUsbLayoutReview.review(layout(iface(listOf(rx, tx)), iface(listOf(rx, tx), 1))))
        assertEquals(AutocomUsbStatus.AMBIGUOUS_LAYOUT,
            AutocomUsbLayoutReview.review(layout(iface(listOf(rx, tx), alt = 1))).status)
    }
    @Test fun malformedDescriptorsAreRejected() {
        for (i in listOf(iface(listOf(rx, rx, tx)), iface(listOf(rx, tx.copy(address = 0x10))),
            iface(listOf(rx, tx.copy(maxPacketSize = 0))), iface(listOf(rx, tx), n = -1))) {
            assertEquals(AutocomUsbStatus.INVALID_DESCRIPTOR,
                AutocomUsbLayoutReview.review(layout(i)).status)
        }
        assertEquals(AutocomUsbStatus.INVALID_DESCRIPTOR,
            AutocomUsbLayoutReview.review(layout()).status)
        assertEquals(AutocomUsbStatus.INVALID_DESCRIPTOR,
            AutocomUsbLayoutReview.review(layout(iface(listOf(rx)), iface(listOf(tx)))).status)
    }
}
