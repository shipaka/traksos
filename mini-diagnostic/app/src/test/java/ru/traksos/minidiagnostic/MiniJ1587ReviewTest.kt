package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniJ1587ReviewTest {
    private fun frame(vararg a: Int) = (a.toList() + ((-a.sum()) and 255))
        .joinToString(" ") { MiniKwpServices.hex(it) }
    private fun one(line: String, key: String = "") = MiniJ1587Review.inspect(line,key).single()

    @Test fun coverageAndFieldSearch() {
        val b = MiniJ1587Index.blocks
        assertEquals(89,b.map { it.key to it.mid }.distinct().size)
        assertEquals(26,b.count { it.key == "ren" && it.pids.isEmpty() })
        assertEquals(209,b.sumOf { it.pids.distinct().size })
        assertEquals(90,b.flatMap { it.pids }.distinct().size)
        assertEquals(47,b.sumOf { it.onRequest.size })
        b.forEach { block ->
            assertTrue(block.pids.containsAll(block.onRequest))
            block.pids.forEach { pid ->
                assertEquals(block,MiniJ1587Index.select(block.key,block.mid,pid))
                assertTrue(MiniJ1587Index.info(block,pid).startsWith("PID $pid ·"))
            }
        }
        assertTrue(MiniJ1587Index.info(MiniJ1587Index.select("vol",128,439)!!,439).contains("80 FF B7"))
        assertNull(MiniJ1587Index.select("vol",144,439))
        assertEquals(136,MiniJ1587Index.search("MID 136 PID 168","vol").single().mid)
        val tecu = MiniJ1587Index.search("MID 130 PID 234","plus").single()
        assertTrue(MiniJ1587Index.info(tecu,234).contains("80 EA 82 · ответ 82 EA"))
        assertFalse(MiniJ1587Index.info(tecu,191).contains("запрос"))
        assertTrue(MiniJ1587Index.search("PID 234","ren").isEmpty())
    }

    @Test fun europeWiringEditionsKeepBothRolesAndDoNotInheritNorthAmericanPids() {
        assertEquals(26,MiniJ1587Index.search("20177893","fh7").size)
        assertEquals(27,MiniJ1587Index.search("20160445","fh8").size)
        assertEquals(144,MiniJ1587Index.search("A17 B532897","").single().mid)
        assertTrue(MiniJ1587Index.search("B212","fh7").isEmpty())
        assertEquals(204,MiniJ1587Index.search("B212","fh8").single().mid)
        for (edition in listOf("fh7","fh8")) {
            assertNull(MiniJ1587Index.select(edition,128,439))
            val abs = one(frame(136,194,0),edition).origin
            assertTrue(abs.contains("A12 ABS") && abs.contains("A21 EBS"))
            val fms = one(frame(203,194,0),edition).origin
            assertTrue(fms.contains("A22 FMS") && fms.contains("A126 TTU"))
            val request = one(frame(172,128,194,144),edition)
            assertTrue(request.text.contains("ответ не указан"))
            assertTrue(request.origin.contains("A17 VECU"))
            assertTrue(request.links.isEmpty())
        }
    }

    @Test fun multiParameterFrameIsAtomic() {
        val s = "80 BE 20 1C 64 46 DC"
        val rows = MiniJ1587Review.inspect(s,"vol")
        assertEquals(2,rows.size)
        assertTrue(rows.first().text.contains("1800 об/мин"))
        assertTrue(rows.last().origin.contains("PID 100"))
        assertTrue(one(frame(128,190,32,28,168,2),"vol").error)
        assertTrue(one(s.dropLast(1) + "0").error)
        assertTrue(one(frame(128,190,32,28)).origin.contains("Volvo"))
        assertTrue(one(frame(128,190,32,28),"ren").text.contains("нет привязки"))
    }

    @Test fun addressedAndGlobalQueries() {
        val ask = frame(172,128,234,130)
        val sw = frame(130,234,3,65,42,66)
        val r = one("$ask > $sw","adv")
        assertTrue(r.origin.contains("совпали"))
        assertTrue(r.text.contains("полей 2"))
        assertFalse(r.toString().contains("A*B"))
        assertTrue(one(frame(172,0,234) + " > $sw").origin.contains("общий запрос"))
        for (bad in listOf(frame(172,128,234,131),frame(130,0,234),frame(172,128,243,130),
                frame(130,128,234,130),frame(172,128,234,80),ask.dropLast(1))) {
            assertTrue(one("$bad > $sw").error)
        }
        assertTrue(one(frame(130,237,3,65,66,67)).text.contains("скрыт"))
        assertTrue(one(frame(130,234,1,0)).error)
    }

    @Test fun extendedPageAndScalingAreScoped() {
        val query = frame(172,255,128,183,128)
        val response = frame(128,255,183,0,4)
        val r = one("$query > $response","vol")
        assertTrue(r.text.contains("128 кПа"))
        assertTrue(r.origin.contains("PID 439"))
        assertTrue(one(response,"cat4").text.contains("без пересчёта"))
        assertTrue(one(frame(172,128,183,128) + " > $response").error)
        assertTrue(one(frame(128,194,2,183,0)).text.contains("439 · FMI не определён"))
    }

    @Test fun sectionsOrderedAndComplete() {
        val first = frame(130,192,17,234,16,20,*IntArray(14) { 65 })
        val last = frame(130,192,8,234,17,*IntArray(6) { 66 })
        assertTrue(one("$first + $last","plus").text.contains("20 байт"))
        assertTrue(one("$last + $first").error)
        assertTrue(one("$first + $first").error)
        assertTrue(one(first).error)
        assertTrue(one(first + " + " + frame(131,192,8,234,17,*IntArray(6) { 66 })).error)
    }

    @Test fun engineModelRequiresMatchingSenderMakeAndSubject() {
        fun sample(model: String, mid: Int = 128, subject: Int = 128, make: String = "CTRPL"): String {
            val data = listOf(subject) + "$make*$model*Z1234567".map { it.code }
            return frame(mid,192,17,243,16,data.size,*data.take(14).toIntArray()) + " + " +
                frame(mid,192,data.size-12,243,17,*data.drop(14).toIntArray())
        }
        assertEquals(7,MiniJ1587Index.engineModels.size)
        for ((model,key) in MiniJ1587Index.engineModels) {
            val r = one(sample(model))
            assertTrue(r.origin.contains(MiniJ1587Index.editions.getValue(key).name))
            assertFalse(r.toString().contains("Z1234567"))
        }
        assertTrue(one(sample("C15"),"cat0").text.contains("расходится"))
        for (other in listOf(sample("C15",130),sample("C15",128,130),sample("C15",make="OTHER"),sample("C-13"))) {
            assertFalse(one(other).origin.contains("Caterpillar"))
        }
    }

    @Test fun sourceAndIdKindPreventFalseAttribution() {
        val sid = frame(130,194,2,59,0x37)
        assertEquals("82 C2 02 3B 37 48",sid)
        assertEquals(setOf(52,72),one(sid,"gen").links.map { it.fc }.toSet())
        assertEquals(72,one(sid,"adv").links.single().fc)
        assertEquals(52,one(frame(130,194,2,59,0x27),"plus").links.single().fc)
        assertTrue(one(sid).links.isEmpty())
        assertTrue(one(frame(128,194,2,59,0x37),"gen").links.isEmpty())
        assertTrue(one(frame(130,194,0)).text.contains("только от MID 130"))
        assertTrue(one(frame(130,194,2,59,0xB7),"gen").error)
        assertTrue(one(frame(130,194,2,59,0x17),"gen").links.isEmpty())
        assertTrue(MiniEatonJ1587.search("plus","PID 190 FMI 3").single().gen2)
        assertEquals(2,MiniEatonJ1587.search("gen","MID 130 SID 59 FMI 7").size)
    }

    @Test fun mixedInputRetainsProtocolPerObservation() {
        val dm1 = "18FECA03#00003B000701FFFF"
        val dm2 = "18FECB03#000004030701FFFF"
        val rows = MiniJ1587Review.inspect("82 C2 02 3B 37 48\n$dm1\nbad\n$dm2","gen")
        assertEquals(4,rows.size)
        assertTrue(rows[0].origin.contains("J1587"))
        assertFalse(rows[0].origin.contains("J1939"))
        assertEquals(52,rows[1].links.single().fc)
        assertTrue(rows[1].origin.contains("J1939"))
        assertTrue(rows[2].error)
        assertEquals(72,rows[3].links.single().fc)
        assertTrue(one(dm1.replace("03#","00#"),"gen").links.isEmpty())
        assertTrue(one(dm1.replace("FECA","FEEE")).error)
        assertTrue(one("0".repeat(16385)).error)
        assertTrue(one("a\r".repeat(130)).error)
    }

    @Test fun allDocumentedPairsRoundTripBothProtocols() {
        val entries = MiniEatonJ1587.entries
        assertEquals(294,entries.distinct().size)
        assertEquals(117,entries.map { it.key to it.fc }.distinct().size)
        for (row in entries) {
            val flags = (if (row.kind == LegacyIdKind.SID) 0x30 else 0x20) or row.fmi
            val legacy = frame(130,194,2,row.id,flags)
            assertTrue(row in one(legacy,row.key).links)
            val h = listOf(0,0,row.spn and 255,(row.spn ushr 8) and 255,
                ((row.spn ushr 11) and 224) or row.fmi,1,255,255).joinToString("") { MiniKwpServices.hex(it) }
            assertTrue(row in one("18FECA03#$h",row.key).links)
        }
    }
}
