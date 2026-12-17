package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniParameterStreamTest {
    private val a=MiniChannel("a","A","бар")
    private val b=MiniChannel("b","B","бар")
    private fun stream()=MiniParameterStream(MiniParameterOrigin.DEMO,listOf(a,b))

    @Test fun openAdapterWithoutValidDataIsNotLive(){
        val s=stream();val token=s.begin(1000)
        assertEquals(MiniSampleQuality.RECONNECTING,s.snapshot(1000).quality)
        assertFalse(s.receive(token,MiniParameterOrigin.DEMO,1100,mapOf("unknown" to 4.0)))
        assertFalse(s.receive(token,MiniParameterOrigin.DEMO,1200,mapOf("a" to Double.NaN)))
        assertEquals(MiniSampleQuality.DATA_STALE,s.snapshot(3500).quality)
        assertNull(s.snapshot(3500).lastPacketAgeMs)
    }
    @Test fun frozenStreamDropsAfterTimeoutWithoutCachedSamples(){
        val s=stream();val t=s.begin(0)
        assertTrue(s.receive(t,MiniParameterOrigin.DEMO,1000,mapOf("a" to 800.0,"b" to 4.0)))
        assertEquals(800.0,s.sample(1000).values["a"]!!,0.0)
        val waiting=s.sample(2000)
        assertEquals(MiniSampleQuality.AVAILABLE,waiting.quality)
        assertNull(waiting.values["a"])
        assertEquals(2,waiting.missingChannels)
        assertEquals(MiniSampleQuality.DATA_STALE,s.sample(3500).quality)
        assertTrue(s.receive(t,MiniParameterOrigin.DEMO,4000,mapOf("a" to 850.0)))
        assertEquals(850.0,s.sample(4000).values["a"]!!,0.0)
        assertNull(s.snapshot(4000).values["b"])
    }
    @Test fun delayedOldSessionCannotPolluteRecoveredSession(){
        val s=stream();val old=s.begin(0)
        s.receive(old,MiniParameterOrigin.DEMO,1000,mapOf("a" to 700.0))
        assertTrue(s.lost(old))
        assertEquals(MiniSampleQuality.LINK_LOST,s.sample(1500).quality)
        assertFalse(s.receive(old,MiniParameterOrigin.DEMO,2000,mapOf("a" to 701.0)))
        val next=s.begin(3000)
        assertNotEquals(old,next)
        assertFalse(s.receive(old,MiniParameterOrigin.DEMO,3100,mapOf("a" to 702.0)))
        assertFalse(s.lost(old))
        assertEquals(MiniSampleQuality.RECONNECTING,s.snapshot(3200).quality)
        assertTrue(s.receive(next,MiniParameterOrigin.DEMO,3300,mapOf("a" to 900.0)))
        assertEquals(900.0,s.sample(3300).values["a"]!!,0.0)
    }
    @Test fun wrongSourceAndOutOfOrderPacketsCannotRefreshWatchdog(){
        val s=stream();val t=s.begin(0)
        assertFalse(s.receive(t,MiniParameterOrigin.VERIFIED_ECU,500,mapOf("a" to 1.0)))
        assertTrue(s.receive(t,MiniParameterOrigin.DEMO,1000,mapOf("a" to 4.0)))
        assertFalse(s.receive(t,MiniParameterOrigin.DEMO,1000,mapOf("a" to 8.0)))
        assertFalse(s.receive(t,MiniParameterOrigin.DEMO,900,mapOf("a" to 9.0)))
        assertEquals(4.0,s.sample(1000).values["a"]!!,0.0)
        assertFalse(s.receive(t,MiniParameterOrigin.DEMO,2000,mapOf("a" to Double.POSITIVE_INFINITY)))
        assertEquals(MiniSampleQuality.DATA_STALE,s.snapshot(3500).quality)
    }
    @Test fun repeatedEqualMeasuredValuesAreValidWhenNewPacketsArrive(){
        val s=stream();val t=s.begin(0)
        for(i in 1..5){
            assertTrue(s.receive(t,MiniParameterOrigin.DEMO,i*1000L,mapOf("a" to 0.0)))
            val sample=s.sample(i*1000L)
            assertEquals(MiniSampleQuality.AVAILABLE,sample.quality)
            assertEquals(0.0,sample.values["a"]!!,0.0)
        }
    }
    @Test fun partialPacketsExpireIndependentlyAndInvalidationIsNotZero(){
        val s=stream();val t=s.begin(0)
        s.receive(t,MiniParameterOrigin.DEMO,1000,mapOf("a" to 5.0,"b" to 6.0))
        s.receive(t,MiniParameterOrigin.DEMO,3000,mapOf("a" to 7.0))
        val view=s.snapshot(3500)
        assertEquals(7.0,view.values["a"]!!,0.0)
        assertNull(view.values["b"])
        assertEquals(1,view.missingChannels)
        assertFalse(s.receive(t,MiniParameterOrigin.DEMO,3600,mapOf("a" to null)))
        assertNull(s.snapshot(3600).values["a"])
    }
    @Test fun staleQualityStoresBlankAndLeavesGapWhileTrueZeroStillPlots(){
        val channel=MiniParameterCatalog.graphs(TruckSystem.ENGINE).first().channels.first()
        val r=MiniParameterRecorder(MiniParameterOrigin.DEMO,TruckSystem.ENGINE,listOf(channel),10)
        r.accept(0,1000,mapOf(channel.id to 850.0))
        r.accept(1000,2000,mapOf(channel.id to 850.0),MiniSampleQuality.DATA_STALE)
        r.accept(2000,3000,mapOf(channel.id to 0.0))
        val report=r.finish(3000)
        assertNull(report.samples[1].values[channel.id])
        assertEquals(850.0,MiniParameterContinuity.plotValue(report.samples[0],channel.id)!!,0.0)
        assertNull(MiniParameterContinuity.plotValue(report.samples[1],channel.id))
        assertEquals(0.0,MiniParameterContinuity.plotValue(report.samples[2],channel.id)!!,0.0)
        assertEquals(0.0,report.samples[2].values[channel.id]!!,0.0)
        assertTrue(MiniParameterCsv.encode(report).contains("\"DATA_STALE\";\"\""))
    }
}
