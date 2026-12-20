package ru.traksos.minidiagnostic

import java.io.ByteArrayOutputStream
import org.junit.Assert.*
import org.junit.Test

class UsbParameterArchiveTest {
    private val tx="*608_87_A8_F2_21_03_FF_FF_FF_FF_FF\r"
    private val rx="*97 3 57 50 13 245 1\r"
    private data class Record(val device:Int,val line:String,val irp:Int=1,
        val completion:Boolean=device<0,val status:Int=0,val function:Int=9,
        val ftdi:Boolean=device<0)
    private fun captureRecords(vararg records:Record):ByteArray {
        val out=ByteArrayOutputStream()
        fun le(n:Int,size:Int=4) { repeat(size) { out.write(n ushr (8*it)) } }
        le(0xa1b2c3d4.toInt());le(2,2);le(4,2);le(0);le(0);le(65535);le(249)
        for (r in records) {
            val reply=r.device<0
            val data=if (r.ftdi) r.line.chunked(62).joinToString("") { "\u0011\u0060"+it } else r.line
            val n=27+data.length
            le(1);le(0);le(n);le(n)
            le(27,2);le(r.irp);le(0);le(r.status)
            le(r.function,2);le(if(r.completion)1 else 0,1)
            le(1,2);le(kotlin.math.abs(r.device),2);le(if(reply)129 else 2,1);le(3,1)
            le(data.length);out.write(data.toByteArray())
        }
        return out.toByteArray()
    }
    private fun capture(vararg records:Pair<Int,String>):ByteArray =
        captureRecords(*records.mapIndexed { i,r -> Record(r.first,r.second,irp=i+1) }.toTypedArray())
    private fun read(vararg lines:Pair<Int,String>)=UsbParameterArchive.parse(capture(*lines).inputStream())
    private fun readRecords(vararg records:Record)=UsbParameterArchive.parse(captureRecords(*records).inputStream())

    @Test fun splitAndInterleaved() {
        val r=read(5 to tx,6 to tx,-5 to rx.take(3),-6 to rx,-5 to rx.drop(3))
        assertEquals(2,r.answers)
        assertEquals(2,r.rows.size)
        assertTrue(r.rows.all { "501" in it })
    }
    @Test fun noCrossDeviceOrEchoGuessing() {
        val r=read(5 to tx,-6 to rx,5 to tx,-5 to "*97 4 1 2 3 4 5\r",5 to tx,-5 to "*97 3 256\r")
        assertEquals(0,r.answers)
        assertEquals(3,r.rejected)
    }
    @Test fun overlappingAddressesHaveNoReliableAttribution() {
        val other=tx.replace("_A8_","_A4_")
        val r=read(5 to tx,5 to other,-5 to rx,5 to tx,-5 to rx,-5 to rx,5 to other,-5 to rx)
        assertEquals(3,r.rejected)
        assertEquals(1,r.answers)
        assertTrue("ЭБУ A4" in r.rows.single())
    }
    @Test fun blankAndChanges() {
        val q="*608_80_91_F2_03_22_1D_01\r"
        val r=read(5 to q,-5 to "*98 29 1 34 200 97 0 0 140\r",
            5 to q,-5 to "*98 29 1 34 236 97 0 0 140\r",
            5 to q,-5 to "*98 29 1 255 255 255 255 255 255\r")
        assertTrue("Менялись байты · 2" in r.rows.single())
        assertTrue("FF · 1" in r.rows.single())
    }
    @Test fun serviceDataStaysHidden() {
        val r=read(5 to "*608_83_91_F2_22_F1_90\r",-5 to "*98 241 144 "+"111 ".repeat(16)+"222\r")
        assertTrue("скрыто" in r.rows.single())
        assertFalse("222" in r.rows.single())
    }
    @Test(expected=java.io.EOFException::class) fun incomplete() {
        UsbParameterArchive.parse(capture(5 to tx).dropLast(1).toByteArray().inputStream())
    }
    @Test fun compareWordsWithoutCountingMissingAsData() {
        val q="*608_87_A4_F2_22_1D_04_FF_FF_FF_FF\r"
        val a=read(14 to q,-14 to "*98 29 4 15 0 255 255\r")
        val b=read(5 to q,-5 to "*98 29 4 14 0 14 0\r")
        val row=UsbParameterArchive.compare(a,b).single()
        assertTrue("FFFF × 1" in row)
        assertTrue("B − A · U16 LE 1 · -1" in row)
        assertFalse("B − A · U16 LE 2" in row)
        assertTrue("Различаются байты · 1, 3, 4" in row)
    }
    @Test fun suppressAmbiguousOrChangingSamples() {
        val q="*608_87_A4_F2_22_1D_02_FF_FF_FF_FF\r"
        val value="*98 29 2 0 0 14 0\r"
        val a=read(1 to q,-1 to value,2 to q,-2 to value)
        val b=read(5 to q,-5 to value,5 to q,-5 to "*98 29 2 1 0 14 0\r")
        assertTrue("Несколько USB" in UsbParameterArchive.compare(a,b).single())
        val same=UsbParameterArchive.compare(b,b).single()
        assertTrue("Нестабильные байты · 1" in same)
        assertFalse("B − A · U16 LE 1" in same)
        assertTrue("B − A · U16 LE 2 · 0" in same)
        assertTrue("нет группы" in UsbParameterArchive.compare(b,read()).single())
    }
    @Test fun resyncOnlyAfterExactIdentityOnSameDevice() {
        val result=read(5 to tx,5 to tx,-5 to rx,
            5 to "*20A\r",-6 to "*CDP+\r",5 to "*203\r",-5 to "*1 2600\r",
            5 to "*20A\r",-5 to "*CDP+\r",5 to "*203\r",-5 to "*1 2541\r",
            5 to tx,-5 to rx)
        assertEquals(1,result.answers)
        assertEquals(2,result.rejected)
        assertTrue(result.statuses.any { "25,41 В" in it })
        assertFalse(result.statuses.any { "26,00 В" in it })
    }

    @Test fun completionStatusNotSubmissionStatusDeterminesConfirmation() {
        val r=readRecords(Record(5,tx,irp=12,status=0x10010),
            Record(5,"",irp=12,completion=true),Record(-5,rx),
            Record(6,tx,irp=12),Record(-6,rx))
        assertEquals(2,r.answers)
        assertTrue("отправок 2 · успешных завершений 1 · без пары завершения 1" in r.source)
        assertTrue("только наблюдение" in r.source)
    }
    @Test fun irpReuseAndOtherDevicesDoNotInventConfirmedTransfers() {
        val r=readRecords(Record(5,tx,irp=7),Record(-5,rx),
            Record(5,tx,irp=7),Record(6,"",irp=7,completion=true),
            Record(5,"",irp=7,completion=true),Record(-5,rx))
        assertEquals(2,r.answers)
        assertTrue("отправок 2 · успешных завершений 1 · без пары завершения 1" in r.source)
        assertTrue("завершений без запроса 1" in r.source)
    }
    @Test(expected=IllegalArgumentException::class) fun failedCompletionRejectsEvenAnAlreadyAggregatedPair() {
        readRecords(Record(5,tx,irp=7),Record(-5,rx),
            Record(5,"",irp=7,completion=true,status=0xc0000004.toInt()))
    }
    @Test(expected=IllegalArgumentException::class) fun inboundSubmitCannotContainReceivedBytes() {
        readRecords(Record(5,tx),Record(-5,rx,completion=false))
    }
    @Test(expected=IllegalArgumentException::class) fun outboundCompletionCannotContainTransmittedBytes() {
        readRecords(Record(5,tx,completion=true),Record(-5,rx))
    }
    @Test(expected=IllegalArgumentException::class) fun bulkFunctionMustMatch() {
        readRecords(Record(5,tx,function=0),Record(-5,rx))
    }
    @Test(expected=IllegalArgumentException::class) fun truncatedFtdiStatusCannotBridgeLines() {
        readRecords(Record(5,tx),Record(-5,"X",ftdi=false))
    }
    @Test fun failedInboundBreaksStateUntilExactIdentityOnlyForAffectedDevice() {
        val r=readRecords(Record(5,tx),Record(-5,rx.take(3)),
            Record(-5,rx.drop(3),status=0xc0000004.toInt()),
            Record(5,tx),Record(-5,rx),Record(6,tx),Record(-6,rx),
            Record(5,"*20A\r"),Record(-6,"*CDP+\r"),
            Record(5,tx),Record(-5,rx),
            Record(5,"*20A\r"),Record(-5,"*CDP+\r"),
            Record(5,tx),Record(-5,rx))
        assertEquals(2,r.answers)
        assertEquals(1,r.rejected)
        assertTrue("Ошибок IN · 1" in r.source)
        assertTrue(r.rows.any { "USB 1/5" in it })
        assertTrue(r.rows.any { "USB 1/6" in it })
    }

    @Test fun unmatchedFailedOutBlocksOnlyItsDeviceEvenAtStartOfCapture() {
        val r=readRecords(Record(5,"",irp=11,completion=true,status=0xc0000004.toInt()),
            Record(5,tx),Record(-5,rx),
            Record(6,tx),Record(-6,rx),
            Record(5,"*20A\r"),Record(-5,"*CDP+\r"),
            Record(5,tx),Record(-5,rx))
        assertEquals(2,r.answers)
        assertTrue("завершений без запроса 1" in r.source)
        assertTrue("OUT без запроса · 1" in r.source)
    }

    @Test fun fullCountedListsSurviveFtdiAndSplitReads() {
        val commands=listOf("*608_84_BA_F2_18_02_FF_FF","*608_84_15_F2_18_02_FF_FF",
            "*608_84_3D_F2_18_02_FF_FF","*608_80_91_F2_04_18_02_FF_FF","*608_80_40_F2_04_18_02_FF_FF")
        for (n in listOf(64,65,180,255)) {
            val reply="*88 $n"+(1..n).joinToString("") { " 255 $it 255" }
            val snapshot=requireNotNull(RecordedDtcListComparison.parse("18",reply))
            assertEquals(n,snapshot.count())
            for(command in commands) {
                val r=read(5 to (command+"\r"),-5 to reply.take(791),-5 to (reply.drop(791)+"\r"))
                val row=r.faults.single()
                assertEquals(n,row.lines().count { " · состояние FF" in it })
                assertTrue(snapshot.records.keys.last() in row)
            }
        }
    }

    @Test fun invalidCountedListsCannotBecomeEmptyOrPartial() {
        val q="*608_84_BA_F2_18_02_FF_FF\r"
        for(bad in listOf("*88 1 0 0 1","*88 1 1 2 256","*88 01 1 2 3",
            "*88 2 1 2 3 1 2 4","*88 255"+" 254 3 4".repeat(254),"*88 256",
            "*88 0 1","*88 0"+" ".repeat(3100))) {
            assertNull(RecordedDtcListComparison.parse("18",bad))
            val rows=read(5 to q,-5 to (bad+"\r")).faults
            assertFalse(rows.any { " · список " in it || "0 кодов" in it })
        }
        assertTrue("0 кодов" in read(5 to q,-5 to "*88 0\r").faults.single())
    }

    @Test fun mrClosureBelongsOnlyToTheImmediatelyRefusedProbe() {
        val p=AddressedFaultProfile.MR
        val plan=AddressedPrecheck.forProfile(p)
        fun review(probe:Int, answer:String, close:String, delay:Long=50):String {
            val h=UsbFaultHistory()
            val name="SPP №1"
            h.beginAddressed(name,MiniSppArchive.AddressedSession(p,true,false,false))
            var line=0
            fun pair(cmd:String,rx:String,ms:Long=50) {
                val start=++line*100000L
                h.sppChunk(name,true,line,(cmd+"\r").toByteArray(),start)
                h.sppChunk(name,false,++line,(rx+"\r").toByteArray(),start+ms*1000)
            }
            pair("*20A","*CDP+")
            pair("*201","*3201")
            pair("*203","*0 2445")
            pair(plan.opening,"*2")
            if(probe==2) pair(plan.query,"*97 3 57 50 13 245 1")
            pair(plan.query,answer)
            pair(plan.closing,close,delay)
            h.finishSpp()
            return h.rows().single()
        }
        for (i in 1..2) {
            val refused=review(i,"*!","*1")
            assertTrue("Опрос блока $i" in refused && "Закрытие подтверждено" in refused)
            assertTrue("Список ошибок не подтверждён" in refused)
            for (bad in listOf(review(i,"*255","*1"),review(i,"*!","*!"),review(i,"*!","*1",3500)))
                assertFalse("Закрытие подтверждено" in bad)
        }
    }
}
