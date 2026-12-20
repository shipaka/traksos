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
        val b=read(65265,0xAA,255,255,0xBB,255,255,255,255)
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
        assertEquals(488,MiniJ1939Parameters.signals.size)
        assertEquals(488,MiniJ1939Parameters.signals.map{it.channel}.distinct().size)
        for(pgn in MiniJ1939Parameters.signals.map{it.pgn}.distinct())
            assertTrue(read(pgn,255,255,255,255,255,255,255,255).values.all{it==null})
    }

    @Test fun dc2CrossesBytesAndRejectsReservedStates() {
        val d = read(64933, 0x45, 0x01, 255, 255, 255, 255, 255, 0x04)
        check(d,"door_1_locked",1.0)
        check(d,"door_2_locked",1.0)
        check(d,"door_2_open",1.0)
        check(d,"door_10_enabled",1.0)
        assertNull(d["door_3_enabled"])
    }

    @Test fun unsignedCoordinatesAreGeographicallyBounded() {
        val bytes = listOf(3000000000L,300000000L).flatMap { v ->
            (0..3).map { i -> (v ushr (8*i)).toInt() and 255 }
        }.toIntArray()
        val point = read(65267,*bytes)
        check(point,"nav_lat",90.0)
        check(point,"nav_lon",-180.0)
        assertNull(read(65267,0,0,0,0,0,0,0,0)["nav_lat"])
        check(read(64617,0,1,255,255,255,255,255,255),"hv_range",64.0)
    }

    @Test fun signedServiceAndIndependentHeaterFlags() {
        val serv = read(65216, 1, 126, 125, 2, 124, 3, 128, 125)
        check(serv,"service_km",-5.0)
        check(serv,"service_week",-1.0)
        check(serv,"service_hour",1.0)
        val heat = read(65133, 100, 50, 125, 0xF3, 0xE1, 255, 255, 255)
        check(heat,"heater_power",50.0)
        check(heat,"heater_mode",3.0)
        check(heat,"heater_pump",1.0)
        assertNull(heat["heater_engine"])
        val axle = read(61451, 0, 125, 0x1F, 0xF1, 255, 255, 255, 255)
        check(axle,"axle_angle",0.0)
        assertNull(axle["axle_location"])
        check(axle,"axle_state",1.0)
    }

    @Test fun gasPressureAndSignedCurrent() {
        val gas = read(65163,0,10,255,255,0,0,0,5)
        check(gas,"gas_in",256.0)
        check(gas,"gas_out",128.0)
        assertNull(gas["gas_valve_delta"])
        val power=read(65271,100,20,40,2,0,2,0,0)
        check(power,"net_battery_current",-25.0)
        check(power,"charging_voltage",27.6)
        check(read(65274,10,20,30,1,255,255,255,255),"park_actuator",1.0)
        check(read(61446,0,0xE1,0,255,255,255,255,255),"diff_lock_567",1.0)
        assertNull(read(61444,0,0,0,0,0,0,0xFA,0)["start_mode"])
        check(read(61444,0,0,0,0,0,0,0xF7,0),"start_mode",7.0)
    }

    @Test fun adaptiveCruisePackedFields(){
        val v=read(65135,80,40,90,34,128,125,81,255)
        check(v,"acc_set",90.0);check(v,"acc_gap",5.0);check(v,"acc_mode",2.0)
        check(v,"road_curvature",1.0);check(v,"acc_target",1.0)
        check(v,"acc_shutdown",0.0);check(v,"acc_alert",1.0);check(v,"fcw",1.0)
        val missing=read(65135,255,255,251,47,0,251,170,255)
        assertTrue(missing.values.all{it==null})
    }

    @Test fun vep4ProfilesAndDynamics(){
        for ((p,k) in listOf(64746 to "hv_soc_sae",64695 to "hv_soc_bus")){
            check(read(p,32,78,255,255,255,255,255,255),k,50.0)
            check(read(p,64,156,0,0,0,0,0,0),k,100.0)
            assertNull(read(p,65,156,0,0,0,0,0,0)[k])
        }
        val v=read(61449,0,0,95,0,128,0,128,125)
        check(v,"steering_turns",-1.0);check(v,"steering_absolute",1.0)
        check(v,"yaw_rate",0.08);check(v,"lat_acceleration",0.313);check(v,"long_acceleration",0.0)
    }

    @Test fun packedCruiseAndGovernor(){
        val v=read(65265,0x51,128,80,5,0x91,82,0x33,0x44)
        check(v,"cc_set_speed",82.0);check(v,"vehicle_speed",80.5)
        check(v,"cc_set",1.0);check(v,"cc_resume",1.0);assertNull(v["cc_accel"])
        check(v,"cc_state",1.0);check(v,"pto_governor",19.0)
        check(v,"idle_dec",1.0);check(v,"park_hold_request",1.0)
        assertNull(read(65265,0,0,0,0,0,251,20,0)["pto_governor"])
    }

    @Test fun speedDeltaRequiresActiveCruise(){
        val calc=HdDerivedFields.all.single{it.pgn==65265}
        fun delta(state:Int)=calc.value(MiniJ1939Parameters.decode(0x18FEF100,true,
            byteArrayOf(0,-128,80,state.toByte(),0,82,0,0),0)!!)
        assertEquals(-1.5,delta(1)!!,0.0)
        assertNull(delta(0));assertNull(delta(3))
    }

    @Test fun tractorAndTrailerStrokeDoNotBleedAcrossPositions(){
        for(i in 0 until 20) for(code in 0..7){
            val packed=code.toLong() shl (i*3)
            val values=read(64881,*IntArray(8){ ((packed ushr (8*it)) and 255L).toInt() })
            assertEquals(20,values.size)
            for(j in 0 until 20){
                val key="stroke_${3785+j}"
                if(j==i && code in listOf(4,5,7)) assertNull(values[key])
                else check(values,key,if(i==j) code.toDouble() else 0.0)
            }
        }
    }
    @Test fun wheelAndLiningReferences(){
        val v=read(65196,250,125,0,251,252,253,254,255)
        check(v,"lining_1099",100.0);check(v,"lining_1100",50.0);assertNull(v["lining_1106"])
        val obs=MiniJ1939Parameters.decode(65215 shl 8,true,byteArrayOf(0,80,109,125,125,125,125,-1),0)!!
        val wheels=HdDerivedFields.all.filter{it.pgn==65215}
        assertEquals(79.0,wheels.first().value(obs)!!,0.0)
        assertNull(wheels.last().value(obs))
    }

    @Test fun independentScrDosing(){
        for(bank in 0..1){
            val p=61475+bank*3
            fun key(id:Int)="scr_spn_${id+53*bank}"
            val v=read(p,232,3,242,250,0,50,255,255)
            check(v,key(4331),300.0);check(v,key(4332),2.0)
            check(v,key(4333),25.0);check(v,key(4334),400.0)
            val r=read(p+1,100,0,4,0,0,255,255,255)
            check(r,key(4348),30.0);assertNull(r[key(4349)])
            assertFalse(r.containsKey(key(4331)))
            val h=read(if(bank==0) 64833 else 64827,25,125,70,10,0,1,2,255)
            check(h,key(4337),30.0);check(h,key(4339),1.0)
            check(h,key(4344),2.0);assertNull(h[key(4346)])
        }
    }

    @Test fun ebcTrailerSignalsAndArticulation(){
        val v=read(61441,0x51,125,0x44,0,125,0x41,253,0x14)
        check(v,"ebc1_1836",1.0);check(v,"ebc1_1792",0.0)
        check(v,"ebc1_973",50.0);check(v,"ebc1_1481",253.0)
        val w=read(61441,255,255,255,255,255,255,254,0x6C)
        assertNull(w["ebc1_1836"]);assertNull(w["ebc1_1481"]);check(w,"ebc1_1792",1.0)
        check(read(65192,110,255,255,255,255,255,255,255),"bus_joint_angle",-15.0)
    }

    @Test fun restraintCodesAreIndependent(){
        val b=read(64791,0xE4,255,0xD4,255,255,255,255,255)
        check(b,"srs_4952",0.0);check(b,"srs_4953",1.0);check(b,"srs_4954",2.0)
        assertNull(b["srs_4955"]);check(b,"srs_4962",1.0)
        for(code in 0..7){
            val o=read(64790,code*9,0xE4,0x40,255,255,255,255,255)
            if(code==5 || code==7) assertNull(o["srs_4963"]) else check(o,"srs_4963",code.toDouble())
            if(code>3) assertNull(o["srs_4964"]) else check(o,"srs_4964",code.toDouble())
            check(o,"srs_4972",1.0)
        }
    }

    @Test fun panelSwitches(){
        val l=read(64972,0x84,0x52,125,1,1,255,255,255)
        check(l,"body_spn_2872",8.0);check(l,"body_spn_2873",4.0)
        check(l,"body_spn_2878",50.0);check(l,"body_spn_2877",257.0)
        assertTrue(read(64972,0x45,0xf3,251,255,255,0,0,0).values.all{it==null})
        val w=read(64973,0x61,0x40,125,0,250,0x68,0x20,255)
        check(w,"body_spn_2863",6.0);check(w,"body_spn_2867",2.0);check(w,"body_spn_2868",1.0)
    }

    @Test fun auxChannelsAndDestinations(){
        val v=read(65241,0x1B,255,255,254,52,18,0,251)
        check(v,"aux_io_1",0.0);check(v,"aux_io_2",1.0);check(v,"aux_io_3",2.0)
        assertNull(v["aux_io_4"]);check(v,"aux_io_16",2.0)
        check(v,"aux_adc_1",4660.0);assertNull(v["aux_adc_2"])
        fun aux(pf:Int,da:Int)=MiniJ1939Parameters.decode(0x18000021 or (pf shl 16) or (da shl 8),true,
            byteArrayOf(64,0,0,0,0,0,0,2),33)
        for(pf in 165..167){
            val first=17+(167-pf)*32
            val frame=aux(pf,255)!!
            check(frame.values,"aux_io_$first",1.0);check(frame.values,"aux_io_${first+31}",2.0)
            assertNull(aux(pf,254))
        }
        assertNull(aux(164,1))
        val r=MiniJ1939Import(listOf(1,2).map { MiniJ1939ImportedRow(0L,aux(167,it)!!) },0)
        assertEquals(2,MiniJ1939ParameterReport.summarize(r).count{it.signal.spn==3840})
        assertTrue(MiniJ1939ParameterReport.csv(r).lineSequence().first().endsWith("destination_address"))
    }
}
