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
    @Test fun explicitVehicleFilterDoesNotSendPartialOrOldFields(){
        val q=MiniDtcQuery(value="84",filterVehicle=true,kind="trailer",make="Schmitz",model="S",year="2023")
        assertEquals(mapOf("spn" to "84","kind" to "trailer","make" to "Schmitz","model" to "S","year" to "2023"),q.fields())
        assertFalse(q.copy(model="").valid())
        assertFalse(q.copy(year="+999").valid())
        assertEquals(mapOf("spn" to "84"),q.copy(filterVehicle=false).fields())
    }
}
