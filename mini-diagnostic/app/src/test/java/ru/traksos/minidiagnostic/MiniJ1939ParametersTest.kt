package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniJ1939ParametersTest {
    private fun bytes(vararg v:Int)=v.map{it.toByte()}.toByteArray()
    @Test fun rpmLittleEndian(){
        val r=MiniJ1939Parameters.decode(0x0CF00400,true,bytes(255,255,255,0,50,255,255,255),0)!!
        assertEquals(1600.0,r.values["rpm"]!!,0.0)
    }
    @Test fun pressureAndMissingNotConfused(){
        val r=MiniJ1939Parameters.decode(0x18FEDB00,true,bytes(255,255,0,100,255,255,255,255),0)!!
        assertEquals(1000.0,r.values["rail_actual"]!!,0.0)
        val invalid=MiniJ1939Parameters.decode(0x18FEDB00,true,bytes(255,255,0,251,255,255,255,255),0)!!
        assertNull(invalid.values["rail_actual"])
        val low=MiniJ1939Parameters.decode(0x18FEEF00,true,bytes(100,255,255,0,255,255,255,255),0)!!
        assertEquals(4.0,low.values["fuel_delivery"]!!,1e-8)
        assertEquals(0.0,low.values["oil_pressure"]!!,0.0)
        assertFalse(low.values.containsKey("fuel_before_filter"))
    }
    @Test fun boostNotAbsolute(){
        val r=MiniJ1939Parameters.decode(0x18FEF600,true,bytes(255,75,80,255,20,255,255,255),0)!!
        assertEquals(150.0,r.values["boost_gauge"]!!,0.0)
        assertEquals(40.0,r.values["manifold_temp"]!!,0.0)
        assertEquals(1.0,r.values["air_filter_delta"]!!,0.0)
        assertFalse(r.values.containsKey("boost_actual"))
    }
    @Test fun invalidSourceOrFormatRejected(){
        val b=ByteArray(8)
        assertNull(MiniJ1939Parameters.decode(0x0CF00401,true,b,0))
        assertNull(MiniJ1939Parameters.decode(0x0CF00400,false,b,0))
        assertNull(MiniJ1939Parameters.decode(0x0CF00400,true,ByteArray(7),0))
        assertNull(MiniJ1939Parameters.decode(0x18EA0000,true,b,0))
        assertNull(MiniJ1939Parameters.decode(0x18FF0000,true,b,0))
    }
    @Test fun catalogCoversAllStandardChannels(){
        val ids=TruckSystem.values().flatMap{MiniParameterCatalog.graphs(it)}.flatMap{it.channels}.map{it.id}
        assertEquals(ids.size,ids.distinct().size)
        assertTrue(ids.containsAll(MiniJ1939Parameters.signals.map{it.channel}))
        assertEquals(42,MiniJ1939Parameters.signals.size)
    }
    @Test fun importIsScopedAndAtomic(){
        val line="0 0CF00400 FF FF FF 00 32 FF FF FF"
        val r=MiniJ1939ParameterImport.parse(line+"\n1 0CF00401 FF FF FF 00 32 FF FF FF",0)
        assertNull(r.error);assertEquals(1,r.rows.size);assertEquals(1,r.skipped)
        assertTrue(MiniJ1939ParameterImport.parse(line+"\ninvalid",0).rows.isEmpty())
        assertNotNull(MiniJ1939ParameterImport.parse(line+"\ninvalid",0).error)
        assertNotNull(MiniJ1939ParameterImport.parse("10"+line.substring(1)+"\n"+line,0).error)
    }
}
