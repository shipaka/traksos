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
        assertEquals(212,MiniJ1939Parameters.signals.size)
    }
    @Test fun importIsScopedAndAtomic(){
        val line="0 0CF00400 FF FF FF 00 32 FF FF FF"
        val r=MiniJ1939ParameterImport.parse(line+"\n1 0CF00401 FF FF FF 00 32 FF FF FF",0)
        assertNull(r.error);assertEquals(1,r.rows.size);assertEquals(1,r.skipped)
        assertTrue(MiniJ1939ParameterImport.parse(line+"\ninvalid",0).rows.isEmpty())
        assertNotNull(MiniJ1939ParameterImport.parse(line+"\ninvalid",0).error)
        assertNotNull(MiniJ1939ParameterImport.parse("10"+line.substring(1)+"\n"+line,0).error)
    }
    @Test fun unsignedCountersAndReservedValues(){
        val result=MiniJ1939Parameters.decode(0x18FEE500,true,bytes(0,0,0,128,255,255,255,250),0)!!
        assertEquals(2147483648L*0.05,result.values["engine_total_hours"]!!,0.001)
        assertEquals(0xFAFFFFFFL*1000.0,result.values["engine_total_revolutions"]!!,0.0)
        for(high in 251..255){
            val bad=MiniJ1939Parameters.decode(0x18FEE500,true,bytes(0,0,0,high,255,255,255,255),0)!!
            assertNull(bad.values["engine_total_hours"])
            assertNull(bad.values["engine_total_revolutions"])
        }
    }
    @Test fun fuelAndDistanceCountersStayIndependent(){
        val fuel=MiniJ1939Parameters.decode(0x18FEE900,true,bytes(2,0,0,0,4,0,0,0),0)!!
        assertEquals(1.0,fuel.values["engine_trip_fuel"]!!,0.0)
        assertEquals(2.0,fuel.values["engine_total_fuel"]!!,0.0)
        val distance=MiniJ1939Parameters.decode(0x18FEE000,true,bytes(8,0,0,0,16,0,0,0),0)!!
        assertEquals(1.0,distance.values["vehicle_trip_distance"]!!,0.0)
        assertEquals(2.0,distance.values["vehicle_total_distance"]!!,0.0)
    }
    @Test fun twoFuelLevelsAndTransmissionFields(){
        val fuel=MiniJ1939Parameters.decode(0x18FEFC00,true,bytes(255,125,255,255,255,255,250,255),0)!!
        assertEquals(50.0,fuel.values["fuel_level_1"]!!,0.0)
        assertEquals(100.0,fuel.values["fuel_level_2"]!!,0.0)
        val trans=MiniJ1939Parameters.decode(0x18FEF800,true,bytes(255,125,100,50,255,255,255,255),0)!!
        assertEquals(50.0,trans.values["gearbox_oil_level"]!!,0.0)
        assertEquals(2.0,trans.values["gearbox_filter_delta"]!!,0.0)
        assertEquals(8.0,trans.values["gearbox_oil_pressure"]!!,0.0)
    }
    @Test fun signalLayoutAndChannelIdsAreUniqueAndBounded(){
        val fields=MiniJ1939Parameters.signals
        assertEquals(fields.size,fields.map{it.channel}.distinct().size)
        assertEquals(fields.size,fields.map{it.pgn to it.spn}.distinct().size)
        assertTrue(fields.all{it.length in listOf(1,2,4)&&it.offset>=0&&it.offset+it.length<=8})
    }

    @Test fun eec1HighResolutionKeepsIntegerAndInvalidCodesSeparate() {
        for (n in 0..15) {
            fun read(base: Int) = checkNotNull(MiniJ1939Parameters.decode(61444 shl 8, true,
                byteArrayOf(((n shl 4) or 3).toByte(),125,base.toByte(),0,50,0,0,0),0))
            val valid = read(135)
            assertEquals(10.0, valid.values["engine_torque_percent"]!!, 0.0)
            if (n < 8) assertEquals(10.0 + n * 0.125, valid.preciseTorque!!, 0.0)
            else assertNull(valid.preciseTorque)
            for (bad in 251..255) assertNull(read(bad).preciseTorque)
        }
    }

    @Test fun erc1SwitchesAndTorqueAreIndependent() {
        for (hi in 0..15) {
            val values = MiniJ1939Parameters.decode(0x0CF0000F,true,
                bytes((hi shl 4) or 15,75,255,255,255,255,125,255),15)!!.values
            assertEquals(-50.0,values["retarder_torque"]!!,0.0)
            assertEquals(50.0,values["retarder_selection"]!!,0.0)
            fun state(n:Int) = n.takeIf { it < 2 }?.toDouble()
            assertEquals(state(hi and 3),values["retarder_brake_assist"])
            assertEquals(state(hi shr 2),values["retarder_shift_assist"])
        }
        for (bad in 251..255) assertTrue(MiniJ1939Parameters.decode(0x0CF0000F,true,
            bytes(255,bad,0,0,0,0,bad,0),15)!!.values.values.all { it == null })
    }

    @Test fun tco1IndependentFlagsAndScales() {
        fun read(b:Int,c:Int) = MiniJ1939Parameters.decode(0x0CFE6C22,true,
            bytes(0x40,b,c,0x10,0x40,0x1f,0x80,80),34)!!.values
        val v=read(0x4f,0xdf)
        assertEquals(80.5,v["tacho_speed"]!!,0.0)
        assertEquals(1000.0,v["tacho_shaft"]!!,0.0)
        for (name in listOf("motion","overspeed","card2","analysis"))
            assertEquals(1.0,v["tacho_"+name]!!,0.0)
        for (name in listOf("card1","reverse")) assertEquals(0.0,v["tacho_"+name]!!,0.0)
        for (flag in 2..3) {
            val invalid=read(flag shl 6,flag shl 4)
            assertNull(invalid["tacho_overspeed"])
            assertNull(invalid["tacho_card2"])
            assertEquals(0.0,invalid["tacho_card1"]!!,0.0)
        }
    }

    @Test fun suspensionSidesAndDistanceResolution() {
        fun sample(pg:Int,vararg data:Int) =
            checkNotNull(MiniJ1939Parameters.decode(pg shl 8,true,bytes(*data),0)).values
        val p=sample(65112,0x88,0x13,255,255,0x70,0x17,0,0)
        assertEquals(5.0,p["asc_pressure_fl"]!!,1e-8)
        assertNull(p["asc_pressure_fr"])
        assertEquals(6.0,p["asc_pressure_rl"]!!,1e-8)
        assertEquals(0.0,p["asc_pressure_rr"]!!,0.0)
        val f=sample(65114,255,0xe1,0,0,0,0,0,0)
        assertEquals(1.0,f["asc_below_front"]!!,0.0)
        assertEquals(0.0,f["asc_below_rear"]!!,0.0)
        assertNull(f["asc_above_front"])
        assertNull(f["asc_above_rear"])
        val d=sample(65217,200,0,0,0,1,0,0,0)
        assertEquals(1.0,d["vdhr_total"]!!,0.0)
        assertEquals(0.005,d["vdhr_trip"]!!,0.0)
        assertEquals(20.0,sample(65269,255,0xa0,0x24,0,0,0,0,0)["cab_temperature"]!!,0.0)
    }

    @Test fun etc2Numbers() {
        fun gears(a:Int,b:Int)=MiniJ1939Parameters.decode(0x0cf00503,true,bytes(a,255,255,b,255,255,255,255),3)!!.values
        assertEquals(-1.0,gears(124,125)["gear_selected"]!!,0.0)
        assertEquals(0.0,gears(124,125)["gear_current"]!!,0.0)
        assertEquals(8.0,gears(255,133)["gear_current"]!!,0.0)
        for (code in 251..255) assertNull(gears(code,125)["gear_selected"])
    }

    @Test fun lightingDataIsNotACommand() {
        val fields=MiniJ1939Parameters.signals.filter { it.pgn==65088 }
        assertEquals(10,fields.size)
        for (f in fields) for (state in 0..3) {
            val b=ByteArray(8){(-1).toByte()}
            b[f.offset]=(255 xor ((3-state) shl f.bitShift)).toByte()
            val v=MiniJ1939Parameters.decode(0x18fe4021,true,b,33)!!.values
            assertEquals(state.takeIf { it<3 }?.toDouble(),v[f.channel])
            assertTrue(v.filterKeys { it!=f.channel }.values.all { it==null })
            assertNull(MiniJ1939Parameters.decode(0x18fe4121,true,b,33))
        }
    }

    @Test fun tireLocationsNeverMix() {
        fun sample(sa:Int,pos:Int,p:Int)=MiniJ1939ImportedRow(0L,
            MiniJ1939Parameters.decode(0x18fef400 or sa,true,bytes(pos,p,0x40,0x26,255,10,0,255),sa)!!)
        val rows=listOf(sample(33,0,200),sample(33,35,175),sample(33,0,255),
            sample(34,0,150),sample(33,255,100),sample(33,15,100))
        val r=MiniJ1939Import(rows,0)
        val wheel=rows[1].observation
        assertEquals(7.0,wheel.values["tire_pressure"]!!,1e-8)
        assertEquals(33.0,wheel.values["tire_temperature"]!!,1e-8)
        assertEquals(1.0,wheel.values["tire_loss"]!!,1e-8)
        assertTrue("ось 3, позиция 4" in wheel.tireLabel)
        val summary=MiniJ1939ParameterReport.summarize(r).filter{it.signal.spn==241}
        assertEquals(3,summary.size)
        assertNull(summary.first().latest)
        assertEquals(8.0,summary.first().minimum!!,1e-8)
        assertTrue(";3;4\r\n" in MiniJ1939ParameterReport.csv(r))
    }
    @Test fun noTargetAndLaneSides(){
        fun read(pg:Int,b:Int)=MiniJ1939Parameters.decode(pg shl 8,true,bytes(b,30,255,255,255,255,255,255),0)!!.values
        assertNull(read(65135,255)["forward_distance"])
        assertEquals(30.0,read(65135,90)["forward_distance"]!!,0.0)
        val v=read(61447,0x41)
        assertEquals(1.0,v["lane_left"]!!,0.0)
        assertEquals(1.0,v["lane_risk_left"]!!,0.0)
        assertEquals(0.0,v["lane_right"]!!,0.0)
    }

    @Test fun ptoAndSteering(){
        val obs=MiniJ1939Parameters.decode(0x18fef000,true,bytes(120,64,31,32,28,0x39,0x44,255),0)!!
        assertEquals(80.0,obs.values["pto_oil"]!!,0.0)
        assertEquals(100.0,HdDerivedFields.all.single{it.pgn==65264}.value(obs)!!,0.0)
        assertEquals(1.0,obs.values["pto_enable"]!!,0.0)
        assertNull(obs.values["pto_preset"])
        assertNull(obs.values["pto_variable"])
        assertEquals(1.0,obs.values["pto_accelerate"]!!,0.0)
        val v=MiniJ1939Parameters.decode(0x0cf00913,true,bytes(0,128,255,255,255,255,255,255),19)!!
        assertEquals(0.626,v.values["steering_wheel_angle"]!!,1e-8)
    }

    @Test fun keepServiceComponentsAndAxlesSeparate() {
        val rows=listOf(1,2,255).flatMap { key ->
            listOf(
                MiniJ1939ImportedRow(0, MiniJ1939Parameters.decode(0x18F00B01,true,bytes(0,125,key,1,0,0,0,0),1)!!),
                MiniJ1939ImportedRow(1, MiniJ1939Parameters.decode(0x18FEC001,true,bytes(key,0,125,1,124,1,0,125),1)!!)
            )
        }
        val capture=MiniJ1939Import(rows,0,null)
        val stats=MiniJ1939ParameterReport.summarize(capture)
        assertEquals(2,stats.count { it.signal.spn==2927 })
        assertEquals(2,stats.count { it.signal.spn==914 })
        assertEquals(1,stats.count { it.signal.spn==915 })
        assertTrue(MiniJ1939ParameterReport.csv(capture).contains(";axle;position;service_component"))
    }
}
