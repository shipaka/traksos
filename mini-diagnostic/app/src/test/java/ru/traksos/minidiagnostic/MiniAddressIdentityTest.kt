package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniAddressIdentityTest {
    private fun review(s:String)=MiniIdentityPanelData.parse(7,"","",s)

    @Test fun eightPhysicalPairsWithNoImpliedEcuRole(){
        val pairs=(0..7).map{i->"7E$i 22F188 "+(0x7E8+i).toString(16)+" 62F188303$i"}
        val result=review(pairs.joinToString("\n"))
        assertTrue("Адресов ответа · 8" in result && "CAN 7EF" in result && "ASCII 07" in result)
        assertFalse("КПП" in result)
        val example=review(MiniCanIdentity.example)
        assertTrue("Адресов ответа · 2" in example && "ECM" in example.substringBefore("CAN 7E9"))
        assertTrue("TCM" in example.substringAfter("CAN 7E9"))
    }

    @Test fun normalFixedSwapsBothAddressesAndAllowsFunctionalRegulatedRequests(){
        val result=review("18DB33F1 22F810 18DAF103 62F81001\n18DA03F1 22F197 18DAF103 62F19747454152")
        assertTrue("CAN 18DAF103" in result && "GEAR" in result && "WWH-OBD" in result)
        assertTrue("29 бит" in review("18da19fa 22f186 18dafa19 62f18601"))
        for(bad in listOf("18DA03F1 22F197 18DAF104 62F19741","18DA03F1 22F188 18DAFA03 62F18841",
            "18DB33F1 22F810 18DAFA03 62F81001","18DAFFF1 22F187 18DAF1FF 62F18741",
            "18DA03F1 22F186 18DAF103 62F1860102","7E7 22F188 7E8 62F18841",
            "7DF 22F197 7E8 62F19741","7E1 22F197 7E9 62F18741",
            "7E0 22F190 7E8 62F19041","7DF 22F802 7E8 62F80241",
            "7DF 22F810 7E8 62F8100101","7DF 22F810 7E8 62F810",
            "7E1 22F197 7E9 7F1931","7E0 14FFFF 7E8 54","7DF 22F400 7E8 62F400FF",
            "7DF 22F810 7E8 62F81001\n7E0 22F810 7E8 62F81002",
            "7DF 22F810 7E8 62F81001\n18DB33F1 22F810 18DAF103 62F81001")){
            assertTrue(bad,review(bad).startsWith("Строка"))
        }
    }

    @Test fun positivePayloadsAndNegativeStatusesStayDistinct(){
        val r=review(listOf("F80040018000","F40080100001","F40C0C81","F41C14","F43003","F4310010","F44E0005")
            .joinToString("\n"){"7DF 22"+it.take(4)+" 7E8 62"+it})
        for(label in listOf("F802, F810, F811","F401, F40C, F420","800,25 об/мин","HD OBD","16 км","5 мин"))
            assertTrue(r,label in r)
        assertTrue("NRC 31" in review("7E0 22F188 7E8 7F2231"))
        assertTrue("нет итогового ответа" in review("7E0 22F188 7E8 7F2278"))
        assertTrue("0x0F · не определён" in MiniIdentityPanelData.parse(0,"","","*01 41 1C 0F"))
        assertTrue("WWH-OBD" in MiniIdentityPanelData.parse(0,"","","*01 41 1C 15"))
    }

    @Test fun expandedDidListDoesNotChangeTheMinimumEvidenceForModelMatching(){
        assertEquals(19,IdentityDid.entries.map{it.number}.toSet().size)
        for(did in IdentityDid.entries){
            val id=did.number.toString(16).uppercase()
            assertTrue(did.titleRu in review("7E0 22$id 7E8 62${id}01"))
        }
        val trace=MiniIdentityTrace.review("0 7E8 TX 22F188\n5 7E8 RX 62F1883031")
        assertEquals(AutocomRecordedOutcome.DECODED,trace.outcome)
        assertFalse(IdentityDid.entries.any{it.number in setOf(0xF190,0xF18C,0xF198,0xF19A)})
    }
}
