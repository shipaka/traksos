package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MiniRepairAutoPolicyTest {
    @Test fun noBackgroundWithoutAllRequiredConditions(){
        assertTrue(MiniRepairAutoPolicy.allowed(true,true,true))
        for(channel in listOf(false,true))for(consent in listOf(false,true))for(key in listOf(false,true))for(stopped in listOf(false,true))
            assertEquals(channel&&consent&&key&&!stopped,MiniRepairAutoPolicy.allowed(channel,consent,key,stopped))
    }
}
