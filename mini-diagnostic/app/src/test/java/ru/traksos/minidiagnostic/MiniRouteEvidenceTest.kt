package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniRouteEvidenceTest {
    private fun line(dir:String,s:String)="1 "+dir+" "+s.map{it.code.toString(16).uppercase().padStart(2,'0')}.joinToString(" ")
    private fun tx(s:String)=line("TX_ATTEMPT",s+"\r")
    private fun rx(s:String)=line("RX",s+"\r")
    private fun scan(vararg rows:String)=mutableListOf<String>().also{out->
        MiniRouteEvidence.scan(rows.asSequence()){out.add(it)}
    }
    private val start="START UTC_EPOCH_MS=1 MODE=scaniaS6"
    private val init=tx("*66A_1_250_18DA19FA_18DAFA19_000_0")
    private val read=tx("*608_17_FF_FF")
    @Test fun listAndNoData(){
        val rows=scan(start,init,rx("*256"),tx("*203"),rx("*0"),read,rx("*87 0"),read,rx("*255"))
        assertEquals("66A_1,unknown,250,19,S6_LIST,0",rows[2])
        assertTrue(rows.last().endsWith("NO_DATA_255,"))
    }
    @Test fun rejectShortStaleOrUnopened(){
        for(boundary in listOf(start,tx("*607"),"2 END OK")){
            assertFalse(scan(start,init,rx("*256"),read,rx("*87 1"),boundary,read,rx("*87 0")).any{"S6_LIST" in it})
        }
        assertFalse(scan(start,init,rx("*!"),read,rx("*87 0")).any{"S6_LIST" in it})
    }
    @Test fun pilotAndFragmentedObd(){
        val rows=scan(tx("*65B_BC_500"),rx("*!"),tx("*652_9_8"),line("RX","*ISO 15765-4 "),rx("(CAN 29-250)"))
        assertEquals("65B_BC,11/12,500,,ADAPTER_BANG,",rows[1])
        assertEquals("652_9_8,unknown,250,,ISO15765_4_29BIT,",rows.last())
    }
}
