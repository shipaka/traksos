package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniParameterImportTest {
    private val row="lab\tОбороты двигателя\tD 0 08_21_01 0 1 1 97 3 1 0,5 -40 0 0 0 0 999 0 0 0 0 0\n"
    private val file="MINI-PARAM-1\n"+row.repeat(454)

    @Test fun importFullTable() {
        assertTrue(file.length>32768)
        val text=MiniTextImport.parameterTable(file.byteInputStream())
        assertEquals(454,MiniParameterArchive.parse(text).size)
    }
    @Test(expected=IllegalArgumentException::class)
    fun normalLimitUnchanged() { MiniTextImport.read(file.byteInputStream(),file.length) }

    @Test(expected=IllegalArgumentException::class)
    fun noOversizedTable() { MiniTextImport.parameterTable(("MINI-PARAM-1\n"+"x".repeat(100000)).byteInputStream()) }

    @Test(expected=IllegalArgumentException::class)
    fun rejectWrongFile() { MiniTextImport.parameterTable(row.byteInputStream()) }
}
