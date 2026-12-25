package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class J1939PairedSeriesTest{
    private val profile=ExtraSnapshot.FUEL_AIR_SERIES
    private val fuel=ExtraSnapshot.FUEL.request(65266)
    private val air=ExtraSnapshot.INTAKE.request(65270)
    private val prefix=listOf("*607","*65B_6E_250","*608V00_FE_CA")
    private val source0="00 00 FF 00 00 00 00"
    private val dm1="$source0&21 00 FF 00 00 00 00"
    private fun response(cmd:String)=when(cmd){
        fuel->"00 64 00 FF FF FF FF FF FF"
        air->"00 FF 32 64 FF FF FF FF FF"
        else->error(cmd)
    }
    private data class Run(val result:CdpJ1939ReferenceReport,val sent:List<String>,val samples:List<J1939PairedSample>,val pauses:Int)
    private fun run(dm:String=dm1,raw:(String,Int)->String?={cmd,_->response(cmd)},
        room:()->Boolean={true},save:(J1939PairedSample)->Boolean={true},pause:()->Boolean={true}):Run {
        val sent=mutableListOf<String>();val samples=mutableListOf<J1939PairedSample>();var i=0;var pauses=0
        val report=CdpJ1939ReferenceSession.run({b,_->
            val cmd=String(b).trim();sent.add(cmd)
            when(cmd) {
                "*607"->"1"
                "*65B_6E_250"->"2"
                "*608V00_FE_CA"->dm
                fuel,air->raw(cmd,i++)
                else->error(cmd)
            }
        },activeDm1Only=true,includeParameters=true,extra=profile,roomForFullRead=room,
            nextSample={pauses++;pause()},onPairedSample={sample->
                if(save(sample)){samples.add(sample);true}else false
            })
        return Run(report,sent,samples,pauses)
    }
    @Test fun exactExistingTenRequestsFiveCyclesNoBaseOrExtraSweep(){
        val r=run()
        assertNull(r.result.failure);assertTrue(r.result.closeConfirmed)
        assertEquals(prefix+List(5){listOf(fuel,air)}.flatten()+"*607",r.sent)
        assertEquals((1..5).flatMap{listOf(it,it)},r.samples.map{it.cycle})
        assertEquals(4,r.pauses); assertEquals(r.samples,r.result.pairedSamples)
        assertEquals(5.0,r.samples[0].reply.readings.single().values["fuel_rate"]!!,0.00001)
        assertEquals(100.0,r.samples[1].reply.readings.single().values["boost_gauge"]!!,0.00001)
        assertNotNull(CdpJ1939Envelope.wire(fuel,includeParameters=true,extra=profile))
        assertNotNull(CdpJ1939Envelope.wire(air,includeParameters=true,extra=profile))
        assertNull(CdpJ1939Envelope.wire(CdpJ1939ParameterRead.EEC1.command,includeParameters=true,extra=profile))
        assertNull(CdpJ1939Envelope.wire(ExtraSnapshot.FUEL.request(65257),includeParameters=true,extra=profile))
        assertNull(CdpJ1939Envelope.wire(CdpJ1939Envelope.request(CdpEmissionRead.DM12),includeParameters=true,extra=profile))
    }
    @Test fun mismatchedSourceDifferentFromBaselineOrNotInDm1StopsImmediately(){
        for(source in listOf("21","22")){
            val r=run(raw={cmd,i->if(i==1)response(cmd).replaceFirst("00 ", "$source ") else response(cmd)})
            assertEquals("PAIRED_SOURCE_UNCONFIRMED",r.result.failure)
            assertEquals(prefix+listOf(fuel,air,"*607"),r.sent)
            assertEquals(1,r.samples.size)
        }
    }
    @Test fun noDataInvalidTimeoutOrPartialReplyNeverPublishOrRetry(){
        for((raw,expected) in listOf(
            "#" to "PAIRED_NO_DATA","FF" to "PAIRED_INVALID","00 64" to "PAIRED_INVALID",
            "00 64 00 FF FF FF FF FF FF&#" to "PAIRED_SOURCE_UNCONFIRMED",
            null to "PAIRED_NO_RESPONSE"
        )){
            val r=run(raw={_,_->raw})
            assertEquals(expected,r.result.failure);assertTrue(r.samples.isEmpty())
            assertEquals(prefix+listOf(fuel,"*607"),r.sent)
        }
    }
    @Test fun noValidDm1NoSeriesAndJournalLimitStopsBeforeSending(){
        val absent=run(dm="#")
        assertTrue(absent.samples.isEmpty());assertEquals(prefix+"*607",absent.sent)
        assertEquals("PAIRED_DM1_REQUIRED",absent.result.failure)
        var calls=0
        val full=run(room={calls++==0})
        assertEquals("PAIRED_JOURNAL_LIMIT",full.result.failure)
        assertEquals(prefix+listOf(fuel,"*607"),full.sent)
        assertEquals(1,full.samples.size)
        val failed=run(save={false})
        assertEquals("PAIRED_JOURNAL_LIMIT",failed.result.failure)
        assertEquals(prefix+listOf(fuel,"*607"),failed.sent)
        assertTrue(failed.samples.isEmpty())
    }
    @Test fun pauseCancellationStopsAfterFirstCycleWithoutFakeSamples(){
        val r=run(pause={false})
        assertEquals("PAIRED_STOPPED",r.result.failure)
        assertEquals(prefix+listOf(fuel,air,"*607"),r.sent)
        assertEquals(2,r.samples.size);assertEquals(1,r.pauses)
    }

    private class FakePort(private val timeoutFuel:Boolean=false):AutocomMetadataPort {
        var clock=0L
        var enabled=true
        val sent=mutableListOf<String>()
        val timed=mutableListOf<Pair<String,Long>>()
        private val rx=ArrayDeque<Byte>()
        override fun connected()=enabled
        override fun available()=rx.size
        override fun send(bytes:ByteArray){
            val cmd=String(bytes).trim();sent.add(cmd);timed.add(cmd to clock)
            val reply=when(cmd){
                "*20A"->"CDP+"
                "*201"->"3201"
                "*607"->"1"
                "*65B_6E_250"->"2"
                "*608V00_FE_CA"->"00 00 FF 00 00 00 00"
                "*608V00_FE_F2"->if(timeoutFuel)null else "00 64 00 FF FF FF FF FF FF"
                "*608V00_FE_F6"->"00 FF 32 64 FF FF FF FF FF"
                else->error(cmd)
            }
            reply?.let{ ("*$it\r").toByteArray().forEach(rx::addLast) }
        }
        override fun receive(maxBytes:Int)=ByteArray(minOf(maxBytes,rx.size)){rx.removeFirst()}
    }
    @Test fun realDriverKeepsOneSecondPauseAndLatchesDropWithoutMoreWrites(){
        val complete=FakePort();val samples=mutableListOf<J1939PairedSample>()
        val good=CdpJ1939BenchDriver.run(complete,{complete.clock},{complete.clock+=it},{complete.enabled},
            activeDm1Only=true,includeParameters=true,extra=profile,onPairedSample={samples.add(it);true})
        assertNull(good.transportFailure);assertNull(good.reference!!.failure)
        assertEquals(listOf("*20A","*201")+prefix+List(5){listOf(fuel,air)}.flatten()+"*607",complete.sent)
        val times=complete.timed.filter{it.first==fuel || it.first==air}
        assertTrue(times.chunked(2).zipWithNext().all{(previous,next)->next.first().second-previous.last().second>=1000})
        assertEquals(10,samples.size)
        val dropped=FakePort()
        val r=CdpJ1939BenchDriver.run(dropped,{dropped.clock},{dropped.clock+=it},{dropped.enabled},
            activeDm1Only=true,includeParameters=true,extra=profile,onPairedSample={dropped.enabled=false;true})
        assertNotNull(r.transportFailure);assertFalse(r.reference!!.closeConfirmed)
        assertEquals(listOf("*20A","*201")+prefix+fuel,dropped.sent)
        val timeout=FakePort(timeoutFuel=true)
        val missing=CdpJ1939BenchDriver.run(timeout,{timeout.clock},{timeout.clock+=it},{timeout.enabled},
            activeDm1Only=true,includeParameters=true,extra=profile,onPairedSample={error("no sample")})
        assertEquals("RESPONSE_TIMEOUT",missing.transportFailure)
        assertEquals(listOf("*20A","*201")+prefix+fuel,timeout.sent)
    }

    @Test fun journalPersistsAcceptedSamplesAndInterruptedCount(){
        val dir=java.nio.file.Files.createTempDirectory("pair-journal").toFile()
        try {
            var clock=0L
            val journal=AutocomLocalJournal(dir)
            val session=journal.begin("j1939pilot",1234L){clock}
            val run=run(pause={false},save={sample->
                clock+=250
                session.recordPairedSample(clock,CdpJ1939Route.CAN_6_14_250,sample)
            })
            assertEquals(2,run.samples.size)
            // Terminal cancellation can win before the normal return summary.
            assertTrue(journal.end(session,"CANCELLED"))
            val log=dir.listFiles()!!.single().readText()
            assertTrue(log.contains("PAIR_CYCLE=1 OFFSET_MS=250 ROUTE=CAN_6_14_250 REQUESTED_PGN=65266"))
            assertTrue(log.contains("PAIR_CYCLE=1 OFFSET_MS=500 ROUTE=CAN_6_14_250 REQUESTED_PGN=65270"))
            assertTrue(log.contains("PAIRED_SERIES_END COUNT=2 STATUS=INTERRUPTED"))
            assertTrue(log.contains("END CANCELLED"))
            val rows=BluetoothReadingReview.rows(log)
            assertTrue(rows.any{it.contains("Цикл 1") && it.contains("+250 мс") && it.contains("PGN 65266")})
            assertTrue(rows.any{it.contains("Топливо и воздух") && it.contains("2 из 10")})
        } finally {dir.deleteRecursively()}
    }
}
