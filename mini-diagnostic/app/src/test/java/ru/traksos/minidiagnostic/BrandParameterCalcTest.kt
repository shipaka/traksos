package ru.traksos.minidiagnostic
import org.junit.Test
import org.junit.Assert.*
class BrandParameterCalcTest {
    private val calc=BrandParameterCalc
    @Test fun recordedWords(){
        assertTrue(calc.decode("MR A8 · 2103","39320DF501").contains("501"))
        assertTrue(calc.decode("MR A8 · 1D02","D0070000").contains("2000 / 0"))
        assertTrue(calc.decode("GS 89 · 1D01","2900FFFF").contains("41 / FFFF"))
        assertTrue(calc.decode("BS A4 · 1D02","0E000E00").contains("14 / 14"))
        assertTrue(calc.decode("GS 89 · 1D04","00000000").startsWith("Неизвестный"))
    }
    @Test fun exhaust(){
        val k="EMS S8 · 18FF8700"
        for (i in 0..255) {
            val result=calc.decode(k,i.toString(16).padStart(2,'0')+"FF".repeat(7))
            assertEquals(i<=250,result.contains("%"))
        }
        assertTrue(calc.decode(k,"7D".repeat(8)).contains("50.0%"))
        assertTrue(calc.decode(k,"FF").contains("HEX"))
        assertTrue(calc.decode(k,"GG".repeat(8)).contains("HEX"))
    }
    @Test fun flags(){
        val k="EMS S8 · 0CFF8100"
        val r=calc.decode(k,"A1201001FFFFFFFF")
        assertTrue(r.contains("автоматическая активна"))
        assertEquals(2,r.split("· да").size-1)
        assertTrue(calc.decode(k,"00201001FFFFFFFF").contains("версия"))
        assertTrue(calc.decode("EMS S8 · 18FF8600","56FFFFFFFFFFFFFF").contains("XPI"))
    }
}
