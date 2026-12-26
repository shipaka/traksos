package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniDtcHistorySeedTest {
    private fun seed(raw:String="J1939:84:2",protocol:String="J1939",scope:String="vehicleId",
        make:String="Example",model:String="T1",account:String="fixture",context:String="ENGINE · J1939 · SA 0")=
        miniDtcHistorySeed(raw,protocol,scope,make,model,account,context)

    @Test fun canonicalJ1939HistoryHasCandidateQueryWithoutYearOrIdentityConversion(){
        // The former direct fault lookup cannot accept a structured history key; keep it that way.
        assertNull(MiniSharedTechBaseMaterialRules.capturedCode("J1939:84:2"))
        val s=seed()!!
        assertEquals("fixture",s.accountId)
        assertEquals("ENGINE · J1939 · SA 0",s.contextLine)
        assertEquals(mapOf("spn" to "84","fmi" to "2","kind" to "truck","make" to "Example","model" to "T1"),s.query.fields())
        assertTrue(s.query.bySpn)
        assertEquals("",s.query.year)
        assertNull(seed(protocol="UDS"))
        assertNull(seed(scope="trailerId"))
        assertNull(seed(scope="orderId"))
    }
    @Test fun declaredHistoryCannotOpenAnOtherwiseLinkedCardOrSurviveRelink(){
        val s=seed()!!
        val resource=MiniDtcLink("fixture-card","r1","Fixture card")
        val item=MiniDtcCandidate("J1939","Source","ECU","84:2","Title",listOf(resource))
        assertTrue(miniDtcVisibleLinks(s,item).isEmpty())
        assertEquals(listOf(resource),miniDtcVisibleLinks(null,item))
        assertTrue(miniDtcHistoryScopeCurrent(s,"fixture",false))
        assertFalse(miniDtcHistoryScopeCurrent(s,"another",false))
        assertFalse(miniDtcHistoryScopeCurrent(s,"fixture",true))
        assertFalse(miniDtcHistoryScopeCurrent(s,null,false))
        assertTrue(miniDtcHistoryScopeCurrent(null,null,true))
    }
    @Test fun noGuessingMalformedOrOtherProtocol(){
        for(v in listOf("UDS:0001AF","J1587:6:PID:1:0","84:2","SPN 84 FMI 2","J1939:084:2",
            "J1939:84:02","J1939:524288:2","J1939:84:32"," J1939:84:2","J1939:84:2:0","J1939:84:-1"))
            assertNull(v,seed(raw=v))
        assertNotNull(seed(raw="J1939:0:0"))
        assertNotNull(seed(raw="J1939:524287:31"))
        assertNull(seed(make=""))
        assertNull(seed(model=""))
        assertNull(seed(account=""))
        assertNull(seed(context="\n"))
    }
}
