package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class HdSignalBindingsTest {
    private val frame = "0cf00400#507d870032ffffff"
    private fun query(vararg words:String) = HdSignalBindings.prepare(arrayOf(*words))

    @Test fun engineReferences() {
        val rpm = query("spn=190","sa=00",frame)
        for (name in listOf("8hdscaems_emd1_1","8hdmb_mcm_1","9hdvolvo_d13c_fh4_1",
            "9hdren_mid128_db_d11a_1","9hdmanedc17_1")) {
            assertTrue(rpm.accepts(name,true))
            assertFalse(rpm.accepts(name,false))
            assertTrue(rpm.describe(name).contains("1600.0"))
        }
        assertTrue(query("spn=4154","sa=00",frame).describe("8hdmb_mcm_1").contains("10.625"))
        assertTrue(query("spn=190","sa=00","0cf00400#ffffffffffffffff")
            .describe("8hdmb_mcm_1").contains("недоступно"))
    }
    @Test fun mixedGroups() {
        assertFalse(query("spn=95").accepts("8hdmb_bus_cpc_1",true))
        assertTrue(query("spn=95").accepts("8hdmb_mcm_1",true))
        assertFalse(query("spn=96").accepts("8hdmb_mcm_1",true))
        assertFalse(query("spn=598").accepts("8hdmb_ebs_1",true))
        assertTrue(query("spn=1087").accepts("9hdsca_aps2_1",true))
    }
    @Test fun noGuessing() {
        for (name in listOf("8hdscagmsopc4_1","9hdzf_astronic2_man","9hdallison_gen5_styr")) {
            assertTrue(query("pgn=61445").accepts(name,true))
            assertFalse(query("spn=190").accepts(name,true))
        }
        assertTrue(query("block=unknown").accepts("9hdscaemsother_1",true))
        assertNotNull(query(frame).error)
        assertNotNull(query(frame,"sa=10").error)
        assertNotNull(query(frame,"sa=00","pgn=61445").error)
        assertNotNull(query("sa=00","18daff00#507d870032ffffff").error)
        assertNotNull(query("spn=190","spn=513").error)
    }
}
