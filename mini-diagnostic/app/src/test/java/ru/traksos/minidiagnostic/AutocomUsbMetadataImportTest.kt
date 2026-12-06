package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class AutocomUsbMetadataImportTest {
    private val sample="TX *20A\nRX *CDP+\nTX *200\nRX *123456789\nTX *201\nRX *1622\n"
    @Test fun importsCleanExcerpt(){
        assertEquals(3,AutocomUsbMetadataImport.read(sample.byteInputStream())!!.observations.size)
    }
    @Test fun refusesOtherCommandsAndDuplicate(){
        for(s in listOf(sample+"TX *999\nRX *1\n",sample+"TX *201\nRX *1622\n",sample.dropLast(10))){
            assertNull(AutocomUsbMetadataImport.read(s.byteInputStream()))
        }
    }
    @Test fun refusesBinaryAndOversize(){
        assertNull(AutocomUsbMetadataImport.read(byteArrayOf(0,1,2).inputStream()))
        assertNull(AutocomUsbMetadataImport.read("A".repeat(8193).byteInputStream()))
    }
}
