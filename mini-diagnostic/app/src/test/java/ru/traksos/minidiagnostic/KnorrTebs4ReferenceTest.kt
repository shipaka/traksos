package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class KnorrTebs4ReferenceTest {
    @Test fun selectedCodesAndNamespaces() {
        assertEquals(129,KnorrTebs4Reference.count)
        assertEquals("Датчик колеса SAL",KnorrTebs4Reference.lookup("137")?.first)
        assertEquals("КЗ на массу",KnorrTebs4Reference.lookup("140")?.second)
        assertEquals("Давление питания",KnorrTebs4Reference.lookup("121")?.first)
        assertEquals("Недостаточное напряжение",KnorrTebs4Reference.lookup("10")?.second)
        assertNotNull(DisplayReferenceLookup.find(DisplayReferenceEdition.KNORR_TEBS4,"137"))
        assertTrue(DisplayReferenceEdition.entries.none { it.name=="KNORR_KB4TA" })
        assertTrue(ReferenceSelection.forTarget("kb-kb4ta").isEmpty())
        assertTrue(ReferenceSelection.forTarget("kb-kb4ta-d").isEmpty())
        for(code in listOf("9","11","41","44","58","95","96","100","107","130","148","153","155","165","171","0","173","0137","2/4","89FF")) assertNull(KnorrTebs4Reference.lookup(code))
    }
    @Test fun legacyWheelCircuitCodesRemainScopedAndSourceExplicit() {
        val edition=DisplayReferenceEdition.KNORR_TEBS4
        listOf("SAL","SAR","SL","SR").forEachIndexed{i,channel->
            val key=(141+i).toString()
            val row=KnorrTebs4Reference.lookup(key)!!
            assertEquals("Датчик колеса $channel",row.first)
            assertTrue(row.second.contains("Обрыв или КЗ на питание (EN)"))
            assertTrue(row.second.contains("RU указывает только КЗ на питание"))
            val shown=DisplayReferenceLookup.find(edition,key)!!
            assertEquals(row.first,shown.component)
            assertEquals(row.second,shown.condition)
            assertEquals(KnorrTebs4Reference.CROSS_CHECK,shown.source)
            assertTrue(shown.exactPair)
            assertNull(KnorrTebs4Reference.lookup("0$key"))
            assertNull(DisplayReferenceLookup.find(DisplayReferenceEdition.KNORR_G2_TD2077,key))
        }
        assertEquals(KnorrTebs4Reference.SOURCE,DisplayReferenceLookup.find(edition,"137")!!.source)
        assertNull(DisplayReferenceLookup.find(edition,"B4"))
        assertNull(DisplayReferenceLookup.find(edition,"8F"))
    }

}
