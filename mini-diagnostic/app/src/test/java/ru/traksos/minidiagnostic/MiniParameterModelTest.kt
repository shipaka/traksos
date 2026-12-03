package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniParameterModelTest {
    private val engine=MiniParameterCatalog.graphs(TruckSystem.ENGINE)
    private val rail=engine.single{it.id=="rail"}
    private val boost=engine.single{it.id=="boost"}
    private val channels=rail.channels+boost.channels
    private fun recorder(seconds:Int=60)=MiniParameterRecorder(MiniParameterOrigin.DEMO,TruckSystem.ENGINE,channels,seconds)

    @Test fun mainEngineGroupContainsFuelAirAndBalanceTogether(){
        val g=MiniParameterCatalog.groups(TruckSystem.ENGINE).first()
        assertTrue(g.graphs.map{it.id}.containsAll(listOf("rail","low_fuel","boost","air_mass","rpm","injector_balance")))
        assertEquals(listOf("fuel_before_filter","fuel_after_filter","fuel_supply"),g.graphs.single{it.id=="low_fuel"}.channels.map{it.id})
        assertTrue(engine.all{it.channels.map{c->c.unit}.distinct().size==1})
        assertEquals(engine.flatMap{it.channels}.size,engine.flatMap{it.channels}.map{it.id}.distinct().size)
    }
    @Test fun groupsFollowSystemAndDoNotInventEngineForTrailerBrakes(){
        assertFalse(MiniParameterCatalog.graphs(TruckSystem.BRAKES).any{it.id=="rail"})
        assertTrue(MiniParameterCatalog.groups(TruckSystem.UNKNOWN).isEmpty())
    }
    @Test fun fullMinuteHasSixtyRowsAndNoExtraSample(){
        val r=recorder()
        for(i in 0 until 60)assertTrue(r.accept(i*1000L,100000L+i*1000,mapOf("rail_target" to 900.0)))
        assertFalse(r.accept(60000,160000,emptyMap()))
        val result=r.finish(60000)
        assertFalse(result.stoppedEarly)
        assertEquals(60,result.samples.size)
        assertEquals(59000L,result.samples.last().elapsedMs)
        assertFalse(r.accept(59001,160000,emptyMap()))
    }
    @Test fun duplicateSecondAndOutOfOrderRejectedWithoutBackfill(){
        val r=recorder()
        assertTrue(r.accept(0,1000,emptyMap()))
        assertFalse(r.accept(900,1900,emptyMap()))
        assertTrue(r.accept(3100,4100,emptyMap()))
        assertFalse(r.accept(2000,3000,emptyMap()))
        val result=r.finish(4500)
        assertTrue(result.stoppedEarly)
        assertEquals(listOf(0L,3100L),result.samples.map{it.elapsedMs})
    }
    @Test fun missingInvalidAndUnselectedValuesNotFabricated(){
        val r=recorder()
        r.accept(0,1000,mapOf("rail_target" to 0.0,"rail_actual" to Double.NaN,"boost_actual" to Double.POSITIVE_INFINITY,"rpm" to 1500.0))
        val values=r.finish(1000).samples.single().values
        assertEquals(0.0,values["rail_target"]!!,0.0)
        assertNull(values["rail_actual"])
        assertNull(values["boost_target"])
        assertNull(values["boost_actual"])
        assertFalse(values.containsKey("rpm"))
    }
    @Test fun csvKeepsDemoSourceUnitsTimestampAndMissingCells(){
        val r=recorder(10)
        r.accept(0,0,mapOf("rail_actual" to 12.5))
        val csv=MiniParameterCsv.encode(r.finish(1000))
        assertTrue(csv.startsWith("\uFEFF"))
        assertTrue(csv.contains("\"rail_actual [бар]\""))
        assertTrue(csv.contains("\"boost_actual [кПа]\""))
        assertTrue(csv.contains("\"DEMO\";\"ENGINE\";\"1970-01-01T00:00:00.000Z\""))
        assertTrue(csv.contains("\"true\";\"AVAILABLE\";\"\";\"12.5000\";\"\";\"\""))
    }
    @Test fun demoDataCoversOnlyRequestedChannels(){
        val v=MiniParameterDemo.values(channels,3000)
        assertEquals(channels.map{it.id}.toSet(),v.keys)
        assertTrue(v.values.all{it!=null && it.isFinite()})
    }
    @Test(expected=IllegalArgumentException::class)
    fun durationCannotExceedMinute(){recorder(61)}
    @Test(expected=IllegalArgumentException::class)
    fun mismatchedSystemRejected(){
        MiniParameterRecorder(MiniParameterOrigin.DEMO,TruckSystem.BRAKES,channels,10)
    }
    @Test(expected=IllegalArgumentException::class)
    fun duplicateChannelRejected(){
        MiniParameterRecorder(MiniParameterOrigin.DEMO,TruckSystem.ENGINE,listOf(channels.first(),channels.first()),10)
    }
}
