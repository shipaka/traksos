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
    @Test fun k3AndCanTracesAreNotInterchangeable(){
        val k="*64B_03_81_10_F0_3E"
        val ext="*64B_03_80_1B_F0_01_3E"
        assertEquals(listOf("64B_03,3,,10,TX_ATTEMPT,","64B_03,3,,1B,TX_ATTEMPT,"),scan(tx(k),tx(ext)))
        assertTrue(scan(tx(k.replace("10","1B")),tx(ext.replace("03","07"))).isEmpty())
        val open="*668_1_500_18DA11F2_18DAF211_000_18DA11F2_02_3E_00_00_00_00_00_00_050_22_F1_91#"
        val query=tx("*608_19_02_FF")
        val response=rx("*89 2 255 1 2 3 8")
        val rows=scan(tx(open),rx("*256"),query,response)
        assertEquals("668_1,unknown,500,11,UDS19_SHAPE,1",rows.last())
        assertFalse(scan(tx(open),rx("*!"),query,response).any{"UDS19" in it})
        val direct=scan(tx(open),line("RX","*98 241 "),rx("145 49 50"),query,
            rx("*89 2 127 10 155 23 36 8 12 33 1"))
        assertTrue("668_1,unknown,500,11,F191_PAYLOAD,2" in direct)
        assertTrue(direct.any{"UDS19_DTC_0A9B17_STATUS_24" in it})
        assertTrue(direct.any{"UDS19_DTC_080C21_STATUS_01" in it})
        assertFalse(direct.any{"49 50" in it})
        for(badId in listOf("*255","*98 241 145 255 0","*98 241 145 300","*98 241 144 49")){
            assertFalse(scan(tx(open),rx(badId),query,response).any{"UDS19" in it})
        }
        val id=rx("*98 241 145 49")
        assertTrue(scan(tx(open),id,query,rx("*127 25 49")).last().contains("UDS19_NRC_31"))
        for(badList in listOf("*89 2 1 1 2 3 8","*89 2 255 1 2 3 8 9","*89 2 255 255 255 255 255")){
            assertFalse(scan(tx(open),id,query,rx(badList)).any{"UDS19_DTC" in it})
        }
        for(bad in listOf(open.replace("F211","F210"),open.replace("11","FF"),
                open.replace("668_1","668_2"),open.dropLast(1))){
            assertTrue(scan(tx(bad),query,response).isEmpty())
        }
        for(boundary in listOf(start,tx("*607"),"2 END OK")){
            assertFalse(scan(tx(open),rx("*256"),boundary,query,response).any{"UDS19" in it})
        }
        assertFalse(scan(tx(open),rx("*256"),query,rx("*89 2 255 1")).any{"SHAPE" in it})
    }
    @Test fun exactSerialAndCanOpeningsOnly(){
        val e8="*66B_1_125_18CEC8E8_18CEE8C8_000_0B_18CEC8E8_0B_02_3E_00_FF_FF_FF_FF_100#"
        val engine="*667_0_500_24A_54A_64A_24A_01_3E_00_00_00_00_00_00_400_3E#"
        val probes=listOf(e8,TrailerIso7638.F1,engine,"*660_A8_8A_1E","*660_9B_92_1E","*66F_80")
        for(cmd in probes){
            assertEquals(1,scan(tx(cmd)).size)
            assertTrue(scan(tx(cmd.dropLast(1)),tx(cmd+"0")).isEmpty())
        }
        assertTrue(scan(tx(e8),rx("*256")).last().endsWith(",ADAPTER_256,"))
        assertTrue(scan(tx(e8.replace("_02_3E","_01_3E")),tx(engine.replace("_400","_401"))).isEmpty())
        assertEquals("66F_80,unknown,,80,CABLE_REJECTED,",
            scan(tx("*66F_80"),line("RX","*Wrong "),rx("cable!")).last())
    }
    @Test fun isuzu29RequiresOrderedSetupAndClose(){
        val prefix=listOf(tx("*655_6C_F1"),rx("*1"),tx("*605_k_2000_6C_29_F1_3F"),
            line("RX","*"),rx("2000"),tx("*203"),rx("*1 2400"),tx("*608_6C_29_F1_19_D2_FF_00"))
        val code=rx("*108 241 41 89 66 83 16 89 0 0 210 ")
        val empty=rx("*108 241 41 89 0 0 210 ")
        val close=listOf(tx("*607"),rx("*1"),tx("*203"),rx("*1 2400"),tx("*203"),rx("*0 2400"))
        fun rows(lines:List<String>)=scan(*lines.toTypedArray())
        assertTrue(rows(prefix+code).last().endsWith("TK4_C0253,1"))
        assertTrue(rows(prefix+empty+close).last().endsWith("TK4_EMPTY_CLOSED,0"))
        assertFalse(rows(prefix+empty+close.dropLast(1)).any{"EMPTY" in it})
        for(i in prefix.indices)assertFalse(rows(prefix.filterIndexed{j,_->i!=j}+code).any{"C0253" in it})
        assertFalse(rows(prefix+start+code).any{"C0253" in it})
        assertEquals("619_07,unknown,,C0,NO_RESPONSE,",scan(tx("*619_07_80_C0_F1_01_3E"),rx("*No respons")).last())
        assertTrue(scan(tx("*667_0_500_7E2_5EA_7EA_7E2_01_3E_00_00_00_00_00_00_400_20#"),rx("*255"))
            .last().endsWith("7E2_5EA_7EA,NO_DATA_255,"))
    }
    @Test fun pilotAndFragmentedObd(){
        val rows=scan(tx("*65B_BC_500"),rx("*!"),tx("*652_9_8"),line("RX","*ISO 15765-4 "),rx("(CAN 29-250)"))
        assertEquals("65B_BC,11/12,500,,ADAPTER_BANG,",rows[1])
        assertEquals("652_9_8,unknown,250,,ISO15765_4_29BIT,",rows.last())
    }
}
