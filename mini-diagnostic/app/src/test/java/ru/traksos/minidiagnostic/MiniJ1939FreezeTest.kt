package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniJ1939FreezeTest {
    private val dm=MiniJ1939Freeze
    private fun bytes(hex:String)=hex.replace(" ","").chunked(2).map{it.toInt(16).toByte()}.toByteArray()
    private fun read(input:String)=TruckOfflineReview.decode(TruckOfflineProtocol.CAN_CAPTURE,input.trimIndent())
    private val table="BE 00 1E 02 6E 00 1D FF 5B 00 1E 01"
    private val data="07 6E 00 03 02 40 1F 7D"
    private val fixed="0C 6E 00 03 02 F2 32 40 1F 4B 82 00 50"

    @Test fun activeLowFlagsOrderAndDtcAreIndependent() {
        val s=checkNotNull(dm.schema(bytes(table)))
        assertEquals(3,s.descriptors)
        assertEquals(1,s.streaming)
        assertEquals(0,s.tests)
        val frame=dm.decode(64951,bytes(data),s)!!.single()
        assertEquals(110,frame.code.spn)
        assertEquals(3,frame.code.fmi)
        assertEquals(2,frame.code.occurrence)
        assertEquals(listOf(190,91),frame.values.map{it.spn})
        assertTrue(dm.describe(frame.values[0]).endsWith("1000 об/мин"))
        assertTrue(dm.describe(frame.values[1]).endsWith("50 %"))
        val other=dm.schema(bytes("BE 00 1E 02 FF FF FF FF"))
        assertTrue(dm.decode(64951,bytes(data),other)!!.single().values.isEmpty())
        assertNull(dm.schema(bytes(table+" BE 00 1E 02")))
        assertNull(dm.schema(bytes("BE 00 1E FF")))
        assertNull(dm.schema(bytes("BE 00 1E 00")))
        assertNull(dm.schema(bytes("BE 00 1E 02 00")))
        assertNull(dm.schema(bytes("FF FF FF FF")))
    }

    @Test fun unknownParametersPreserveOffsetsAndLegacyDoesNotInventSpn() {
        val s=dm.schema(bytes("01 00 3E 01 BE 00 1E 02"))
        val f=dm.decode(64951,bytes("07 6E 00 03 FF 08 40 1F"),s)!!.single()
        assertNull(f.code.spn)
        assertNull(f.code.occurrence)
        assertEquals(65537,f.values.first().spn)
        assertTrue(dm.describe(f.values.first()).contains("без пересчёта"))
        assertTrue(dm.describe(f.values.last()).contains("1000 об/мин"))
    }

    @Test fun fixedAndExpandedMultipleRecordsAreLengthBounded() {
        val extra=fixed.replaceFirst("0C","0E")+" AB CD"
        val pair=dm.decode(65229,bytes(extra+fixed))!!
        assertEquals(2,pair.size)
        assertTrue(pair.first().note!!.contains("2 байт"))
        assertNull(pair.last().note)
        val values=pair.last().values.map { dm.describe(it) }
        assertEquals(6,values.size)
        for((i,expected) in listOf("код 2","100 кПа","1000 об/мин","75 %","90 °C","80 км/ч").withIndex())
            assertTrue(values[i],values[i].endsWith(expected))
        assertEquals(2,dm.decode(64951,bytes(data+data),dm.schema(bytes(table)))!!.size)
        assertNull(dm.decode(64951,bytes(data+" 07 6E")))
        assertNull(dm.decode(65229,bytes(fixed.dropLast(3))))
        assertNull(dm.decode(65229,bytes(fixed+" FF")))
        assertNull(dm.decode(64951,bytes("07 00 00 00 00 00 00 00")))
        assertNull(dm.decode(64951,bytes("07 FF FF FF FF 00 00 00")))
        for(pgn in listOf(64951,65229)) {
            assertNull(dm.decode(pgn,ByteArray(8)))
            assertTrue(dm.decode(pgn,bytes("00 00 00 00 00 FF FF FF"))!!.isEmpty())
        }
        assertTrue(dm.describe(MiniJ1939Freeze.Value(110,listOf(254))).endsWith("нет значения"))
        assertTrue(dm.describe(MiniJ1939Freeze.Value(190,listOf(255,255))).endsWith("нет значения"))
    }

    @Test fun onlyExactDtcAndAddressMatchWithoutChangingCounts() {
        val r=read("""
            0 18FECA03 00 FF 6E 00 03 01 FF FF
            1 18FECB03 00 FF 6E 00 03 02 FF FF
            2 18FDB603 BE 00 1E 02 5B 00 1E 01
            3 18FDB703 $data
            4 18FDB700 $data
            5 18FDB703 07 6E 00 04 02 40 1F 7D
        """)
        assertEquals(TruckReviewOutcome.RECORDS,r.outcome)
        assertEquals(2,r.unknownCount)
        assertEquals(4,r.networkDetails.size)
        assertTrue(r.networkDetails[1].contains("DM1 и DM2"))
        assertTrue(r.networkDetails[1].contains("1000 об/мин"))
        assertTrue(r.networkDetails[2].contains("Нет однозначной"))
        assertFalse(r.networkDetails[2].contains("совпадает",true))
        assertFalse(r.networkDetails[3].contains("совпадает",true))
        val single=read("0 18FDB703 $data")
        assertTrue(single.networkDetails.single().contains("Нет однозначной"))
        assertEquals(TruckReviewOutcome.NO_OBSERVATION,single.outcome)
        assertEquals(0,single.unknownCount)
    }

    @Test fun onlyObservedRequestsAndExplicitDm4Access() {
        val r=read("""
            0 18EAFFF9 CD FE 00
            1 18EA03F9 B6 FD 00
            2 18EA00F9 B7 FD 00
            3 18EA00F9 00 FD B7
            4 19EA00F9 B6 FD 00
            5 18EA00FE B6 FD 00
            6 18EA00F9 B6 FD 00 FF
        """)
        assertEquals(TruckReviewOutcome.NO_OBSERVATION,r.outcome)
        assertEquals(3,r.networkDetails.size)
        assertTrue(r.networkDetails[0].contains("DM4") && r.networkDetails[0].contains("всем"))
        assertTrue(r.networkDetails[1].contains("DM24") && r.networkDetails[1].contains("DA 3"))
        assertTrue(r.networkDetails[2].contains("DM25") && r.networkDetails[2].contains("DA 0"))
        for(cmd in listOf("*608V00_FE_CD","*608V00_FD_B6","*608V00_FD_B7")) {
            assertNull(CdpJ1939Envelope.wire(cmd))
            for(profile in ExtraSnapshot.entries)
                assertEquals(cmd=="*608V00_FE_CD" && profile==ExtraSnapshot.OBD_FAULTS,
                    CdpJ1939Envelope.wire(cmd,includeStored=true,includeParameters=true,extra=profile)!=null)
        }
    }

    @Test fun broadcastAndDirectedNeedAllPacketsAndCorrectAcknowledgement() {
        val bam="""
            0 18ECFF03 20 0D 00 02 FF CD FE 00
            30 18EBFF03 01 0C 6E 00 03 02 F2 32
            60 18EBFF03 02 40 1F 4B 82 00 50 FF
        """.trimIndent()
        val r=read(bam)
        assertTrue(r.networkDetails.single().contains("80 км/ч"))
        assertEquals(TruckReviewOutcome.NO_OBSERVATION,r.outcome)
        assertTrue(read(bam.replace("50 FF","50 00")).networkDetails.single().contains("INVALID_PADDING"))
        assertTrue(read(bam.replace("60 18EB","850 18EB")).networkDetails.single().contains("TIMEOUT"))
        val directed="""
            0 18ECF903 10 0C 00 02 02 B6 FD 00
            5 18EC03F9 11 02 01 FF FF B6 FD 00
            10 18EBF903 01 BE 00 1E 02 6E 00 1D
            15 18EBF903 02 FF 5B 00 1E 01 FF FF
            20 18EC03F9 13 0C 00 02 FF B6 FD 00
            25 18FDB703 $data
        """.trimIndent()
        assertTrue(read(directed).networkDetails.last().contains("1000 об/мин"))
        assertTrue(read(directed.replace("13 0C","13 0B")).networkDetails.last().contains("Нет однозначной"))
    }

    @Test fun candumpStaysOnOneBusAndLosesStaleOrConflictedSchema() {
        val a="(1.0) can0 18FDB603#BE001E025B001E01"
        val b="(2.0) can0 18FDB703#076E000302401F7D"
        assertTrue(read("$a\n$b").networkDetails.last().contains("1000 об/мин"))
        assertEquals(TruckReviewOutcome.INVALID,read("$a\n"+b.replace("can0","can1")).outcome)
        for(mid in listOf("(1.1) can0 18FDB603#BE001E00","(1.1) can0 18ECFF03#200C0002FFB6FD00",
            "(1.1) can0 18EEFF03#0100000000000000\n(1.2) can0 18EEFF03#0200000000000000")) {
            val rows=read("$a\n$mid\n$b").networkDetails
            assertTrue(rows.any{it.contains("Нет однозначной")})
            assertFalse(rows.any{it.contains("1000 об/мин")})
        }
    }
}
