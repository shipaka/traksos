package ru.traksos.minidiagnostic

import org.junit.Test
import org.junit.Assert.*

class ExtendedReadingTest {
    private val field=ArchiveSignals.Field(61441,973,"EBC1",4,1,"0.4".toBigDecimal(),"0".toBigDecimal(),"%",250L)
    @Test fun sourceAndScale(){
        val raw="00 00 00 00 00 64 00 00 00&03 00 00 00 00 FF 00 00 00#"
        val data=ArchiveSignals.segments(raw)
        val fields=listOf(field,field.copy(spn=521),field.copy(pgn=61442))
        assertTrue(ExtendedReading.rows(fields,61441,data.getValue(0)).single().contains("40 %"))
        assertTrue(ExtendedReading.rows(fields,61441,data.getValue(3)).single().contains("недоступно"))
        assertNull(data[4])
        assertTrue(ArchiveSignals.segments(raw.replace("&03","&00")).isEmpty())
        assertTrue(ArchiveSignals.segments("00 01 02#").isEmpty())
        assertTrue(ExtendedReading.rows(fields,61441,ByteArray(7)).isEmpty())
    }
}