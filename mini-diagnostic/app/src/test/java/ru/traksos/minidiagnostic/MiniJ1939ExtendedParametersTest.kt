package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniJ1939ExtendedParametersTest {
    private fun read(pgn:Int,vararg raw:Int):Map<String,Double?> =
        MiniJ1939Parameters.decode(0x18000000 or (pgn shl 8) or 11,true,
            raw.map{it.toByte()}.toByteArray(),11)!!.values
    private fun check(v:Map<String,Double?>,key:String,expected:Double)=assertEquals(expected,v[key]!!,1e-8)

    @Test fun torqueAndAbsolutePressure(){
        val e=read(61444,255,255,175,0,50,255,255,255)
        check(e,"rpm",1600.0);check(e,"engine_torque_percent",50.0)
        val a=read(64976,255,255,255,255,90,255,255,255)
        check(a,"manifold_abs",180.0);assertFalse(a.containsKey("boost_gauge"))
    }
    @Test fun airCircuitsAndPedal(){
        val a=read(65198,255,255,100,125,255,255,255,255)
        check(a,"brake_air1",8.0);check(a,"brake_air2",10.0)
        check(read(61441,255,125,255,255,255,255,255,255),"brake_pedal",50.0)
    }
    @Test fun switchesAndVehicleSpeed(){
        val a=read(65265,4,0,80,0x51,255,255,255,255)
        check(a,"vehicle_speed",80.0);check(a,"parking_brake",1.0)
        check(a,"brake_switch",1.0);check(a,"clutch_switch",1.0);check(a,"cruise_active",1.0)
        val b=read(65265,8,255,255,0xB3,255,255,255,255)
        assertTrue(b.values.all{it==null})
    }
    @Test fun transmission(){
        val a=read(61442,255,0,32,25,255,0,64,255)
        check(a,"output_speed",1024.0);check(a,"input_speed",2048.0);check(a,"clutch_slip",10.0)
        check(read(65272,255,255,255,255,0x20,0x2D,255,255),"gearbox_temp",88.0)
        check(read(61445,255,0x80,0x0C,255,255,255,255,255),"gearbox_ratio",3.2)
    }
    @Test fun aftertreatment(){
        val def=read(65110,125,60,255,255,255,255,255,255)
        check(def,"def_level",50.0);check(def,"def_temp",20.0)
        val dpf=read(64891,150,30,255,255,255,255,255,255)
        check(dpf,"dpf_soot",150.0);check(dpf,"dpf_ash",30.0)
        check(read(64946,255,255,255,255,123,0,255,255),"dpf_delta",12.3)
        val scr=read(64830,0x20,0x2D,255,0x20,0x3D,255,255,255)
        check(scr,"scr_in_temp",88.0);check(scr,"scr_out_temp",216.0)
    }
    @Test fun noxNeedsReadinessAndNoPreliminaryFailure(){
        for((pgn,key) in listOf(61454 to "at1_nox_in",61455 to "at1_nox_out")){
            check(read(pgn,0x70,0x17,255,255,0x15,31,31,255),key,100.0)
            for(status in listOf(0x14,0x11,0x05,0xFF,0x25))
                assertNull(read(pgn,0x70,0x17,255,255,status,31,31,255)[key])
            assertNull(read(pgn,0x70,0x17,255,255,0x15,30,31,255)[key])
            assertNull(read(pgn,0x70,0x17,255,255,0x15,31,2,255)[key])
            assertNull(read(pgn,255,255,255,255,0x15,31,31,255)[key])
        }
    }
    @Test fun allSignalsHaveCatalogLabelsAndRejectUnavailable(){
        val catalog=TruckSystem.values().flatMap{MiniParameterCatalog.graphs(it)}.flatMap{it.channels}
        assertEquals(catalog.size,catalog.map{it.id}.distinct().size)
        val ids=catalog.map{it.id}.toSet()
        assertTrue(ids.containsAll(MiniJ1939Parameters.signals.map{it.channel}))
        assertEquals(121,MiniJ1939Parameters.signals.size)
        assertEquals(121,MiniJ1939Parameters.signals.map{it.channel}.distinct().size)
        for(pgn in MiniJ1939Parameters.signals.map{it.pgn}.distinct())
            assertTrue(read(pgn,255,255,255,255,255,255,255,255).values.all{it==null})
    }
}
