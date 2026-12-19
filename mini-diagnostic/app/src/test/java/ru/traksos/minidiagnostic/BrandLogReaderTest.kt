package ru.traksos.minidiagnostic
import org.junit.Test
import org.junit.Assert.*

class BrandLogReaderTest {
    private fun read(s:String)=BrandLogReader.read(s.byteInputStream())
    @Test fun csv(){
        val header="\uFEFFtarget;selector;tx;clock_tx;rx;clock_rx;raw_hex;redacted\r\n"
        val row="A8;22_1D_02;1;t;2;t;D0 07 00 00;0\r\n"
        val result=read(header+row.repeat(2)+row.replace("A8","A4")+row.replace(";0\r",";1\r")+row.replace("A8","91"))
        assertEquals(3,result.size)
        assertTrue(result.first().contains("3 из 5 · скрыто 1"))
        assertTrue(result[1].contains("2000 / 0"))
        assertTrue(result[2].contains("BS A4"))
    }
    @Test fun pairs(){
        val header="Запись;TX оригинала;RX оригинала;Адрес;Запрос;Данные HEX;U16 LE 1 (сырое);U16 LE 2 (сырое);В плане Mini;Эхо совпало\n"
        val row="B;110486;110608;91;22_1D_01;22 C8 61 00 00 8C;;;нет;да\n"
        val result=read(header+row+row.replace("да","нет")+row.replace("B;","A;"))
        assertEquals(3,result.size)
        assertTrue(result[1].contains("51234 / 97 / 35840"))
        assertTrue(result[1].contains("110608"))
    }
    @Test fun priorityOnly(){
        val rows=read(listOf("10FF8700","10FF8701","11FF8700","30FF8700").joinToString("\n"){it+"#7DFFFFFFFFFFFFFF"})
        assertEquals(2,rows.size)
        assertTrue(rows.last().contains("10FF8700"))
        assertTrue(rows.last().contains("50.0%"))
    }
    @Test fun log(){
        val r=read("(1.12) can0 18FF8700#7DFFFFFFFFFFFFFF\n18DAFA00#7DFFFFFFFFFFFFFF\n18FF8700#00\n18FF8700#7dffffffffffffff")
        assertEquals(2,r.size)
        assertTrue(r.last().contains("× 2"))
        assertTrue(r.last().contains("50.0%"))
    }
    @Test(expected=IllegalArgumentException::class) fun limit(){
        BrandLogReader.read(ByteArray(4194305).inputStream())
    }
}