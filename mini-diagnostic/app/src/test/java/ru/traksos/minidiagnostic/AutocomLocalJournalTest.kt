package ru.traksos.minidiagnostic

import java.io.ByteArrayOutputStream
import java.io.File
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class AutocomLocalJournalTest {
    @Rule @JvmField val folder=TemporaryFolder()
    private fun export(j:AutocomLocalJournal)=ByteArrayOutputStream().also{j.exportTo(it)}.toString("UTF-8")
    @Test fun unsupportedScopeExportsWithoutPretendingItWasSent() {
        val dir = folder.newFolder()
        val j = AutocomLocalJournal(dir)
        assertTrue(j.recordUnsupportedSelection("Scania", "R", 2018, "ENGINE", 123L) { 100L })
        val restored = AutocomLocalJournal(dir)
        val text = export(restored)
        assertEquals(1, restored.count())
        assertTrue(text.contains("MODE=addressedblocked"))
        assertTrue(text.contains("END NOT_ATTEMPTED NO_CONFIRMED_ADDRESSED_PROFILE Scania / R / 2018 / ENGINE"))
        assertFalse(text.contains("TX_ATTEMPT"))
        assertFalse(text.contains(" RX "))
    }
    @Test fun unsupportedScopeDoesNotInterruptHeldBluetoothJournal() {
        val dir = folder.newFolder()
        val j = AutocomLocalJournal(dir)
        val held = j.begin("link", 1L) { 0L }
        held.event("SPP_CONNECTED")
        assertTrue(j.recordUnsupportedSelection("Scania", "R", 2018, "ENGINE", 2L) { 0L })
        assertEquals(2, j.count())
        // The link remains the exclusive active transport session.
        assertTrue(runCatching { j.begin("identity", 3L) { 0L } }.isFailure)
        assertTrue(runCatching { export(j) }.isFailure)
        held.event("LINK_ALIVE")
        assertTrue(j.end(held, "USER_DISCONNECTED"))
        val text = export(AutocomLocalJournal(dir))
        assertTrue(text.contains("MODE=addressedblocked"))
        assertTrue(text.contains("END NOT_ATTEMPTED NO_CONFIRMED_ADDRESSED_PROFILE Scania / R / 2018 / ENGINE"))
        assertTrue(text.contains("EVENT LINK_ALIVE"))
        assertTrue(text.contains("END USER_DISCONNECTED"))
        assertEquals(2, text.lines().count { " END " in it })
        assertFalse(text.contains("TX_ATTEMPT"))
        assertFalse(text.contains(" RX "))
    }
    @Test fun completedExportKeepsIdleBluetoothSessionOpen() {
        val log=AutocomLocalJournal(folder.newFolder())
        val first=log.begin("identity",1L){0L}
        first.event("IDENTITY_CHECK")
        assertTrue(log.end(first,"SPP_CONNECTED"))
        val held=log.begin("link",2L){0L}
        held.event("SPP_CONNECTED")
        val text=ByteArrayOutputStream().also{log.exportCompletedTo(it)}.toString("UTF-8")
        assertTrue(text.contains("MODE=identity"))
        assertFalse(text.contains("MODE=link"))
        held.event("LINK_ALIVE")
        assertTrue(log.end(held,"USER_DISCONNECTED"))
        assertTrue(export(log).contains("LINK_ALIVE"))
    }

    @Test fun unsupportedScopeQuotaFailureKeepsHeldLinkOpen() {
        val dir = folder.newFolder()
        val j = AutocomLocalJournal(dir)
        repeat(AutocomLocalJournal.MAX_SESSIONS - 1) { i ->
            File(dir, java.util.UUID.randomUUID().toString()+".log")
                .writeText("START UTC_EPOCH_MS=$i MODE=link\n0 END FAILED\n")
        }
        val held = j.begin("link", 1000L) { 0L }
        assertTrue(runCatching {
            j.recordUnsupportedSelection("Scania", "R", 2018, "ENGINE", 1001L) { 0L }
        }.isFailure)
        assertEquals(AutocomLocalJournal.MAX_SESSIONS, j.count())
        held.event("LINK_ALIVE")
        assertTrue(j.end(held, "USER_DISCONNECTED"))
        assertTrue(export(j).contains("END USER_DISCONNECTED"))
    }
    @Test fun unknownAndFragmentedBytesSurviveReopen() {
        val dir=folder.newFolder()
        val j=AutocomLocalJournal(dir)
        var time=100L
        val s=j.begin("identity",123456L){time}
        s.bytes("TX_ATTEMPT",byteArrayOf(42,50,48,65,13))
        time+=4
        s.event("TX_OK")
        time+=10
        s.bytes("RX",byteArrayOf(0,127,-1))
        s.bytes("RX",byteArrayOf(13))
        assertTrue(j.end(s,"FAILED","Unknown reply"))
        val reopened=AutocomLocalJournal(dir)
        assertEquals(1,reopened.count())
        val text=export(reopened)
        assertTrue(text.contains("START UTC_EPOCH_MS=123456 MODE=identity"))
        assertTrue(text.contains("0 TX_ATTEMPT 2A 32 30 41 0D"))
        assertTrue(text.contains("4 EVENT TX_OK"))
        assertTrue(text.contains("14 RX 00 7F FF"))
        assertTrue(text.contains("14 RX 0D"))
        assertTrue(text.contains("END FAILED Unknown reply"))
    }
    @Test fun cancelledSessionCannotBeAppended() {
        val j=AutocomLocalJournal(folder.newFolder())
        val s=j.begin("passive",10){0L}
        s.bytes("RX",byteArrayOf(1))
        assertTrue(j.end(s,"CANCELLED"))
        assertTrue(runCatching{s.bytes("RX",byteArrayOf(2))}.isFailure)
        assertTrue(export(j).contains("END CANCELLED"))
    }
    @Test fun interruptedSessionIsNotInventedSuccessful() {
        val dir=folder.newFolder()
        val j=AutocomLocalJournal(dir)
        j.begin("identity",10){0L}.bytes("RX",byteArrayOf(7))
        val restored=AutocomLocalJournal(dir)
        val text=export(restored)
        assertTrue(text.contains("RX 07"))
        assertFalse(text.contains(" END "))
    }
    @Test fun noSilentRotationAndExplicitClear() {
        val dir=folder.newFolder()
        val j=AutocomLocalJournal(dir)
        // Fill the quota without 2000 synchronous disk fsyncs in CI.
        repeat(AutocomLocalJournal.MAX_SESSIONS-1) {
            File(dir,java.util.UUID.randomUUID().toString()+".log").writeText("START UTC_EPOCH_MS=$it MODE=link\n0 END FAILED\n")
        }
        assertTrue(j.end(j.begin("link",1000){0L},"FAILED"))
        assertTrue(runCatching{j.begin("link",0){0L}}.isFailure)
        assertEquals(AutocomLocalJournal.MAX_SESSIONS,j.count())
        assertTrue(j.clear())
        assertEquals(0,j.count())
    }
    @Test fun expandedJournalPreservesOldRecordsAndReviewCapacity() {
        val dir=folder.newFolder()
        val j=AutocomLocalJournal(dir)
        repeat(55){i->
            File(dir,java.util.UUID.randomUUID().toString()+".log").writeText("START UTC_EPOCH_MS=$i MODE=link\n3 EVENT SPP_CONNECTED\n10 END USER_DISCONNECTED\n")
        }
        val stats=j.statistics()
        assertEquals(55,stats.files)
        assertEquals(55,stats.connected)
        assertEquals(0,stats.unreadable)
        assertEquals(7L,stats.rows.first().durationMs)
        val reviewed=AutocomFieldJournalReview.review(export(j).byteInputStream())
        assertFalse(reviewed.limited)
        assertEquals(55,reviewed.skipped)
    }
    @Test fun storageQuotaNeverRotatesPreviousRecords(){
        val dir=folder.newFolder()
        val j=AutocomLocalJournal(dir)
        repeat((AutocomLocalJournal.MAX_TOTAL_BYTES/AutocomLocalJournal.MAX_BYTES).toInt()){
            val f=File(dir,java.util.UUID.randomUUID().toString()+".log")
            java.io.RandomAccessFile(f,"rw").use{it.setLength(AutocomLocalJournal.MAX_BYTES.toLong())}
        }
        val count=j.count()
        assertTrue(count<AutocomLocalJournal.MAX_SESSIONS)
        assertTrue(runCatching{j.begin("link",0){0L}}.isFailure)
        assertEquals(count,j.count())
    }
    @Test fun failedExportDoesNotDeleteLocalData() {
        val j=AutocomLocalJournal(folder.newFolder())
        assertTrue(j.end(j.begin("link",0){0L},"SPP_CONNECTED"))
        val broken=object:java.io.OutputStream(){override fun write(b:Int){throw java.io.IOException()}}
        assertTrue(runCatching{j.exportTo(broken)}.isFailure)
        assertEquals(1,j.count())
        assertTrue(export(j).contains("END SPP_CONNECTED"))
    }
    @Test fun exportAndDeletionAreBlockedDuringSession() {
        val j=AutocomLocalJournal(folder.newFolder())
        val s=j.begin("link",0){0L}
        assertTrue(runCatching{export(j)}.isFailure)
        assertTrue(runCatching{j.clear()}.isFailure)
        assertTrue(j.end(s,"CANCELLED"))
    }
    @Test fun limitIsReportedNotSilentlyTruncated() {
        val j=AutocomLocalJournal(folder.newFolder())
        val s=j.begin("passive",0){0L}
        assertTrue(runCatching{repeat(30){s.bytes("RX",ByteArray(4096))}}.isFailure)
        assertTrue(runCatching{s.event("TX_OK")}.isFailure)
        assertFalse(s.roomForSample())
        // Even a caller claiming success cannot convert a quota failure into a
        // normal terminal record. The reserved terminal reports the actual limit.
        assertFalse(j.end(s,"SPP_CONNECTED","limit"))
        val text=export(j)
        assertTrue(text.contains("END FAILED JOURNAL_LIMIT limit"))
        assertFalse(text.contains("END SPP_CONNECTED"))
        assertFalse(text.contains("EVENT TX_OK"))
        assertEquals("FAILED",j.statistics().rows.single().outcome)
    }

    @Test fun pilotSnapshotSurvivesReopenWithoutChangingRawOrStats() {
        val dir = folder.newFolder()
        val journal = AutocomLocalJournal(dir)
        val session = journal.begin("j1939pilot", 123L) { 5L }
        session.bytes("RX", byteArrayOf(1,2))
        val read = CdpJ1939ParameterRead.EEC1
        val reply = CdpJ1939ParameterParser.parse(read,
            "00 FF FF FF 00 00 FF FF FF&01 00 00 00 00 00 00 00 00&#", setOf(0))
        val rows = J1939SnapshotLog.rows(CdpJ1939Route.CAN_6_14_250, read, reply)
        assertTrue(session.snapshot(rows))
        assertTrue(journal.end(session, "SPP_CONNECTED", "x".repeat(500)))
        val reopened = AutocomLocalJournal(dir)
        val text = export(reopened)
        assertTrue(text.contains("RX 01 02"))
        assertTrue(text.contains("J1939_SNAPSHOT_V1 ROUTE=CAN_6_14_250 REQUESTED_PGN=61444"))
        assertTrue(text.contains("EMPTY_SEGMENTS=1"))
        assertTrue(text.contains("SA=0 STATUS=CANDIDATE"))
        assertTrue(text.contains("SPN190=0.0["))
        assertTrue(text.contains("SPN513=NA["))
        assertTrue(text.contains("SA=1 STATUS=NO_DM1_MATCH"))
        assertFalse(text.contains("SA=1 STATUS=CANDIDATE"))
        assertEquals(0, reopened.statistics().unreadable)
        assertTrue(runCatching { session.snapshot(rows) }.isFailure)
    }

    @Test fun distinctParameterFailures() {
        val replies = listOf(null, CdpJ1939ParameterReply.Invalid,
            CdpJ1939ParameterReply.NoData, CdpJ1939ParameterReply.AdapterError)
        assertEquals(listOf("NOT_OBSERVED","INVALID","NO_DATA","ADAPTER_ERROR"),
            replies.map { J1939SnapshotLog.rows(CdpJ1939Route.CAN_6_14_250,
                CdpJ1939ParameterRead.ET1, it).single().substringAfter("STATUS=") })
    }

    @Test fun oversizedSnapshotIsSkippedAsAWhole() {
        val journal = AutocomLocalJournal(folder.newFolder())
        val session = journal.begin("j1939pilot", 0L) { 0L }
        assertTrue(runCatching { session.snapshot(listOf("bad\n0 END FAILED")) }.isFailure)
        assertFalse(session.snapshot(List(100) { "X".repeat(1024) }))
        assertTrue(journal.end(session, "FAILED"))
        val text = export(journal)
        assertTrue(text.contains("STATUS=SKIPPED_LIMIT"))
        assertFalse(text.contains("XXXX"))
        assertTrue(text.contains("END FAILED"))
    }

    @Test fun cancelKeepsOnlyStagedSamplesAndOneTerminalRecord() {
        val dir = folder.newFolder()
        val journal = AutocomLocalJournal(dir)
        val session = journal.begin("j1939pilot", 12L) { 0L }
        val read = CdpJ1939ParameterRead.EEC1
        val route = CdpJ1939Route.CAN_6_14_250
        val good = CdpJ1939ParameterParser.parse(read, "00 50 7D 87 00 32 FF FF FF", setOf(0))
        val missing = CdpJ1939ParameterParser.parse(read, "00 FF FF FF FF FF FF FF FF", setOf(0))
        assertTrue(J1939SnapshotLog.useful(good))
        assertFalse(J1939SnapshotLog.useful(missing))
        session.stageSample(0, route, read, good)
        session.stageSample(1250, route, read, missing)
        assertTrue(journal.end(session, "CANCELLED"))
        session.stageSample(2000, route, read, good)
        val text = export(AutocomLocalJournal(dir))
        assertTrue(text.contains("TORQUE_513_PLUS_4154=10.625"))
        assertTrue(text.contains("SAMPLE=2 OFFSET_MS=1250"))
        assertTrue(text.contains("QUALITY=ALL_UNAVAILABLE"))
        assertTrue(text.contains("SERIES_END COUNT=2 STATUS=INTERRUPTED"))
        assertFalse(text.contains("SAMPLE=3"))
        assertEquals(1, text.lines().count { " END " in it })
    }

    @Test fun completedSeriesIsNotAppendedAgainAtEnd() {
        val journal = AutocomLocalJournal(folder.newFolder())
        val s = journal.begin("j1939pilot", 0L) { 0L }
        s.stageSample(0, CdpJ1939Route.CAN_6_14_250, CdpJ1939ParameterRead.ET1, CdpJ1939ParameterReply.NoData)
        assertTrue(s.completeSeries("SERIES_END COUNT=1 STATUS=SERIES_NO_DATA"))
        assertTrue(journal.end(s, "FAILED"))
        val text = export(journal)
        assertEquals(1, text.lines().count { "SAMPLE=1 " in it })
        assertFalse(text.contains("INTERRUPTED"))
    }

    @Test fun failedStorageWriteCannotBeResumedEvenIfFileIsRestored() {
        val dir=folder.newFolder()
        val j=AutocomLocalJournal(dir)
        val s=j.begin("identity",12L){0L}
        s.event("SPP_CONNECTED")
        s.bytes("TX_ATTEMPT","*20A\r".toByteArray())
        s.event("TX_OK")
        s.bytes("RX","*CDP+\r".toByteArray())
        val file=File(dir,s.fileName)
        val original=file.readBytes()
        // Simulate unavailable storage, then restore the exact prefix.
        assertTrue(file.delete())
        assertTrue(file.mkdir())
        assertTrue(runCatching{s.event("TX_OK")}.isFailure)
        assertTrue(file.delete())
        file.writeBytes(original)
        assertTrue(runCatching{s.bytes("RX",byteArrayOf(13))}.isFailure)
        assertFalse(s.roomForSample())
        assertFalse(j.end(s,"SPP_CONNECTED"))
        assertArrayEquals(original,file.readBytes())
        val reopened=AutocomLocalJournal(dir)
        val text=export(reopened)
        assertFalse(text.contains(" END "))
        assertNull(reopened.statistics().rows.single().outcome)
        // The persisted complete-looking identity bytes are not a completed export session.
        val imported=UsbParameterArchive.parse(text.byteInputStream())
        assertEquals(0,imported.answers)
        assertTrue("пропущено 1" in imported.source)
        assertTrue("Подключение SPP · 0" in imported.source)
        assertTrue(j.end(j.begin("link",13L){0L},"FAILED"))
    }

    @Test fun changedFileCannotReceiveTerminalRecord() {
        val dir=folder.newFolder()
        val j=AutocomLocalJournal(dir)
        val s=j.begin("link",1L){0L}
        s.event("SPP_CONNECTED")
        val file=File(dir,s.fileName)
        val prefix=file.readBytes().dropLast(2).toByteArray()
        file.writeBytes(prefix)
        assertFalse(j.end(s,"SPP_CONNECTED"))
        assertArrayEquals(prefix,file.readBytes())
        assertFalse(export(j).contains(" END "))
        assertEquals(1,j.count())
    }

    @Test fun missingFileIsNotSilentlyRecreatedWithoutStartRecord() {
        val dir=folder.newFolder()
        val j=AutocomLocalJournal(dir)
        val s=j.begin("link",1L){0L}
        val file=File(dir,s.fileName)
        assertTrue(file.delete())
        assertTrue(runCatching{s.event("SPP_CONNECTED")}.isFailure)
        assertFalse(j.end(s,"SPP_CONNECTED"))
        assertFalse(file.exists())
        assertTrue(j.end(j.begin("link",2L){0L},"FAILED"))
        assertEquals(1,j.count())
    }
    @Test fun exportCannotTurnTornTerminalIntoSuccessfulIdentity() {
        val dir=folder.newFolder()
        val j=AutocomLocalJournal(dir)
        fun identity(wall:Long):File {
            val s=j.begin("identity",wall){0L}
            s.event("SPP_CONNECTED")
            s.bytes("TX_ATTEMPT","*20A\r".toByteArray())
            s.event("TX_OK")
            s.bytes("RX","*CDP+\r".toByteArray())
            s.bytes("TX_ATTEMPT","*201\r".toByteArray())
            s.event("TX_OK")
            s.bytes("RX","*3201\r".toByteArray())
            assertTrue(j.end(s,"SPP_CONNECTED"))
            return File(dir,s.fileName)
        }
        val torn=identity(1)
        val good=identity(2)
        val raw=torn.readBytes().dropLast(1).toByteArray()
        torn.writeBytes(raw)
        val complete=good.readBytes()
        val restored=AutocomLocalJournal(dir)
        val stats=restored.statistics()
        assertEquals(2,stats.files)
        assertEquals(1,stats.unreadable)
        assertEquals(2L,stats.rows.single().startedAt)
        val text=export(restored)
        assertTrue(text.contains(raw.toString(Charsets.UTF_8)+"\n"+AutocomLocalJournal.INCOMPLETE_EXPORT_ROW+"\n"))
        assertArrayEquals(raw,torn.readBytes())
        assertArrayEquals(complete,good.readBytes())
        val metadata=AutocomFieldJournalReview.review(text.byteInputStream())
        assertFalse(metadata.limited)
        assertEquals(1,metadata.sessions.size)
        assertEquals(AutocomFieldJournalReview.Rejection.INCOMPLETE,metadata.failures.single().reason)
        val imported=UsbParameterArchive.parse(text.byteInputStream())
        assertTrue("принято сеансов 1 · пропущено 1 из 2" in imported.source)
        assertTrue("Подключение SPP · 1" in imported.source)
    }

    @Test fun invalidUtf8TerminalCannotCountAsSuccessfulLink() {
        val dir=folder.newFolder()
        val file=File(dir,java.util.UUID.randomUUID().toString()+".log")
        val raw="START UTC_EPOCH_MS=1 MODE=link\n1 EVENT SPP_CONNECTED\n2 END SPP_CONNECTED "
            .toByteArray(Charsets.UTF_8)+byteArrayOf(0xc3.toByte(),0x28,10)
        file.writeBytes(raw)
        val j=AutocomLocalJournal(dir)
        val stats=j.statistics()
        assertEquals(1,stats.unreadable)
        assertEquals(0,stats.connected)
        assertTrue(stats.rows.isEmpty())
        val output=ByteArrayOutputStream().also{j.exportTo(it)}.toByteArray()
        val marker="--- SESSION ${file.name} ---\n".toByteArray(Charsets.UTF_8)
        val offset=output.toString(Charsets.ISO_8859_1).indexOf(marker.toString(Charsets.ISO_8859_1))+marker.size
        assertArrayEquals(raw,output.copyOfRange(offset,offset+raw.size))
        assertArrayEquals(raw,file.readBytes())
    }
    @Test fun onlyConfirmedMissingDirectoryIsAnEmptyJournal(){
        val dir=File(folder.newFolder(),"autocom")
        val j=AutocomLocalJournal(dir)
        assertEquals(0,j.count())
        assertEquals(0,j.statistics().files)
        assertTrue(j.readingFiles().isEmpty())
        assertTrue(j.clear())
        assertTrue(export(j).startsWith("TRAKSOS AUTOCOM JOURNAL v1"))
        assertFalse(dir.exists())
        assertTrue(j.end(j.begin("link",1){0L},"FAILED"))
        assertEquals(1,j.count())
    }

    @Test fun replacedDirectoryIsNotReportedAsEmptyOrCleared(){
        val dir=File(folder.newFolder(),"autocom")
        dir.writeText("preserve")
        val j=AutocomLocalJournal(dir)
        assertTrue(runCatching{j.count()}.isFailure)
        assertTrue(runCatching{j.statistics()}.isFailure)
        assertTrue(runCatching{j.readingFiles()}.isFailure)
        assertTrue(runCatching{j.clear()}.isFailure)
        assertTrue(runCatching{j.begin("link",1){0L}}.isFailure)
        val out=ByteArrayOutputStream()
        assertTrue(runCatching{j.exportTo(out)}.isFailure)
        assertEquals(0,out.size())
        assertEquals("preserve",dir.readText())
    }

    @Test fun malformedSessionEntryCannotHideOrDeleteValidRecords(){
        val dir=folder.newFolder()
        val j=AutocomLocalJournal(dir)
        val s=j.begin("link",1){0L}
        assertTrue(j.end(s,"FAILED"))
        val good=File(dir,s.fileName)
        val original=good.readBytes()
        val broken=File(dir,java.util.UUID.randomUUID().toString()+".log")
        assertTrue(broken.mkdir())
        assertTrue(runCatching{j.count()}.isFailure)
        assertTrue(runCatching{j.clear()}.isFailure)
        val out=ByteArrayOutputStream()
        assertTrue(runCatching{j.exportTo(out)}.isFailure)
        assertEquals(0,out.size())
        assertArrayEquals(original,good.readBytes())
        assertTrue(broken.isDirectory)
        assertTrue(broken.delete())
        assertEquals(1,j.count())
        assertTrue(export(j).contains("END FAILED"))
    }
}
