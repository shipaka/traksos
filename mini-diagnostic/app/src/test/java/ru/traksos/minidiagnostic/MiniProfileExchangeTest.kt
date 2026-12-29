package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
import ru.traksos.minidiagnostic.MiniProfileExchange.Kind

class MiniProfileExchangeTest {
    private fun read(s: String) = requireNotNull(MiniProfileExchange.read(s)) { s }
    private fun reject(vararg inputs: String) {
        for (s in inputs) {
            assertNull(s, MiniProfileExchange.read(s))
            assertTrue(s, MiniProfileIndex.find(s).isEmpty())
        }
    }
    private fun frame(dest: String, src: String, data: String, extended: Boolean = false): String {
        fun byte(n: Int) = (n and 255).toString(16).padStart(2,'0')
        val n = data.length / 2
        val h = if (extended) "80$dest$src" + byte(n) else byte(128+n)+dest+src
        val bytes = h+data
        return bytes + byte(bytes.chunked(2).sumOf { it.toInt(16) })
    }

    @Test fun physicalMatchesAndDoesNotGrantLiveAccess() {
        val a = "UDS: 500 18DA10F2 22F191 > 18DAF210 62 F1 91 41 42"
        val id = read(a)
        assertEquals(Kind.IDENTIFICATION,id.kind)
        assertTrue("ASCII AB" in id.text)
        assertEquals(7,MiniProfileIndex.find(a.lowercase()).size)
        assertNull(MiniProfileIndex.event("Volvo",a))
        assertEquals(Kind.PENDING,read(a.substringBefore("62 ")+"7F 22 78").kind)
        assertEquals(Kind.NEGATIVE,read(a.substringBefore("62 ")+"7F2231").kind)
        reject(a.replace("10F2","11F2"),a.replace("F210","FA10"),a.replace("500","125"),
            a.replace("62 F1 91","62 F1 87"),a.substringBefore("62 ")+"7F1978",
            a.replace("22F191","22F18C").replace("F1 91","F1 8C"),a.repeat(20),
            "UDS: 250 7E0 22F190 > 7E8 62F19041","UDS: 250 7DF 22F187 > 7E8 62F18741",
            "UDS: 250 7E0 14FFFFFF > 7E8 54","UDS: 250 7E0 22F187 > 7E8 62F187")
    }

    @Test fun statusMaskCountAndSupportedAreDifferent() {
        val p = "UDS: 250 7E0 "
        val q = p+"190208 > 7E8 5902AF"
        assertEquals(Kind.TABLE,read(q).kind)
        assertTrue("123456" in read(q+"12345609").text)
        assertEquals(Kind.COUNT,read(p+"190108 > 7E8 5901AF010102").kind)
        assertTrue("258" in read(p+"190108 > 7E8 5901AF010102").text)
        assertEquals(Kind.SUPPORTED,read(p+"190A > 7E8 590AFF12345600").kind)
        reject(q+"12345604",q+"12345600",q+"123456",q+"1234560812345608",
            q+"00000008",q+"123456FF",q.replace("7E8","7E9"),q.replace("AF","01"),
            p+"190108 > 7E8 5901AF0101",p+"190A > 7E8 59020A",q+"00",q+">")
    }

    @Test fun group33HasFiveByteRowsAndNoOemAssignment() {
        val q = "UDS: 500 18DB33F1 194233081E > 18DAF100 5942335C1E04"
        val r = read(q+"0212345608")
        assertEquals(Kind.TABLE,r.kind)
        assertTrue("WWH" in r.text && "123456" in r.text)
        assertNull(r.route)
        assertTrue(MiniProfileIndex.find(q).isEmpty())
        assertEquals(Kind.IDENTIFICATION,read("UDS: 500 7DF 22F810 > 7EB 62F81001").kind)
        reject(q+"02123456",q+"0212345604",q+"2012345608",q.replace("1E04","1E01"),
            q.replace("F100","FA00"),q.replace("594233","594234"),q.replace("081E","001E"),
            q.replace("18DAF100","7E8"),q.replace("194233","19423300"))
    }

    @Test fun physicalKwpOnlyBothLengthsAndStrictDirection() {
        fun pair(adr: String, q: String, r: String) =
            "KWP: "+frame(adr,"F0",q)+" > "+frame("F0",adr,r,true)
        val rows = MiniProfileIndex.rows.filter { it.make == "MAN" && it.state == "k3" }
        assertEquals(16,rows.size)
        for (v in rows) {
            val p = pair(v.key,"1802FFFF","5801123480")
            assertEquals(v,MiniProfileIndex.find(p).single())
            assertTrue("1234" in read(p).text)
            assertNull(MiniProfileIndex.event("MAN",p))
        }
        assertEquals(Kind.TABLE,read(pair("10","17FFFF","5700")).kind)
        assertEquals(Kind.PENDING,read(pair("10","17FFFF","7F1778")).kind)
        assertEquals(Kind.IDENTIFICATION,read(pair("10","1A80","5A8001")).kind)
        assertTrue(MiniProfileIndex.find(pair("2A","17FFFF","5700")).isEmpty())
        val p = pair("10","1802FFFF","5800")
        reject(p.dropLast(2)+"00",p.dropLast(2),pair("10","1802FFFF","5801"),
            pair("10","1802FFFF","5700"),pair("10","17FFFF","57010000FF"),
            pair("10","1A80","5A81FF"),pair("10","1A80","5A80"),
            pair("10","17FFFF","7F1878"),p.substringBefore('>')+">"+frame("F0","14","5800"))
    }

    @Test fun j1587ChecksRequestedParameterAndSource() {
        val q = "J1587: AC 80 C2 88 8A > "
        val r = "88 C2 00 B6"
        assertEquals(Kind.TABLE,read(q+r).kind)
        assertEquals(MiniProfileIndex.find("MID 136"),MiniProfileIndex.find(q+r))
        assertEquals(Kind.IDENTIFICATION,read("J1587: AC80F38061 > 80F3098841422A542A3132333B").kind)
        reject(q+"80C200BE",q+"88C200B7",q+"88EA02414209","J1587: AC80F38859 > "+r,
            q+"88 C2 0 0B6",q+r+" + "+r)
    }

    @Test fun recordedPgrRowsAreIndependentOfCatalogueCoverage() {
        for (addr in listOf("00","0B","17","2F","30","1E","27","19")) {
            val p = "PGR: 250 18DA${addr}FA 17FFFF > 18DAFA$addr "
            assertEquals(Kind.TABLE,read(p+"5700").kind)
            assertTrue("4106" in read(p+"5701100A"+"00".repeat(8)).text)
            assertEquals(Kind.PENDING,read(p+"7F1778").kind)
            reject(p+"5701100A",p+"5701"+"00".repeat(10),p+"570000",
                p+"5800",p+"7F1A78",p.replace("250","500")+"5700",p.replace("FA ","F1 ")+"5700")
        }
        val acc = ByteArray(117)
        " ACC ACC1".toByteArray().copyInto(acc,92)
        acc[101]=0x10
        val data=acc.joinToString("") { (it.toInt() and 255).toString(16).padStart(2,'0') }
        val id="PGR: 250 18DA19FA 1A80 > 18DAFA19 5A80"
        assertTrue("ACC1" in read(id+data).text)
        reject(id+data.dropLast(2),id+data+"00",id+data.replace("3110","3130"),
            id.replace("19","30")+data,"PGR: 250 18DA03FA 17FFFF > 18DAFA03 5700")
    }
}
