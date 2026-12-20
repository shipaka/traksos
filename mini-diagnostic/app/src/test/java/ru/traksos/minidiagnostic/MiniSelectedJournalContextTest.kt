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
