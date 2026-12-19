package ru.traksos.minidiagnostic

import org.junit.Assert.assertEquals
import org.junit.Test

class PhoneAdapterCheckTest {
    @Test fun onlyKnownCompleteReportsPass() {
        for (fw in listOf("3200","3201")) {
            assertEquals(PhoneAdapterCheck.MATCH, PhoneAdapterCheck.classify("CDP+",fw,false,false))
            assertEquals(PhoneAdapterCheck.INCOMPLETE, PhoneAdapterCheck.classify("CDP+",fw,true,false))
            assertEquals(PhoneAdapterCheck.INCOMPLETE, PhoneAdapterCheck.classify("CDP+",fw,false,true))
        }
        assertEquals(PhoneAdapterCheck.UNKNOWN_MODEL, PhoneAdapterCheck.classify("CDP","3201",false,false))
        assertEquals(PhoneAdapterCheck.UNKNOWN_VERSION, PhoneAdapterCheck.classify("CDP+","3202",false,false))
        assertEquals(PhoneAdapterCheck.INCOMPLETE, PhoneAdapterCheck.classify("CDP+",null,false,false))
    }
}
