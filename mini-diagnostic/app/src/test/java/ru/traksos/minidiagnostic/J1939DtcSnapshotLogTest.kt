package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class J1939DtcSnapshotLogTest {
    private val route=CdpJ1939Route.CAN_6_14_250
    private fun rows(raw:String,read:CdpEmissionRead=CdpEmissionRead.DM1)=
        J1939DtcSnapshotLog.rows(route,read,CdpJ1939Envelope.parseLogical(raw))
    private fun render(raw:String,read:CdpEmissionRead=CdpEmissionRead.DM1)=
        rows(raw,read).map{requireNotNull(J1939DtcSnapshotLog.render(it))}.joinToString("\n")

    @Test fun activeAndStoredResponsesKeepRouteAndSource(){
        val active=render("00 00 FF 6E 00 03 02 FF FF&03 00 FF BE 00 00 01")
        assertTrue(active.contains("6/14 · 250 кбит/с · DM1"))
        assertTrue(active.contains("SA 00"))
        assertTrue(active.contains("SPN 110 · FMI 3 · OC 2"))
        assertTrue(active.contains("SA 03"))
        assertTrue(active.contains("SPN 190 · FMI 0 · OC 1"))
        val stored=render("03 00 FF BE 00 00 7F",CdpEmissionRead.DM2)
        assertTrue(stored.contains("DM2 · SA 03"))
        assertTrue(stored.contains("OC ?"))
        val other=J1939DtcSnapshotLog.rows(CdpJ1939Route.CAN_3_11_500,CdpEmissionRead.DM1,
            CdpJ1939Envelope.parseLogical("00 00 FF 6E 00 03 02")).map{J1939DtcSnapshotLog.render(it)}
        assertTrue(other.any{it?.contains("3/11 · 500 кбит/с · DM1 · SA 00")==true})
    }

    @Test fun explicitZeroIsNotNoDataOrUnresolvedRecord(){
        assertTrue(render("00 00 FF 00 00 00 00").contains("Явная нулевая запись"))
        for(raw in listOf("00 00 FF","00 00 FF FF FF FF FF","00 00 FF 6E 00 03 82","00 01 FF 00 00 00 00")){
            val text=render(raw)
            assertFalse(text.contains("Явная нулевая запись"))
            assertTrue(text.contains("Неполный ответ источника"))
        }
        assertTrue(render("#").contains("Нет данных; это не ноль ошибок"))
        assertTrue(render("FF").contains("Ошибка адаптера"))
        assertTrue(render("not a reply").contains("Неверный ответ",ignoreCase=true))
        assertTrue(render("00 00 FF 00 00 00 00&#").contains("сегментов без данных 1"))
    }

    @Test fun dm2ZeroWithCurrentLampIsCompleteForThatSourceOnly(){
        for (shift in 0..6 step 2) {
            val lamp = (1 shl shift).toString(16).padStart(2, '0')
            val raw = "00 $lamp FF 00 00 00 00 FF FF&03 00 FF&#"
            val active = rows(raw, CdpEmissionRead.DM1)
            val stored = rows(raw, CdpEmissionRead.DM2)
            assertTrue(active[1].contains("STATE=PARTIAL"))
            assertTrue(stored[1].contains("STATE=COMPLETE"))
            assertTrue(stored[2].contains("STATE=PARTIAL"))
            assertTrue(stored[0].contains("EMPTY=1"))
            assertTrue(requireNotNull(J1939DtcSnapshotLog.render(stored[1])).contains("не полный скан автомобиля"))
        }
    }

    @Test fun previewCapNeverLosesOriginalCountOrClaimsAllCodesShown(){
        val raw="00 00 FF "+"6E 00 03 02 ".repeat(30).trimEnd()
        val full=rows(raw).last()
        val decoded=requireNotNull(J1939DtcSnapshotLog.render(full))
        assertEquals(30,decoded.lineSequence().count{it.startsWith("SPN ")})
        val old=full.substringBefore("CODES=")+"CODES="+List(24){"110/3/2"}.joinToString(",")
        val text=requireNotNull(J1939DtcSnapshotLog.render(old))
        assertEquals(24,text.lineSequence().count{it.startsWith("SPN ")})
        assertTrue(text.contains("Показано 24 из 30"))
        assertTrue(text.contains("Распознано записей 30"))
    }

    @Test fun largeListsKeepAllPagesAndRejectBrokenOffsets() {
        for (read in listOf(CdpEmissionRead.DM1, CdpEmissionRead.DM2)) {
            for (count in listOf(24,25,100,101,200,446,447)) {
                val codes=List(count){ CdpJ1939DtcCandidate(524286-it,31,126) }
                val ecu=CdpJ1939EcuReply(253, emptyList(), codes, 0)
                val pages=J1939DtcSnapshotLog.rows(route,read,CdpJ1939Reply.Data(listOf(ecu),0)).drop(1)
                assertTrue(pages.all { it.length <= 2048 })
                val lines=pages.flatMap { requireNotNull(J1939DtcSnapshotLog.render(it)).lines() }
                assertEquals(codes.map { "SPN ${it.spn} · FMI 31 · OC 126 (кандидат)" },
                    lines.filter { it.startsWith("SPN ") })
                if(count>24) {
                    assertNull(J1939DtcSnapshotLog.render(pages.first().replace("OFFSET=0","OFFSET=1")))
                    assertNull(J1939DtcSnapshotLog.render(pages.first().replace("OFFSET=0","OFFSET=500")))
                    assertNull(J1939DtcSnapshotLog.render(pages.first().replaceFirst("524286/31/126,","")))
                }
            }
        }
    }

    @Test fun malformedOrImpossibleDerivedRowsRejected(){
        val valid=rows("00 00 FF 6E 00 03 02").last()
        for(bad in listOf(valid.replace("SA=0","SA=254"),valid.replace("READ=DM1","READ=DM12"),
            valid.replace("COUNT=1","COUNT=0"),valid.replace("CODES=110/3/2","CODES=110/32/2"),
            valid.replace("UNRESOLVED=0","UNRESOLVED=1"),valid.replace(route.name,"UNKNOWN"),
            valid.replace("CODES=110/3/2","CODES=524287/3/2"),valid.replace("CODES=110/3/2","CODES=110/3/127"))){
            assertNull(bad,J1939DtcSnapshotLog.render(bad))
        }
    }

    @Test fun durableSnapshotRemainsAfterFailedEndAndIsNotVehicleHistory(){
        val dir=java.nio.file.Files.createTempDirectory("dtc-history").toFile()
        try {
            val journal=AutocomLocalJournal(dir)
            var time=0L
            val session=journal.begin("j1939pilot",1){time}
            time=10
            session.event("SPP_CONNECTED")
            time=20
            val raw="*00 00 FF 6E 00 03 02\r".toByteArray()
            session.bytes("TX_ATTEMPT","*608V00_FE_CA\r".toByteArray())
            session.event("TX_OK")
            session.bytes("RX",raw)
            assertTrue(session.snapshot(rows("00 00 FF 6E 00 03 02")))
            time=100
            assertTrue(journal.end(session,"FAILED","CLOSE_UNCONFIRMED"))
            val log=dir.listFiles()!!.single().readText()
            val ui=BluetoothReadingReview.rows(log)
            assertTrue(ui.first().contains("не завершён"))
            assertTrue(ui.any{it.contains("SPN 110 · FMI 3 · OC 2")})
            assertTrue(log.contains(raw.joinToString(" "){ "%02X".format(it) }))
            val bench=BluetoothReadingReview.rows(log.replace("MODE=j1939pilot","MODE=j1939bench"))
            assertFalse(bench.any{it.contains("SPN 110 · FMI 3 · OC 2")})
        } finally {dir.deleteRecursively()}
    }
}
