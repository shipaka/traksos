package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class J1939DtcTextTest {
    @Test fun knownParameterAndFailureModeAreBothVisible(){
        val text=J1939DtcText.candidate(110,3,2)
        assertTrue(text.startsWith("SPN 110 · FMI 3 · OC 2 (кандидат)"))
        assertTrue(text.contains("Температура охлаждающей жидкости"))
        assertTrue(text.contains("Повышенное напряжение"))
        assertTrue(text.contains("не диагноз конкретного ЭБУ"))
    }

    @Test fun unknownParameterDoesNotSuppressKnownFailureMode(){
        val text=J1939DtcText.candidate(524286,5,null)
        assertTrue(text.startsWith("SPN 524286 · FMI 5 · OC ?"))
        assertTrue(text.contains("Параметр не расшифрован"))
        assertTrue(text.contains("Малый ток или обрыв цепи"))
    }

    @Test fun unknownFmiDoesNotSuppressKnownParameter(){
        for(fmi in listOf(20,21,30)){
            val text=J1939DtcText.candidate(110,fmi,0)
            assertTrue(text.startsWith("SPN 110 · FMI $fmi · OC 0"))
            assertTrue(text.contains("Температура охлаждающей жидкости"))
            assertTrue(text.contains("Характер неисправности не расшифрован"))
        }
    }

    @Test fun extensionScopePreservedWithoutAssumingVehicleIdentity(){
        val text=J1939DtcText.candidate(161,9,126)
        assertTrue(text.contains("Частота вращения первичного вала КПП"))
        assertTrue(text.contains("только обозначение параметра"))
        assertTrue(text.contains("не диагноз конкретного ЭБУ"))
    }

    @Test fun allFmiValuesRetainNumericFieldsAndQualification(){
        for(fmi in 0..31){
            val text=J1939DtcText.candidate(110,fmi,1)
            assertTrue(text.startsWith("SPN 110 · FMI $fmi · OC 1 (кандидат)"))
            assertTrue(text.contains("не диагноз конкретного ЭБУ"))
            assertEquals(1,text.lineSequence().count())
        }
    }
}
