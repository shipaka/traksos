package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniGapReadStateTest {
    @Test fun failedReadIsNotAnEmptyOrEditableJournal(){
        val state=MiniGapReadState.capture{error("private storage detail")}
        assertEquals(MiniGapReadState.Unavailable,state)
        assertFalse(state.canEdit)
        assertTrue(state.summary().contains("Число записей неизвестно"))
        assertFalse(state.summary().contains("0 /"))
        assertEquals("READ_FAILED",state.exportText())
        assertFalse(state.exportText().contains("private storage detail"))
    }

    @Test fun actualEmptyReadIsDistinctAndEditable(){
        val state=MiniGapReadState.capture{emptyList()}
        assertEquals(MiniGapReadState.Ready(emptyList()),state)
        assertTrue(state.canEdit)
        assertTrue(state.summary().contains("Журнал: 0 /"))
        assertEquals("NO_RECORDS",state.exportText())
        assertFalse(MiniGapReadState.Loading.canEdit)
        assertEquals("READ_NOT_ATTEMPTED",MiniGapReadState.Loading.exportText())
    }

    @Test fun successfulRetryRetainsActualEntries(){
        val key=MiniGapKey(VehicleKind.TRAILER,AutocomRecordedRoute.TRAILER_SIDE,
            AutocomRecordedFormat.KWP_TRACE,MiniCaptureOrigin.AUTOCOM,MiniGapReason.NO_DICTIONARY,
            "VIE","ABC-001","1","2",MiniGapTokenKind.KWP_SID,"RX D9")
        val row=MiniGapEntry(key,1,2,3)
        val state=MiniGapReadState.capture{listOf(row)}
        assertTrue(state.canEdit)
        assertEquals(listOf(row),(state as MiniGapReadState.Ready).rows)
        assertTrue(state.summary().contains("Журнал: 1 /"))
        assertEquals(row.toString(),state.exportText())
    }
}
