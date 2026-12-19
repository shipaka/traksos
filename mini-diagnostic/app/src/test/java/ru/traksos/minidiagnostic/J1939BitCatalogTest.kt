package ru.traksos.minidiagnostic

import org.junit.Test

class J1939BitCatalogTest {
    private val catalog=J1939BitCatalog.builtIn
    @Test fun allFourCodesAndEverySurroundingByte() {
        for(f in catalog.fields) for(n in 0..255) {
            val data=ByteArray(8){n.toByte()}
            val expected=(n shr mapOf(70 to 2,595 to 0,597 to 4,598 to 6).getValue(f.spn)) and 3
            check(f.raw(data)==expected)
            if(expected==2)check(f.describe(data).contains("Ошибка"))
            if(expected==3)check(f.describe(data).contains("Нет данных"))
            check(f.raw(ByteArray(f.byte1-1))==null)
        }
    }

    @Test fun sameResultFromPayloadAndCan() {
        val raw=requireNotNull(J1939BitCatalog.frame("65265","04 00 00 11 00 00 00 00"))
        val can=requireNotNull(J1939BitCatalog.frame("","18FEF181#0400001100000000"))
        check(can.source==129 && raw.source==null && can.pgn==raw.pgn && can.bytes.contentEquals(raw.bytes))
        check(catalog.fields.map{it.raw(can.bytes)}==listOf(1,1,1,0))
        check(catalog.search("spn=597 тормо",65265).single().spn==597)
        check(catalog.search("597",65266).isEmpty())
        check(catalog.search("").size==4)
        check(J1939BitCatalog.frame("","18EA0181#0400001100000000")?.pgn==0xEA00)
    }

    @Test fun malformedOrConflictingIdentifiers() {
        check(J1939BitCatalog.frame("61444","18FEF181#0400001100000000")==null)
        for(s in listOf("FF FF","18FEF181#00","18FEF1FF#0400001100000000","38FEF181#0400001100000000"))
            check(J1939BitCatalog.frame("",s)==null)
        for(s in listOf("","0","00 1","0x01","00 GG","00".repeat(1786)))
            check(J1939BitCatalog.frame("65265",s)==null)
        check(J1939BitCatalog.frame("59905","00")==null)
    }

    @Test fun dataFileAndLimits() {
        val f=J1939BitCatalog.parseRow("65168\t1254\t15\t0\t2\tETH\tTest\tA\tB\tC\tD")
        check(f.raw(ByteArray(8))==null)
        check(f.describe(ByteArray(15){-1})=="D · код 3")
        check(runCatching{J1939BitCatalog.parseRow("1\t1\t1\t7\t2\tT\tA\t0\t1\t2\t3")}.isFailure)
        for(n in listOf(0,398665,398666,398667))
            check(runCatching{J1939BitCatalog.read(ByteArray(n).inputStream())}.isFailure)
    }
}
