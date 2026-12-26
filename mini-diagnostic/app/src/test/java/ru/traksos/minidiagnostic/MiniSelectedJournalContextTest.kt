package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniSelectedJournalContextTest {
    private fun network(vararg events:String)=listOf("START UTC_EPOCH_MS=123 MODE=j1939pilot")+
        events.mapIndexed{i,e->"$i EVENT $e"}
    @Test fun selectionOnlyFromCompleteInitialTags(){
        val lines=network("SELECTED_READ_V1","SEL_MAKE_000_4D414E","SEL_MODEL_000_544758",
            "SEL_YEAR_2020","SEL_SYSTEM_BRAKES","SEL_MODE_J1939_NETWORK","SELECTED_READ_COMPLETE")
        val selected=MiniSelectedJournalContext.selected(lines)
        assertEquals("MAN · TGX · 2020 · ABS / EBS",selected?.label)
        assertNull(MiniSelectedJournalContext.selected(lines.dropLast(1)))
        assertNull(MiniSelectedJournalContext.selected(lines.map{it.replace("SEL_MODE_J1939_NETWORK","SEL_MODE_ADDRESSED_LIST")}))
        assertNull(MiniSelectedJournalContext.selected(lines.map{it.replace("SEL_MODEL_000_544758","SEL_MODEL_001_544758")}))
        assertNull(MiniSelectedJournalContext.selected(lines.map{it.replace("SEL_MODEL_000_544758","SEL_MODEL_000_FF")}))
    }
    @Test fun scaniaSelectionSurvivesProcessRestartBeforeLinkOrTerminal() {
        val directory=java.nio.file.Files.createTempDirectory("mini-scania-context").toFile()
        try {
            val vehicle=MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate("Scania",listOf("G")),"G",2011,null)!!
            val journal=AutocomLocalJournal(directory)
            var now=100L
            val session=journal.begin("scaniaS6",123){now++}
            vehicle.scaniaJournalEvents("0B").forEach(session::event)
            // Writer is not ended. Reopen through the actual history entry point
            // as on process restart; no live Bluetooth or ECU transaction exists.
            val orphan=AutocomLocalJournal(directory).readingFiles().single()
            val lines=orphan.readLines()
            val selected=MiniSelectedJournalContext.selected(lines)
            assertEquals("Scania · G · 2011 · ЭБУ 0B",selected?.label)
            assertEquals("SCANIA_OEM",selected?.mode)
            val summary=AutocomJournalStats.parse(lines.asSequence())!!
            assertNull(summary.openedMs)
            assertTrue(summary.incomplete)
            assertEquals(0L,summary.attemptedTxBytes)
            assertNull(summary.outcome)
            assertFalse(MiniFamilyHistory.scania(orphan.readText())!!.connected)
            assertFalse(MiniFamilyHistory.scania(orphan.readText())!!.clean)
        }finally{directory.deleteRecursively()}
    }

    @Test fun scaniaTagsRejectWrongModesScopeAndBrokenInputButAllowCompletePrefix() {
        val truck=MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate("Scania",listOf("G")),"G",2011,null)!!
        fun lines(target:String?):List<String> = listOf("START UTC_EPOCH_MS=123 MODE=scaniaS6")+
            truck.scaniaJournalEvents(target).mapIndexed{i,e->"$i EVENT $e"}
        val one=lines("00")
        assertEquals("Scania · G · 2011 · ЭБУ 00",MiniSelectedJournalContext.selected(one)?.label)
        val all=lines(null)
        assertEquals("Scania · G · 2011",MiniSelectedJournalContext.selected(all)?.label)
        // COMPLETE is sufficient; route metadata and transport can follow.
        assertNotNull(MiniSelectedJournalContext.selected(one.dropLast(2)))
        assertNull(MiniSelectedJournalContext.selected(one.dropLast(3)))
        fun replace(from:String,to:String)=one.map{it.replace(from,to)}
        for(bad in listOf(
            replace("SEL_MODE_SCANIA_OEM","SEL_MODE_J1939_NETWORK"),
            replace("SEL_ECU_S6_00","SEL_ECU_S6_FF"),
            replace("SEL_ECU_S6_00","SEL_ECU_MR"),
            replace("SEL_YEAR_2011","SEL_YEAR_2018"),
            replace("SEL_MAKE_000_5363616E6961","SEL_MAKE_000_4D414E"),
            replace("SCANIA_2011_CAN250","SCANIA_2012_CAN250"),
            replace("SCANIA_ROUTES_1","SCANIA_ROUTES_27"),
            replace("MODE=scaniaS6","MODE=j1939pilot"),
            one.take(1)+listOf("0 EVENT SPP_CONNECTED")+one.drop(1)
        )) assertNull(MiniSelectedJournalContext.selected(bad))
        assertNull(MiniSelectedJournalContext.selected(all.map{it.replace("SCANIA_ROUTES_27","SCANIA_ROUTES_1")}))
    }

    @Test fun allActualUnsentWriterFormatsAppearInHistoryWithRealContext() {
        val directory=java.nio.file.Files.createTempDirectory("mini-blocked-context").toFile()
        try {
            val journal=AutocomLocalJournal(directory)
            val vehicle=MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate("Scania",listOf("G")),"G",2018,null)!!
            assertTrue(journal.autoReadBlocked(vehicle,"NO_OEM_READ_PROFILE",null,123){0L})
            assertTrue(journal.trailerBlocked("WABCO TEBS E · прицеп","Нет подтверждённого маршрута",124){0L})
            assertTrue(journal.trailerBlocked("Knorr TEBS G1/G2 · прицеп","ADAPTER_BUSY",125){0L})
            assertTrue(journal.recordUnsupportedSelection("MAN","TGX",2013,"ENGINE",126){0L})
            val files=journal.readingFiles()
            assertEquals(4,files.size)
            val contexts=files.map{MiniSelectedJournalContext.blocked(it.readLines())}
            assertEquals(setOf(
                "Scania / G / 2018 / ALL · причина: NO_OEM_READ_PROFILE",
                "WABCO_TEBS Нет подтверждённого маршрута WABCO TEBS E · прицеп",
                "KNORR_TEBS ADAPTER_BUSY Knorr TEBS G1/G2 · прицеп",
                "MAN / TGX / 2013 / ENGINE"
            ),contexts.toSet())
            for(file in files){
                val rows=BluetoothReadingReview.rows(file.readText())
                assertEquals("Ограничение диагностики",rows.first())
                assertEquals(3,rows.size)
                assertTrue(rows.last().contains("Запрос не отправлялся"))
                assertFalse(rows.any{it.contains("Ошибок нет")})
                val stats=AutocomJournalStats.parse(file.readLines().asSequence())!!
                assertEquals("NOT_ATTEMPTED",stats.outcome)
                assertEquals(0L,stats.attemptedTxBytes)
                assertNull(stats.openedMs)
            }
        }finally{directory.deleteRecursively()}
    }

    @Test fun invalidUnsentRowsNeverBecomeConfirmedOrReadableResult() {
        val header="START UTC_EPOCH_MS=123 MODE=addressedblocked"
        val end="0 END NOT_ATTEMPTED NO_OEM_READ_PROFILE HD_CLUES=0 Scania / G / 2018 / ALL"
        for(bad in listOf(
            listOf(header),
            listOf(header,end.replace("NOT_ATTEMPTED","SPP_CONNECTED")),
            listOf(header,end.replace("HD_CLUES=0","HD_CLUES=oops")),
            listOf(header,end.replace("NO_OEM_READ_PROFILE","invalid reason")),
            listOf(header,end.replace("HD_CLUES=0","HD_CLUES=2147483648")),
            listOf(header,end.replace("Scania","\u0000")),
            listOf(header,"0 EVENT SPP_CONNECTED",end),
            listOf(header,end,"1 TX_ATTEMPT 2A 32 30 41 0D"),
            listOf(header.replace("123","9223372036854775808"),end),
            listOf(header,"9223372036854775808 "+end.substringAfter(' ')),
            listOf(header,"0 END NOT_ATTEMPTED NO_CONFIRMED_ADDRESSED_PROFILE HD_CLUES=bad test"),
            listOf(header,"0 END NOT_ATTEMPTED WABCO_TEBS ")
        )){
            assertNull(MiniSelectedJournalContext.blocked(bad))
            assertTrue(BluetoothReadingReview.rows(bad.joinToString("\n",postfix="\n")).none{it.contains("Запрос не отправлялся")})
        }
    }

    @Test fun blockedIsLocalLimitationNeverWireEvidence(){
        val lines=listOf("START UTC_EPOCH_MS=123 MODE=addressedblocked",
            "0 END NOT_ATTEMPTED NO_CONFIRMED_ADDRESSED_PROFILE MAN / TGX / 2013 / ENGINE")
        assertEquals("MAN / TGX / 2013 / ENGINE",MiniSelectedJournalContext.blocked(lines))
        val stats=AutocomJournalStats.parse(lines.asSequence())
        assertNotNull(stats);assertEquals("NOT_ATTEMPTED",stats!!.outcome);assertNull(stats.openedMs)
        val forged=lines.take(1)+listOf("0 EVENT SPP_CONNECTED","1 TX_ATTEMPT 2A 32 30 41 0D",
            "2 EVENT TX_OK","3 RX 2A 43 44 50 2B 0D")+lines.last().replace("0 END","4 END")
        assertNull(AutocomJournalStats.parse(forged.asSequence()))
        assertNull(MiniSelectedJournalContext.blocked(forged))
        val wrapper="TRAKSOS AUTOCOM JOURNAL v1\n--- SESSION 00000000-0000-0000-0000-000000000001.log ---\n"
        for(log in listOf(lines,forged)){
            var exchanges=0
            val summary=MiniSppArchive.read((wrapper+log.joinToString("\n",postfix="\n")).byteInputStream(),{}){
                _,_,_,_,_->exchanges++
            }
            assertEquals(0,exchanges)
            assertTrue(summary.contains("принято сеансов 0"))
        }
    }
}
