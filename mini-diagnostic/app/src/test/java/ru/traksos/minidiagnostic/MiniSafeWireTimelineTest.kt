package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.io.File

class MiniSafeWireTimelineTest {
    @Test fun scaniaCoverageAndTransportRemainSeparateWithoutAddressOrCode() {
        val rows = listOf("START UTC_EPOCH_MS=123 MODE=scaniaS6",
            "0 EVENT SPP_CONNECTED", "1 EVENT S6_0B_ADAPTER_NO_DATA_255",
            "2 EVENT S6_00_DTC_12345", "3 EVENT S6_PARTIAL",
            "4 EVENT S6_0B_ADAPTER_NO_DATA_255_PRIVATE", "5 EVENT S6_COMPLETE_PRIVATE",
            "6 END SPP_CONNECTED PRIVATE")
        val csv = MiniSafeWireTimeline.render(1, rows)
        assertTrue(csv.contains(",1,EVENT,S6_ADAPTER_NO_DATA_255,"))
        assertTrue(csv.contains(",3,EVENT,S6_PARTIAL,"))
        assertTrue(csv.endsWith(",6,END,SPP_CONNECTED,\n"))
        assertEquals(3, csv.lines().count { ",OTHER_EVENT," in it })
        assertFalse("0B" in csv || "12345" in csv || "PRIVATE" in csv)
        val other = MiniSafeWireTimeline.render(1, rows.map { it.replace("scaniaS6", "knorrTebs") })
        assertFalse("S6_" in other)
    }
    @Test fun scaniaNoDataInterruptionAndLinkFailureKeepDistinctLabels() {
        val start = listOf("START UTC_EPOCH_MS=1 MODE=scaniaS6", "0 EVENT SPP_CONNECTED")
        val noData = MiniSafeWireTimeline.render(1, start + "2 END SPP_NO_ECU_DATA")
        assertTrue(noData.endsWith(",END,SPP_NO_ECU_DATA,\n"))
        for (event in listOf("S6_COMPLETE", "S6_INTERRUPTED", "S6_STOP_NO_FRAME",
                "TX_FAILED", "SPP_DISCONNECTED")) {
            val csv = MiniSafeWireTimeline.render(1, start + "1 EVENT $event")
            assertTrue(csv.contains(",EVENT,$event,"))
            assertTrue(csv.endsWith(",STATUS,INCOMPLETE,\n"))
        }
    }
    @Test fun timelinePreservesOrderAndCountsWithoutPayloadOrIdentifiers() {
        val text = MiniSafeWireTimeline.render(1, listOf(
            "START UTC_EPOCH_MS=1234567890123 MODE=link",
            "1 EVENT SPP_CONNECTED",
            "2 TX_ATTEMPT 12 34",
            "3 RX AB CD EF",
            "4 EVENT SECRET_TOKEN",
            "5 END LINK_LOST VIN_WVWZZZ12345678901"
        ))
        assertEquals(
            "1,link,0,STATUS,START,\n" +
            "1,link,1,EVENT,SPP_CONNECTED,\n" +
            "1,link,2,TX_ATTEMPT,,2\n" +
            "1,link,3,RX,,3\n" +
            "1,link,4,EVENT,OTHER_EVENT,\n" +
            "1,link,5,END,LINK_LOST,\n", text
        )
    }

    @Test fun routeSuffixAndSnapshotDetailAreNotExported() {
        val text = MiniSafeWireTimeline.render(2, listOf(
            "START UTC_EPOCH_MS=123 MODE=j1939pilot",
            "1 EVENT J1939_ROUTE_PRIVATE_NAME",
            "2 EVENT J1939_SNAPSHOT_V1 IDENTIFIER=SECRET",
            "3 END SECRET_OUTCOME arbitrary detail"
        ))
        assertTrue(text.contains(",EVENT,J1939_ROUTE,"))
        assertTrue(text.contains(",EVENT,J1939_SNAPSHOT,"))
        assertTrue(text.contains(",END,OTHER_OUTCOME,"))
        assertFalse(text.contains("SECRET"))
        assertFalse(text.contains("PRIVATE"))
    }

    @Test fun blockedAndInterruptedAreNotSuccess() {
        val blocked = MiniSafeWireTimeline.render(3, listOf(
            "START UTC_EPOCH_MS=1 MODE=addressedblocked",
            "0 END NOT_ATTEMPTED PRIVATE_CONTEXT"
        ))
        assertTrue(blocked.contains(",END,NOT_ATTEMPTED,"))
        assertFalse(blocked.contains("PRIVATE"))
        val bad = MiniSafeWireTimeline.render(3, listOf(
            "START UTC_EPOCH_MS=1 MODE=addressedblocked",
            "0 RX AA"
        ))
        assertEquals("3,,,STATUS,UNREADABLE,\n", bad)
        val incomplete = MiniSafeWireTimeline.render(4, listOf(
            "START UTC_EPOCH_MS=1 MODE=link", "0 EVENT SPP_CONNECTED"
        ))
        assertTrue(incomplete.endsWith("4,link,,STATUS,INCOMPLETE,\n"))
    }

    @Test fun tornRowsAndUnreadableFilesAreMarkedWithoutFileNames() {
        val file = File.createTempFile("private-identifier", ".log")
        try {
            file.writeText("START UTC_EPOCH_MS=1 MODE=link\n0 EVENT SPP_CONNECTED")
            val output = ByteArrayOutputStream()
            MiniSafeWireTimeline.write(output, listOf(file))
            assertEquals(MiniSafeWireTimeline.HEADER + "1,,,STATUS,UNREADABLE,\n",
                output.toString("UTF-8"))
        } finally { file.delete() }
    }

    @Test fun distinguishesUnconfirmedCloseAndJournalLimit() {
        val start = "START UTC_EPOCH_MS=1 MODE=link"
        assertTrue(MiniSafeWireTimeline.render(1, listOf(start,
            "0 END FAILED SPP_CLOSE_UNCONFIRMED private")).contains(",END,SPP_CLOSE_UNCONFIRMED,"))
        assertTrue(MiniSafeWireTimeline.render(1, listOf(start,
            "0 END FAILED JOURNAL_LIMIT private")).contains(",END,JOURNAL_LIMIT,"))
    }
}
