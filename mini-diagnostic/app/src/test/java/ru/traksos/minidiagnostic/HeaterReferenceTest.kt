package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class HeaterReferenceTest {
    @Test fun separatedFormatsAndAmbiguity(){
        val f=DisplayReferenceEdition.WEBASTO_AT2000STC_F
        val h=DisplayReferenceEdition.WEBASTO_AT2000STC_HEX
        val e=DisplayReferenceEdition.EBERSPACHER_AIRTRONIC2_CAN
        val l=DisplayReferenceEdition.EBERSPACHER_AIRTRONIC2_LIN
        assertTrue(DisplayReferenceLookup.find(f,"F00")!!.condition!!.contains("ЭБУ"))
        assertNull(DisplayReferenceLookup.find(h,"00"))
        assertNull(DisplayReferenceLookup.find(f,"F13"))
        assertTrue(DisplayReferenceLookup.find(h,"0x84")!!.condition!!.contains("Пониженное"))
        assertNull(DisplayReferenceLookup.find(f,"84"))
        assertTrue(DisplayReferenceLookup.find(l,"010")!!.condition!!.contains("P000310"))
        assertTrue(DisplayReferenceLookup.find(l,"010")!!.condition!!.contains("P000311"))
        assertNotNull(DisplayReferenceLookup.find(e,"P000122"))
        assertNull(DisplayReferenceLookup.find(l,"122"))
        assertNull(DisplayReferenceLookup.find(l,"10"))
        assertNull(DisplayReferenceLookup.find(e,"P000010"))
        assertNull(DisplayReferenceLookup.find(e,"P000310\n"))
        assertEquals(DisplayBatchSourceClass.AUXILIARY,DisplayReferenceBatch.sourceClass(l))
    }
    @Test fun exportCounts(){
        val rows=HeaterReference.exportRows()
        assertEquals(156,rows.size)
        assertEquals(15,rows.count{it.family=="auxiliary:WEBASTO_AT2000STC_F"})
        assertEquals(34,rows.count{it.family=="auxiliary:WEBASTO_AT2000STC_HEX"})
        assertEquals(59,rows.count{it.family=="auxiliary:EBERSPACHER_AIRTRONIC2_CAN"})
        assertEquals(48,rows.count{it.family=="auxiliary:EBERSPACHER_AIRTRONIC2_LIN"})
        assertEquals(rows.size,rows.distinctBy{Triple(it.family,it.format,it.code)}.size)
        assertTrue(rows.all{it.scope.isNotBlank()&&it.source.startsWith("https://")})
    }
}
