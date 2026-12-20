package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class BluetoothReadingReviewTest {
    private fun hex(s:String)=s.toByteArray().joinToString(" "){ "%02X".format(it) }
    @Test fun fragmented(){
        val text=listOf("START UTC_EPOCH_MS=1 MODE=mp3snapshot","1 EVENT MP3_SNAPSHOT_BS",
            "2 TX_ATTEMPT "+hex("*608_87_A4_F2_22_1D_02_FF_FF_FF_FF\r"),"3 EVENT TX_OK",
            "4 RX "+hex("*98 29 2 14 "),"5 RX "+hex("0 14 0\r")).joinToString("\n")
        val rows=BluetoothReadingReview.rows(text)
        assertTrue(rows.first().contains("не записано"))
        assertTrue(rows.last().contains("14 / 14"))
        assertFalse(BluetoothReadingReview.rows(text.replace("TX_OK","CANCELLED")).last().contains("14 / 14"))
        assertFalse(BluetoothReadingReview.rows(text.replace("SNAPSHOT_BS","SNAPSHOT_MR")).last().contains("14 / 14"))
    }
    @Test fun partial(){
        val text="START UTC_EPOCH_MS=1 MODE=j1939pilot\n1 EVENT J1939_SNAPSHOT_V1 REQUESTED_PGN=61444 SA=11 STATUS=NO_DM1_MATCH\n2 EVENT J1939_SNAPSHOT_V1 EXTRA PGN FF87 · 50%\n3 END FAILED"
        val rows=BluetoothReadingReview.rows(text)
        assertTrue(rows.first().contains("не завершён"))
        assertTrue(rows[1].contains("SA 0B"))
        assertTrue(rows.last().contains("50%"))
    }
    @Test fun onlyKnownPilotEventsAppearInHistory(){
        val log="START UTC_EPOCH_MS=1 MODE=j1939pilot\n1 EVENT J1939_CANDIDATE_CAN_6_14_500\n2 EVENT J1939_SKIPPED_CAN_6_14_250\n3 EVENT J1939_CANDIDATE_CAN_6_14_125\n4 END SPP_CONNECTED"
        val rows=BluetoothReadingReview.rows(log)
        assertTrue(rows.any{it.contains("Кандидат по DM1 · 6/14 · 500")})
        assertTrue(rows.any{it.contains("Пропущена вторая скорость · 6/14 · 250")})
        assertFalse(rows.any{it.contains("125")})
        assertFalse(BluetoothReadingReview.rows(log.replace("j1939pilot","passive")).any{it.contains("Кандидат")})
    }
}
