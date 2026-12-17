package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniTechBaseDtcCatalogTest {
    @Test fun j1939DoesNotGuessProtocolFromAnExactNumber(){
        assertEquals(mapOf("spn" to "84"),MiniDtcQuery(value="000084").fields())
        assertEquals(mapOf("spn" to "84","fmi" to "2"),MiniDtcQuery(value="84",fmi="02").fields())
        assertEquals(mapOf("code" to "084"),MiniDtcQuery(bySpn=false,value="084",fmi="2",year="2020").fields())
        assertFalse(MiniDtcQuery(value="524288").valid())
        assertFalse(MiniDtcQuery(value="84",fmi="32").valid())
        assertFalse(MiniDtcQuery(value="84",fmi="2x").valid())
    }
    @Test fun overflowRemainsInvalidInsteadOfSearchingAnotherCodeOrYear(){
        val q=MiniDtcQuery(value="524286",fmi="17",filterVehicle=true,make="Volvo",model="FH4",year="2020")
        assertTrue(q.valid())
        for(raw in listOf("5242860"," 5242860","524286" + "0".repeat(300))){
            val entered=q.copy(value=miniDtcRetainInvalidInput(raw))
            assertFalse(entered.codeInputValid())
            assertFalse(entered.valid())
        }
        assertFalse(q.copy(fmi=miniDtcRetainInvalidInput("170")).valid())
        assertFalse(q.copy(year=miniDtcRetainInvalidInput("20200")).valid())
        assertFalse(q.copy(bySpn=false,value=miniDtcRetainInvalidInput("A".repeat(121))).valid())
        assertFalse(q.copy(make=miniDtcRetainInvalidInput("V".repeat(121))).valid())
        assertEquals(mapOf("spn" to "0","fmi" to "0"),MiniDtcQuery(value="0",fmi="0").fields())
        assertEquals(mapOf("spn" to "524286"),q.copy(fmi="",filterVehicle=false).fields())
    }
    @Test fun reselectingActiveFormatPreservesExactInputAndVehicleScope(){
        val q=MiniDtcQuery(value="524286",fmi="17",filterVehicle=true,make="Volvo",model="FH4",year="2020")
        assertSame(q,q.selectFormat(bySpn=true))
        val exact=q.selectFormat(bySpn=false)
        assertEquals(q.copy(bySpn=false,value="",fmi=""),exact)
        assertSame(exact,exact.selectFormat(bySpn=false))
        assertEquals(q.copy(value="",fmi=""),exact.selectFormat(bySpn=true))
    }
    @Test fun explicitVehicleFilterDoesNotSendPartialOrOldFields(){
        val q=MiniDtcQuery(value="84",filterVehicle=true,kind="trailer",make="Schmitz",model="S",year="2023")
        assertEquals(mapOf("spn" to "84","kind" to "trailer","make" to "Schmitz","model" to "S","year" to "2023"),q.fields())
        assertFalse(q.copy(model="").valid())
        assertFalse(q.copy(year="+999").valid())
        assertEquals(mapOf("spn" to "84"),q.copy(filterVehicle=false).fields())
    }
}
