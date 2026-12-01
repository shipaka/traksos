package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test

class TruckCanFileImportTest {
    @Test fun acceptsValidFrame(){
        val text="0 18FECA00 00 FF 64 00 01 02 FF FF\n"
        assertEquals(text,TruckCanFileImport.read(text.byteInputStream()))
    }
    @Test fun rejectsBinaryAndOverlong(){
        assertNull(TruckCanFileImport.read(byteArrayOf(0,1,2).inputStream()))
        assertNull(TruckCanFileImport.read("A".repeat(TruckOfflineReview.MAX_INPUT+1).byteInputStream()))
    }
    @Test fun rejectsEmptyAndInvalid(){
        assertNull(TruckCanFileImport.read("".byteInputStream()))
        assertNull(TruckCanFileImport.read("0 18FECA00 BAD".byteInputStream()))
    }
}
