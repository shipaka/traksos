package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
import ru.traksos.minidiagnostic.MiniRecordedExchange.State

class MiniRecordedExchangeTest {
    private fun parse(vararg pairs: Pair<String, String?>): List<MiniRecordedExchange.Row> {
        val x = MiniRecordedExchange()
        val c = x.channel(1)
        pairs.forEachIndexed { i, (q,r) -> c.accept(i + 1,q,r) }
        c.reset()
        return x.finish("test").rows
    }

    @Test fun listAndIdAreIndependent() {
        val opening = "*66A_1_250_18DA30FA_18DAFA30_000_0"
        val query = "*608_17_FF_FF"
        val table = parse(opening to "*256",query to "*87 0").single()
        assertEquals(State.LIST,table.state)
        assertTrue("ID не подтверждён" in table.detail)
        for (r in listOf("*87", "*87 1", "*255", null, "*87 0 0")) {
            assertEquals(State.GAP,parse(opening to "*256",query to r).single().state)
        }
        assertTrue(parse(opening to "*256","*607" to "*1",query to "*87 0").isEmpty())
        assertTrue(parse(opening.replace("DAFA30","DAFA31") to "*256",query to "*87 0").isEmpty())
    }

    @Test fun udsMatchesPartAndHidesOtherText() {
        val opening = "*66A_1_500_18DA10F2_18DAF210_000_0" to "*256"
        fun id(s: String) = "*98 241 145 " + s.toByteArray().joinToString(" ")
        val rows = parse(opening,"*608_22_F1_91" to id("4460046120"),
            "*608_22_F1_91" to id("private"),"*608_22_F1_90" to "*98 241 144 65",
            "*608_19_02_08" to "*89 2 175 18 52 86 8",
            "*608_19_0A" to "*89 10 255 18 52 86 0")
        assertEquals(listOf(State.ID,State.ID,State.GAP,State.LIST,State.INFO),rows.map { it.state })
        assertTrue("4460046120" in rows.first().detail)
        assertFalse("private" in rows.toString())
        assertTrue("123456" in rows[3].detail)
    }

    @Test fun trailerPagesNeverCrossAReopen() {
        val start = "*66C_6E_125_0_4F0_4F1" to "*2"
        val page = "*606_1_A1_01" to "*225 254 3 12 16 0 255 225 1 3 12 2 1 255"
        val end = "*606_1_A1_02" to "*225 255 255 255 255 255 255"
        val rows = parse(start,page,end)
        assertEquals(State.LIST,rows.single().state)
        assertTrue(rows.single().detail.endsWith("16"))
        assertTrue(parse(start,page,start,end).none { it.state == State.LIST })
        assertEquals(State.GAP,parse(start,page).single().state)
        assertEquals(State.INFO,parse(start,page.first to end.second).single().state)
        assertEquals(State.GAP,parse(TrailerIso7638.F1 to "*256","*606T" to "*2").single().state)
    }

    @Test fun trailerSetupAppliesOnlyToTheSameE8Attempt() {
        val e8 = "*66B_1_125_18CEC8E8_18CEE8C8_000_0B_18CEC8E8_0B_02_3E_00_FF_FF_FF_FF_100#" to "*256"
        val first = "*608F01_00" to "*1 0"
        val second = "*606P001_0C02C820_FF_FF_FF_FF_FF_FF_FF_FF" to "*1"
        val test = "*606T" to null
        val rows = parse(e8,first,second,test,TrailerIso7638.F1 to "*256",test)
        assertEquals(2,rows.size)
        assertTrue(rows.all { it.state == State.GAP })
        assertTrue("два шага" in rows.first().detail)
        assertFalse("два шага" in rows.last().detail)
        assertFalse(parse(e8,second,first,test).single().detail.contains("два шага"))
        assertFalse(parse(e8,first,e8,second,test).any { "два шага" in it.detail })
        assertTrue("не найдена" in parse(e8,first,second).single().detail)
    }

    @Test fun openingIsNotAnIdentification() {
        val k3 = MiniProfileIndex.rows.filter { it.make=="MAN" && it.state=="k3" }
        assertEquals(16,k3.size)
        for (v in k3) {
            val r = parse("*6" + v.pattern to "*2").single()
            assertEquals(State.INFO,r.state)
            assertTrue(v.ref in r.detail)
        }
        assertEquals(State.GAP,parse("*64B_03_81_2A_F0_3E" to "*2").single().state)
        assertEquals(State.GAP,parse("*619_07_80_28_F1_01_3E" to "*No respons").single().state)
        assertEquals(State.GAP,parse(MiniIsuzuTk4.command to "*108 241 41 89 0 0 210").single().state)
    }

    @Test fun mp3ArchiveOpeningsDoNotChangeLiveSelection() {
        val p = AddressedFaultProfile.ECU_98
        assertFalse(p.canReadList)
        val q = p.request to "*88 1 199 96 1"
        val parsed = parse("*644_07_80_98_F2_02_3E_01" to "*2",q).single()
        assertEquals(State.LIST,parsed.state)
        assertTrue("C760" in parsed.detail)
        assertTrue(parse(AddressedFaultProfile.GM.opening to "*2",q).isEmpty())
        assertFalse(p.canReadList)
    }

    @Test fun mp3VerifiesAddressLengthAndBcd() {
        val open = "*644_07_81_BA_F2_3E" to "*2"
        val q = "*608_83_BA_F2_22_F1_86"
        val id = "*98 241 134 0 20 70 18 88" + " 0".repeat(11)
        val row = parse(open,q to id).single()
        assertEquals(State.ID,row.state)
        assertTrue("A0014461258" in row.detail && "BA" in row.detail && "98" in row.detail)
        for (r in listOf(id.dropLast(2),id+" 0",id.replace("88","89"),id.replace("88","250"),null)) {
            assertEquals(State.GAP,parse(open,q to r).single().state)
        }
        assertEquals(State.GAP,parse(open,q.replace("BA","98") to id).single().state)
        assertTrue(parse(open,"*607" to "*1",q to id).isEmpty())
    }

    @Test fun pgrUsesOnlyTheExpectedPrefixOfARecognisedReply() {
        val open = "*66A_1_250_18DA2FFA_18DAFA2F_000_0" to "*256"
        fun id(digits: String, marker: String = "WABCO"): Pair<String,String> {
            val b = ByteArray(226)
            b[0] = 90
            b[1] = 128.toByte()
            digits.toByteArray().copyInto(b,2)
            marker.toByteArray().copyInto(b,20)
            "ECAS CAN2".toByteArray().copyInto(b,123)
            return "*608_1A_80" to b.joinToString(" ",prefix="*") { (it.toInt() and 255).toString() }
        }
        val ok = id("1851677private")
        val rows = parse(open,ok,ok,id("2057081"),id("1851677","other"),"*608_17_FF_FF" to "*87 0")
        assertEquals(listOf(State.ID,State.ID,State.GAP,State.LIST),rows.map { it.state })
        assertTrue("1851677" in rows.first().detail)
        assertFalse("private" in rows.toString() || "2057081" in rows.toString())
        assertTrue("ID не подтверждён" in rows.last().detail)
    }
}
