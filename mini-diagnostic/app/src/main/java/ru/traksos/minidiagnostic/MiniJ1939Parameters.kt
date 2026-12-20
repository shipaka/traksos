package ru.traksos.minidiagnostic

// Standard classic J1939 broadcast decoding, not a CDP+ wire parser.
// Source/scale cross-check: CANboat J1939 PGN reference; Vector ET1;
// AJMyers1991 broadcast reference; SAE J1939-71 for pressure semantics.
// Reserved/error/not available codes are never interpreted as measurements.
internal data class MiniJ1939Signal(val pgn:Int,val spn:Int,val channel:String,
    val offset:Int,val length:Int,val scale:Double,val bias:Double=0.0,val maxRaw:Long=when(length){1->250L;2->64255L;4->0xFAFFFFFFL;else->error("Unsupported field length")},
    val bitShift:Int=0,val bitMask:Long=if(length==4)0xFFFFFFFFL else 65535L,val noxReady:Boolean=false)
internal data class MiniJ1939Observation(val source:Int,val pgn:Int,val values:Map<String,Double?>,
    val torqueFraction: Double? = null,val destination:Int?=null) {
    val destinationLabel:String get()=destination?.let { " · DA 0x"+it.toString(16).uppercase().padStart(2,'0') }.orEmpty()
    // SPN 929 is a packed position, not a continuous measurement.
    val tireLocation:Int? get()=if(pgn==65268) values["tire_location"]?.toInt() else null
    val tireLabel:String get()=if(pgn!=65268) "" else tireLocation?.let {
        " · ось ${(it ushr 4)+1}, позиция ${(it and 15)+1}"
    } ?: " · позиция неизвестна"
    val axleLocation:Int? get()=when(pgn) {
        61451 -> values["axle_location"]?.toInt()
        61446 -> values["lock_location"]?.toInt()
        else -> null
    }
    val axleLabel:String get()=if(pgn!=61451 && pgn!=61446) "" else axleLocation?.let {
        " · ось ${(it ushr 4)+1}, позиция ${(it and 15)+1}"
    } ?: " · положение оси неизвестно"
    fun serviceComponent(spn:Int):Int? {
        if(pgn!=65216) return null
        val key=when(spn) {
            911,914 -> "service_km_id"
            912,915 -> "service_week_id"
            913,916 -> "service_hour_id"
            else -> return null
        }
        return values[key]?.toInt()
    }
    val preciseTorque: Double? get() = torqueFraction?.let { fraction ->
        values["engine_torque_percent"]?.plus(fraction)
    }
}
internal object MiniJ1939Parameters {
    // FMS v05 DC2: three consecutive two-bit flags per logical door, LSB first.
    private val doors = (0 until 30).map { index ->
        val bit = 2 * index
        val flag = when (index % 3) { 0 -> "locked"; 1 -> "open"; else -> "enabled" }
        MiniJ1939Signal(64933,3412 + index,"door_${index / 3 + 1}_$flag",
            bit / 8,1,1.0,maxRaw=1,bitShift=bit % 8,bitMask=3)
    }
    // J1939-71 BSA uses a single little-endian bit stream across byte boundaries.
    private val stroke = (0 until 20).map { i ->
        val bit = 3*i
        MiniJ1939Signal(64881,3785+i,"stroke_${3785+i}",bit/8,if(bit%8>5) 2 else 1,
            1.0,maxRaw=6,bitShift=bit%8,bitMask=7)
    }
    private val lining = (1099..1106).map { sp ->
        MiniJ1939Signal(65196,sp,"lining_$sp",sp-1099,1,0.4)
    }
    private val relative = (905..910).map { sp ->
        MiniJ1939Signal(65215,sp,"wheel_delta_$sp",sp-903,1,1.0/16,-7.8125)
    }
    // SAE J1939-71 MAR2011. Both SCR banks are independent. Request PGNs are observed only.
    private val scrDosing=(0..1).flatMap { bank ->
        val info=61475+bank*3
        val aux=if(bank==0) 64833 else 64827
        fun field(pg:Int,id:Int,offset:Int,size:Int=1,k:Double=1.0,bias:Double=0.0,
                  max:Long=if(size==1) 250L else 64255L,shift:Int=0,mask:Long=65535L):MiniJ1939Signal {
            val spn=id+53*bank
            return MiniJ1939Signal(pg,spn,"scr_spn_$spn",offset,size,k,bias,max,shift,mask)
        }
        listOf(
            field(info,4331,0,2,0.3),field(info,4332,2,max=14,mask=15),
            field(info,4333,3,2,0.1),field(info,4334,5,k=8.0),
            field(info+1,4348,0,2,0.3),field(info+1,4349,2,max=14,mask=15),
            field(info+1,4350,3,2,0.1),
            field(aux,4335,0,k=8.0),field(aux,4336,1,k=0.4),field(aux,4337,2,bias=-40.0),
            field(aux,4338,3,max=2,mask=7),field(aux,4339,3,max=1,shift=3,mask=7)
        ) + (0..3).map { field(aux,4340+it*2,4+it,max=2,mask=3) }
    }
    // J1939-71 MAR2011 BDS / OCSI. SPN 4964 has conflicting definitions above 3.
    private val restraints=(4952..4972).map { id ->
        val bit=when(id){
            in 4952..4962 -> (id-4952)*2
            4963,4964 -> (id-4963)*3
            else -> 8+(id-4965)*2
        }
        MiniJ1939Signal(if(id<=4962) 64791 else 64790,id,"srs_$id",bit/8,1,1.0,
            maxRaw=when(id){4963->6L;4964->3L;else->2L},bitShift=bit%8,
            bitMask=if(id in 4963..4964) 7L else 3L)
    }
    // J1939-71 MAR2011. LD feedback, OEL and OWW switch settings are separate groups.
    private val cabControls=listOf(
        MiniJ1939Signal(65088,2352,"body_spn_2352",0,1,1.0,maxRaw=2,bitShift=2,bitMask=3),
        MiniJ1939Signal(65088,2386,"body_spn_2386",1,1,1.0,maxRaw=2,bitShift=2,bitMask=3),
        MiniJ1939Signal(65088,2392,"body_spn_2392",2,1,1.0,maxRaw=2,bitShift=0,bitMask=3),
        MiniJ1939Signal(65088,2384,"body_spn_2384",3,1,1.0,maxRaw=2,bitShift=0,bitMask=3),
        MiniJ1939Signal(65088,2382,"body_spn_2382",3,1,1.0,maxRaw=2,bitShift=2,bitMask=3),
        MiniJ1939Signal(65088,2380,"body_spn_2380",3,1,1.0,maxRaw=2,bitShift=4,bitMask=3),
        MiniJ1939Signal(65088,2378,"body_spn_2378",3,1,1.0,maxRaw=2,bitShift=6,bitMask=3),
        MiniJ1939Signal(65088,2358,"body_spn_2358",4,1,1.0,maxRaw=2,bitShift=2,bitMask=3),
        MiniJ1939Signal(65088,2360,"body_spn_2360",4,1,1.0,maxRaw=2,bitShift=4,bitMask=3),
        MiniJ1939Signal(65088,2362,"body_spn_2362",4,1,1.0,maxRaw=2,bitShift=6,bitMask=3),
        MiniJ1939Signal(65088,2364,"body_spn_2364",5,1,1.0,maxRaw=2,bitShift=0,bitMask=3),
        MiniJ1939Signal(65088,2366,"body_spn_2366",5,1,1.0,maxRaw=2,bitShift=2,bitMask=3),
        MiniJ1939Signal(65088,2354,"body_spn_2354",5,1,1.0,maxRaw=2,bitShift=4,bitMask=3),
        MiniJ1939Signal(65088,2356,"body_spn_2356",5,1,1.0,maxRaw=2,bitShift=6,bitMask=3),
        MiniJ1939Signal(65088,2398,"body_spn_2398",6,1,1.0,maxRaw=2,bitShift=0,bitMask=3),
        MiniJ1939Signal(65088,2396,"body_spn_2396",6,1,1.0,maxRaw=2,bitShift=2,bitMask=3),
        MiniJ1939Signal(65088,2407,"body_spn_2407",6,1,1.0,maxRaw=2,bitShift=4,bitMask=3),
        MiniJ1939Signal(65088,2598,"body_spn_2598",6,1,1.0,maxRaw=2,bitShift=6,bitMask=3),
        MiniJ1939Signal(65088,2402,"body_spn_2402",7,1,1.0,maxRaw=2,bitShift=2,bitMask=3),
        MiniJ1939Signal(65088,2400,"body_spn_2400",7,1,1.0,maxRaw=2,bitShift=4,bitMask=3),
        MiniJ1939Signal(65088,2394,"body_spn_2394",7,1,1.0,maxRaw=2,bitShift=6,bitMask=3),
        MiniJ1939Signal(64972,2873,"body_spn_2873",0,1,1.0,maxRaw=14,bitShift=0,bitMask=15),
        MiniJ1939Signal(64972,2872,"body_spn_2872",0,1,1.0,maxRaw=14,bitShift=4,bitMask=15),
        MiniJ1939Signal(64972,2876,"body_spn_2876",1,1,1.0,maxRaw=14,bitShift=0,bitMask=15),
        MiniJ1939Signal(64972,2875,"body_spn_2875",1,1,1.0,maxRaw=2,bitShift=4,bitMask=3),
        MiniJ1939Signal(64972,2874,"body_spn_2874",1,1,1.0,maxRaw=2,bitShift=6,bitMask=3),
        MiniJ1939Signal(64972,2878,"body_spn_2878",2,1,0.4,maxRaw=250),
        MiniJ1939Signal(64972,2877,"body_spn_2877",3,2,1.0,maxRaw=64255),
        MiniJ1939Signal(64973,2863,"body_spn_2863",0,1,1.0,maxRaw=6,bitShift=4,bitMask=15),
        MiniJ1939Signal(64973,2866,"body_spn_2866",5,1,1.0,maxRaw=3,bitShift=5,bitMask=7),
        MiniJ1939Signal(64973,2869,"body_spn_2869",2,1,0.4,maxRaw=250),
        MiniJ1939Signal(64973,2864,"body_spn_2864",0,1,1.0,maxRaw=6,bitShift=0,bitMask=15),
        MiniJ1939Signal(64973,2867,"body_spn_2867",5,1,1.0,maxRaw=3,bitShift=2,bitMask=7),
        MiniJ1939Signal(64973,2870,"body_spn_2870",3,1,0.4,maxRaw=250),
        MiniJ1939Signal(64973,2865,"body_spn_2865",1,1,1.0,maxRaw=6,bitShift=4,bitMask=15),
        MiniJ1939Signal(64973,2868,"body_spn_2868",6,1,1.0,maxRaw=3,bitShift=5,bitMask=7),
        MiniJ1939Signal(64973,2871,"body_spn_2871",4,1,0.4,maxRaw=250)
    )
    // SAE J1939-71 MAR2011 AUXIO1..4. First channel occupies the high pair in each byte.
    private val auxiliary=(1..112).map { n ->
        val index=if(n<=16) n-1 else (n-17)%32
        val group=when(n){in 1..16->65241;in 17..48->42752;in 49..80->42496;else->42240}
        MiniJ1939Signal(group,if(n<=16) 700+n else 3823+n,"aux_io_$n",
            index/4,1,1.0,maxRaw=2,bitShift=6-2*(index%4),bitMask=3)
    } + listOf(
        MiniJ1939Signal(65241,1083,"aux_adc_1",4,2,1.0),
        MiniJ1939Signal(65241,1084,"aux_adc_2",6,2,1.0)
    )
    val signals=listOf(
        MiniJ1939Signal(65215,904,"front_axle_speed",0,2,1.0/256),
        // J1939-71 GFP, B, RF, VEP1, EEC1, EAC1. Pressure displayed in bar or kPa by channel.
        MiniJ1939Signal(65163,1390,"gas_in",0,2,0.1),
        MiniJ1939Signal(65163,1391,"gas_valve_delta",2,2,0.1),
        MiniJ1939Signal(65163,1392,"gas_air_delta",4,2,0.1),
        MiniJ1939Signal(65163,2980,"gas_out",6,2,0.1),
        MiniJ1939Signal(65274,116,"brake_apply",0,1,0.04),
        MiniJ1939Signal(65274,117,"brake_primary",1,1,0.04),
        MiniJ1939Signal(65274,118,"brake_secondary",2,1,0.04),
        MiniJ1939Signal(65274,619,"park_actuator",3,1,1.0,maxRaw=1,bitShift=0,bitMask=3),
        MiniJ1939Signal(65275,119,"ret_oil_pressure",0,1,0.16),
        MiniJ1939Signal(65275,120,"ret_oil_temp",1,1,1.0,-40.0),
        MiniJ1939Signal(61444,1675,"start_mode",6,1,1.0,maxRaw=12,bitShift=0,bitMask=15),
        MiniJ1939Signal(61446,927,"lock_location",0,1,1.0,maxRaw=238),
        MiniJ1939Signal(61446,567,"diff_lock_567",1,1,1.0,maxRaw=1,bitShift=0,bitMask=3),
        MiniJ1939Signal(61446,568,"diff_lock_568",1,1,1.0,maxRaw=1,bitShift=2,bitMask=3),
        MiniJ1939Signal(61446,569,"diff_lock_569",1,1,1.0,maxRaw=1,bitShift=4,bitMask=3),
        MiniJ1939Signal(61446,570,"diff_lock_570",1,1,1.0,maxRaw=1,bitShift=6,bitMask=3),
        MiniJ1939Signal(61446,564,"diff_lock_564",2,1,1.0,maxRaw=1,bitShift=0,bitMask=3),
        MiniJ1939Signal(61446,565,"diff_lock_565",2,1,1.0,maxRaw=1,bitShift=2,bitMask=3),
        MiniJ1939Signal(61446,566,"diff_lock_566",2,1,1.0,maxRaw=1,bitShift=4,bitMask=3),
        // J1939-71: ESC1, single-frame SERV and HTR.
        MiniJ1939Signal(61451,2927,"axle_angle",0,2,1.0/256,-125.0,maxRaw=64000),
        MiniJ1939Signal(61451,2928,"axle_location",2,1,1.0,maxRaw=238),
        MiniJ1939Signal(61451,2923,"axle_state",3,1,1.0,maxRaw=5,bitMask=15),
        MiniJ1939Signal(65216,911,"service_km_id",0,1,1.0),
        MiniJ1939Signal(65216,914,"service_km",1,2,5.0,-160635.0),
        MiniJ1939Signal(65216,912,"service_week_id",3,1,1.0),
        MiniJ1939Signal(65216,915,"service_week",4,1,1.0,-125.0),
        MiniJ1939Signal(65216,913,"service_hour_id",5,1,1.0),
        MiniJ1939Signal(65216,916,"service_hour",6,2,1.0,-32127.0),
        MiniJ1939Signal(65133,1687,"heater_coolant",0,1,1.0,-40.0),
        MiniJ1939Signal(65133,1688,"heater_air",1,1,1.0,-40.0),
        MiniJ1939Signal(65133,1689,"heater_power",2,1,0.4),
        MiniJ1939Signal(65133,1677,"heater_mode",3,1,1.0,maxRaw=3,bitMask=15),
        MiniJ1939Signal(65133,1676,"heater_pump",4,1,1.0,maxRaw=1,bitShift=0,bitMask=3),
        MiniJ1939Signal(65133,1678,"heater_vent",4,1,1.0,maxRaw=1,bitShift=2,bitMask=3),
        MiniJ1939Signal(65133,1679,"heater_engine",4,1,1.0,maxRaw=1,bitShift=4,bitMask=3),
        MiniJ1939Signal(65133,1680,"heater_cab",4,1,1.0,maxRaw=1,bitShift=6,bitMask=3),
        // J1939-71 VP and VDS, plus FMS v05 HVESS estimated range.
        MiniJ1939Signal(65267,584,"nav_lat",0,4,0.0000001,-210.0,maxRaw=3000000000L),
        MiniJ1939Signal(65267,585,"nav_lon",4,4,0.0000001,-210.0,maxRaw=3900000000L),
        MiniJ1939Signal(65256,165,"nav_course",0,2,1.0/128,maxRaw=46080),
        MiniJ1939Signal(65256,517,"nav_speed",2,2,1.0/256),
        MiniJ1939Signal(65256,583,"nav_pitch",4,2,1.0/128,-200.0),
        MiniJ1939Signal(65256,580,"nav_altitude",6,2,0.125,-2500.0),
        // VEP4 differs in SAE J1939-71 MAR2011 and Bus FMS v05 p.58.
        // Display only physical SOC, never saturate values above 100%.
        MiniJ1939Signal(64746,5464,"hv_soc_sae",0,2,0.0025,maxRaw=40000),
        MiniJ1939Signal(64695,5464,"hv_soc_bus",0,2,0.0025,maxRaw=40000),
        MiniJ1939Signal(61449,1811,"steering_turns",2,1,1.0,-32.0,maxRaw=61,bitMask=63),
        MiniJ1939Signal(61449,1812,"steering_absolute",2,1,1.0,maxRaw=1,bitShift=6,bitMask=3),
        MiniJ1939Signal(61449,1808,"yaw_rate",3,2,1.0/8192,-3.92),
        MiniJ1939Signal(61449,1809,"lat_acceleration",5,2,1.0/2048,-15.687),
        MiniJ1939Signal(61449,1810,"long_acceleration",7,1,0.1,-12.5),
        MiniJ1939Signal(64617,15268,"hv_range",0,2,0.25),
        // SAE J1939-71 MAR2011 PTO and VDC2. Report switch states only.
        MiniJ1939Signal(61449,1807,"steering_wheel_angle",0,2,1.0/1024,-31.374),
        MiniJ1939Signal(65264,90,"pto_oil",0,1,1.0,-40.0),
        MiniJ1939Signal(65264,186,"pto_speed",1,2,0.125),
        MiniJ1939Signal(65264,187,"pto_set_speed",3,2,0.125),
        MiniJ1939Signal(65264,980,"pto_enable",5,1,1.0,maxRaw=1,bitShift=0,bitMask=3),
        MiniJ1939Signal(65264,979,"pto_preset",5,1,1.0,maxRaw=1,bitShift=2,bitMask=3),
        MiniJ1939Signal(65264,978,"pto_variable",5,1,1.0,maxRaw=1,bitShift=4,bitMask=3),
        MiniJ1939Signal(65264,984,"pto_set",6,1,1.0,maxRaw=1,bitShift=0,bitMask=3),
        MiniJ1939Signal(65264,983,"pto_coast",6,1,1.0,maxRaw=1,bitShift=2,bitMask=3),
        MiniJ1939Signal(65264,982,"pto_resume",6,1,1.0,maxRaw=1,bitShift=4,bitMask=3),
        MiniJ1939Signal(65264,981,"pto_accelerate",6,1,1.0,maxRaw=1,bitShift=6,bitMask=3),
        // J1939-71 MAR2011 TIRE, ACC1 and FLI1. Pressure converted from kPa to bar.
        MiniJ1939Signal(65268,929,"tire_location",0,1,1.0,maxRaw=238),
        MiniJ1939Signal(65268,241,"tire_pressure",1,1,0.04),
        MiniJ1939Signal(65268,242,"tire_temperature",2,2,0.03125,-273.0),
        MiniJ1939Signal(65268,2586,"tire_loss",5,2,0.1),
        MiniJ1939Signal(65135,1588,"acc_set",2,1,1.0),
        MiniJ1939Signal(65135,1590,"acc_mode",3,1,1.0,maxRaw=6,bitMask=7),
        MiniJ1939Signal(65135,1589,"acc_gap",3,1,1.0,1.0,maxRaw=4,bitShift=3,bitMask=7),
        MiniJ1939Signal(65135,1591,"road_curvature",4,2,1.0/128,-250.0),
        MiniJ1939Signal(65135,1798,"acc_target",6,1,1.0,maxRaw=1,bitShift=0,bitMask=3),
        MiniJ1939Signal(65135,1797,"acc_shutdown",6,1,1.0,maxRaw=1,bitShift=2,bitMask=3),
        MiniJ1939Signal(65135,1796,"acc_alert",6,1,1.0,maxRaw=1,bitShift=4,bitMask=3),
        MiniJ1939Signal(65135,5022,"fcw",6,1,1.0,maxRaw=1,bitShift=6,bitMask=3),
        MiniJ1939Signal(65135,1586,"forward_speed",0,1,1.0),
        MiniJ1939Signal(65135,1587,"forward_distance",1,1,1.0),
        MiniJ1939Signal(61447,3565,"lane_left",0,1,1.0,maxRaw=1,bitShift=0,bitMask=3),
        MiniJ1939Signal(61447,3566,"lane_right",0,1,1.0,maxRaw=1,bitShift=2,bitMask=3),
        MiniJ1939Signal(61447,1701,"lane_risk_right",0,1,1.0,maxRaw=1,bitShift=4,bitMask=3),
        MiniJ1939Signal(61447,1700,"lane_risk_left",0,1,1.0,maxRaw=1,bitShift=6,bitMask=3),
        // J1939-71 MAR2011 LD (65088). Never use LC commands (65089) as lamp feedback.
        MiniJ1939Signal(65088,2404,"lamp_running",0,1,1.0,maxRaw=2,bitShift=0,bitMask=3),
        MiniJ1939Signal(65088,2350,"lamp_low",0,1,1.0,maxRaw=2,bitShift=4,bitMask=3),
        MiniJ1939Signal(65088,2348,"lamp_high",0,1,1.0,maxRaw=2,bitShift=6,bitMask=3),
        MiniJ1939Signal(65088,2388,"lamp_fog_front",1,1,1.0,maxRaw=2,bitShift=0,bitMask=3),
        MiniJ1939Signal(65088,2390,"lamp_fog_rear",4,1,1.0,maxRaw=2,bitShift=0,bitMask=3),
        MiniJ1939Signal(65088,2370,"lamp_right",1,1,1.0,maxRaw=2,bitShift=4,bitMask=3),
        MiniJ1939Signal(65088,2368,"lamp_left",1,1,1.0,maxRaw=2,bitShift=6,bitMask=3),
        MiniJ1939Signal(65088,2376,"lamp_stop_center",2,1,1.0,maxRaw=2,bitShift=2,bitMask=3),
        MiniJ1939Signal(65088,2374,"lamp_stop_right",2,1,1.0,maxRaw=2,bitShift=4,bitMask=3),
        MiniJ1939Signal(65088,2372,"lamp_stop_left",2,1,1.0,maxRaw=2,bitShift=6,bitMask=3),
        // SAE J1939-71 MAR2011 ASC1/3/4. ASC3 has rear left 1724 BEFORE rear right 1723.
        MiniJ1939Signal(65112,1725,"asc_pressure_fl",0,2,0.001),
        MiniJ1939Signal(65112,1726,"asc_pressure_fr",2,2,0.001),
        MiniJ1939Signal(65112,1727,"asc_pressure_rl",4,2,0.001),
        MiniJ1939Signal(65112,1728,"asc_pressure_rr",6,2,0.001),
        MiniJ1939Signal(65113,1721,"asc_level_fl",0,2,0.1,-3200.0),
        MiniJ1939Signal(65113,1722,"asc_level_fr",2,2,0.1,-3200.0),
        MiniJ1939Signal(65113,1724,"asc_level_rl",4,2,0.1,-3200.0),
        MiniJ1939Signal(65113,1723,"asc_level_rr",6,2,0.1,-3200.0),
        MiniJ1939Signal(65114,1738,"asc_below_front",1,1,1.0,maxRaw=1,bitShift=0,bitMask=3),
        MiniJ1939Signal(65114,1754,"asc_below_rear",1,1,1.0,maxRaw=1,bitShift=2,bitMask=3),
        MiniJ1939Signal(65114,1737,"asc_above_front",1,1,1.0,maxRaw=1,bitShift=4,bitMask=3),
        MiniJ1939Signal(65114,1736,"asc_above_rear",1,1,1.0,maxRaw=1,bitShift=6,bitMask=3),
        MiniJ1939Signal(65217,917,"vdhr_total",0,4,0.005),
        MiniJ1939Signal(65217,918,"vdhr_trip",4,4,0.005),
        MiniJ1939Signal(65269,170,"cab_temperature",1,2,0.03125,-273.0),
        // TCO1, FMS Standard v05 §1.1.8 (including both card fields); DDC-SVC-MAN-0054 §6.
        MiniJ1939Signal(65132,1623,"tacho_shaft",4,2,0.125),
        MiniJ1939Signal(65132,1624,"tacho_speed",6,2,1.0/256),
        MiniJ1939Signal(65132,1611,"tacho_motion",0,1,1.0,maxRaw=1,bitShift=6,bitMask=3),
        MiniJ1939Signal(65132,1614,"tacho_overspeed",1,1,1.0,maxRaw=1,bitShift=6,bitMask=3),
        MiniJ1939Signal(65132,1615,"tacho_card1",1,1,1.0,maxRaw=1,bitShift=4,bitMask=3),
        MiniJ1939Signal(65132,1616,"tacho_card2",2,1,1.0,maxRaw=1,bitShift=4,bitMask=3),
        MiniJ1939Signal(65132,1619,"tacho_reverse",3,1,1.0,maxRaw=1,bitShift=6,bitMask=3),
        MiniJ1939Signal(65132,1620,"tacho_analysis",3,1,1.0,maxRaw=1,bitShift=4,bitMask=3),
        // ERC1, Detroit Diesel DDEC VI 7SA827 (03/07), pp. 6-51–52; Eaton TRIG0930.
        MiniJ1939Signal(61440,520,"retarder_torque",1,1,1.0,-125.0),
        MiniJ1939Signal(61440,1716,"retarder_selection",6,1,0.4),
        MiniJ1939Signal(61440,571,"retarder_brake_assist",0,1,1.0,maxRaw=1,bitShift=4,bitMask=3),
        MiniJ1939Signal(61440,572,"retarder_shift_assist",0,1,1.0,maxRaw=1,bitShift=6,bitMask=3),
        // Additional standard fields: CANboat, DEIF and FMS cross-reference.
        MiniJ1939Signal(61444,512,"driver_torque_demand",1,1,1.0,-125.0),
        MiniJ1939Signal(65263,98,"engine_oil_level",2,1,0.4),
        MiniJ1939Signal(65276,96,"fuel_level_1",1,1,0.4),
        MiniJ1939Signal(65276,38,"fuel_level_2",6,1,0.4),
        MiniJ1939Signal(65266,184,"fuel_economy_instant",2,2,1.0/512),
        MiniJ1939Signal(65271,168,"battery_potential",4,2,0.05),
        MiniJ1939Signal(65269,171,"ambient_air_temp",3,2,0.03125,-273.0),
        MiniJ1939Signal(65253,247,"engine_total_hours",0,4,0.05),
        MiniJ1939Signal(65253,249,"engine_total_revolutions",4,4,1000.0),
        MiniJ1939Signal(65257,182,"engine_trip_fuel",0,4,0.5),
        MiniJ1939Signal(65257,250,"engine_total_fuel",4,4,0.5),
        MiniJ1939Signal(65248,244,"vehicle_trip_distance",0,4,0.125),
        MiniJ1939Signal(65248,245,"vehicle_total_distance",4,4,0.125),
        MiniJ1939Signal(65262,176,"turbo_oil_temp",4,2,0.03125,-273.0),
        MiniJ1939Signal(65262,52,"intercooler_temp",6,1,1.0,-40.0),
        MiniJ1939Signal(65262,1134,"intercooler_thermostat",7,1,0.4),
        MiniJ1939Signal(65272,127,"gearbox_oil_pressure",3,1,0.16),
        MiniJ1939Signal(65272,124,"gearbox_oil_level",1,1,0.4),
        MiniJ1939Signal(65272,126,"gearbox_filter_delta",2,1,0.02),
        MiniJ1939Signal(61444,190,"rpm",3,2,0.125),
        MiniJ1939Signal(61443,91,"pedal",1,1,0.4),
        MiniJ1939Signal(61443,92,"engine_load",2,1,1.0),
        MiniJ1939Signal(65243,157,"rail_actual",2,2,10.0/256),
        MiniJ1939Signal(65263,94,"fuel_delivery",0,1,0.04),
        MiniJ1939Signal(65263,100,"oil_pressure",3,1,0.04),
        MiniJ1939Signal(65276,95,"fuel_filter_delta",2,1,0.02),
        MiniJ1939Signal(65130,1381,"fuel_pump_intake_abs",1,1,0.02),
        MiniJ1939Signal(65130,1382,"fuel_filter_suction_delta",2,1,0.02),
        MiniJ1939Signal(65270,102,"boost_gauge",1,1,2.0),
        MiniJ1939Signal(65270,105,"manifold_temp",2,1,1.0,-40.0),
        MiniJ1939Signal(65270,107,"air_filter_delta",4,1,0.05),
        MiniJ1939Signal(65269,108,"barometric",0,1,0.5),
        MiniJ1939Signal(65262,110,"coolant",0,1,1.0,-40.0),
        MiniJ1939Signal(65262,174,"fuel_temp",1,1,1.0,-40.0),
        MiniJ1939Signal(65262,175,"oil_temp",2,2,0.03125,-273.0),
        MiniJ1939Signal(65271,158,"ecu_voltage",6,2,0.05),
        MiniJ1939Signal(65271,114,"net_battery_current",0,1,1.0,-125.0),
        MiniJ1939Signal(65271,115,"alternator_current",1,1,1.0),
        MiniJ1939Signal(65271,167,"charging_voltage",2,2,0.05),
        MiniJ1939Signal(65266,183,"fuel_rate",0,2,0.05),
        // FMS v05, PCS v2.1, Cattron DynaGen and DEIF reference tables.
        MiniJ1939Signal(61444,513,"engine_torque_percent",2,1,1.0,-125.0),
        MiniJ1939Signal(64976,3563,"manifold_abs",4,1,2.0),
        // SAE J1939-71 MAR2011 CCVS1. Input states, never transmit commands.
        MiniJ1939Signal(65265,69,"two_speed_axle",0,1,1.0,maxRaw=1,bitShift=0,bitMask=3),
        MiniJ1939Signal(65265,1633,"cc_pause",0,1,1.0,maxRaw=1,bitShift=4,bitMask=3),
        MiniJ1939Signal(65265,3807,"park_hold_request",0,1,1.0,maxRaw=1,bitShift=6,bitMask=3),
        MiniJ1939Signal(65265,596,"cc_enable",3,1,1.0,maxRaw=1,bitShift=2,bitMask=3),
        MiniJ1939Signal(65265,599,"cc_set",4,1,1.0,maxRaw=1,bitShift=0,bitMask=3),
        MiniJ1939Signal(65265,600,"cc_coast",4,1,1.0,maxRaw=1,bitShift=2,bitMask=3),
        MiniJ1939Signal(65265,601,"cc_resume",4,1,1.0,maxRaw=1,bitShift=4,bitMask=3),
        MiniJ1939Signal(65265,602,"cc_accel",4,1,1.0,maxRaw=1,bitShift=6,bitMask=3),
        MiniJ1939Signal(65265,86,"cc_set_speed",5,1,1.0,maxRaw=250,bitShift=0,bitMask=255),
        MiniJ1939Signal(65265,976,"pto_governor",6,1,1.0,maxRaw=19,bitShift=0,bitMask=31),
        MiniJ1939Signal(65265,527,"cc_state",6,1,1.0,maxRaw=6,bitShift=5,bitMask=7),
        MiniJ1939Signal(65265,968,"idle_inc",7,1,1.0,maxRaw=1,bitShift=0,bitMask=3),
        MiniJ1939Signal(65265,967,"idle_dec",7,1,1.0,maxRaw=1,bitShift=2,bitMask=3),
        MiniJ1939Signal(65265,966,"engine_test_switch",7,1,1.0,maxRaw=1,bitShift=4,bitMask=3),
        MiniJ1939Signal(65265,1237,"shutdown_override_switch",7,1,1.0,maxRaw=1,bitShift=6,bitMask=3),
        MiniJ1939Signal(65265,597,"brake_switch",3,1,1.0,maxRaw=1,bitShift=4,bitMask=3),
        MiniJ1939Signal(65265,598,"clutch_switch",3,1,1.0,maxRaw=1,bitShift=6,bitMask=3),
        MiniJ1939Signal(65265,595,"cruise_active",3,1,1.0,maxRaw=1,bitMask=3),
        MiniJ1939Signal(65265,70,"parking_brake",0,1,1.0,maxRaw=1,bitShift=2,bitMask=3),
        MiniJ1939Signal(65265,84,"vehicle_speed",1,2,1.0/256),
        MiniJ1939Signal(61441,521,"brake_pedal",1,1,0.4),
        // SAE J1939-71 MAR2011 EBC1 and ACTL. Lamp requests are distinct from ABS activity.
        MiniJ1939Signal(61441,561,"ebc1_561",0,1,1.0,0.0,maxRaw=1,bitShift=0,bitMask=3),
        MiniJ1939Signal(61441,562,"ebc1_562",0,1,1.0,0.0,maxRaw=1,bitShift=2,bitMask=3),
        MiniJ1939Signal(61441,563,"ebc1_563",0,1,1.0,0.0,maxRaw=1,bitShift=4,bitMask=3),
        MiniJ1939Signal(61441,1121,"ebc1_1121",0,1,1.0,0.0,maxRaw=1,bitShift=6,bitMask=3),
        MiniJ1939Signal(61441,575,"ebc1_575",2,1,1.0,0.0,maxRaw=1,bitShift=0,bitMask=3),
        MiniJ1939Signal(61441,576,"ebc1_576",2,1,1.0,0.0,maxRaw=1,bitShift=2,bitMask=3),
        MiniJ1939Signal(61441,577,"ebc1_577",2,1,1.0,0.0,maxRaw=1,bitShift=4,bitMask=3),
        MiniJ1939Signal(61441,1238,"ebc1_1238",2,1,1.0,0.0,maxRaw=1,bitShift=6,bitMask=3),
        MiniJ1939Signal(61441,972,"ebc1_972",3,1,1.0,0.0,maxRaw=1,bitShift=0,bitMask=3),
        MiniJ1939Signal(61441,971,"ebc1_971",3,1,1.0,0.0,maxRaw=1,bitShift=2,bitMask=3),
        MiniJ1939Signal(61441,970,"ebc1_970",3,1,1.0,0.0,maxRaw=1,bitShift=4,bitMask=3),
        MiniJ1939Signal(61441,969,"ebc1_969",3,1,1.0,0.0,maxRaw=1,bitShift=6,bitMask=3),
        MiniJ1939Signal(61441,1243,"ebc1_1243",5,1,1.0,0.0,maxRaw=1,bitShift=0,bitMask=3),
        MiniJ1939Signal(61441,1439,"ebc1_1439",5,1,1.0,0.0,maxRaw=1,bitShift=2,bitMask=3),
        MiniJ1939Signal(61441,1438,"ebc1_1438",5,1,1.0,0.0,maxRaw=1,bitShift=4,bitMask=3),
        MiniJ1939Signal(61441,1793,"ebc1_1793",5,1,1.0,0.0,maxRaw=1,bitShift=6,bitMask=3),
        MiniJ1939Signal(61441,2911,"ebc1_2911",7,1,1.0,0.0,maxRaw=1,bitShift=2,bitMask=3),
        MiniJ1939Signal(61441,1836,"ebc1_1836",7,1,1.0,0.0,maxRaw=1,bitShift=4,bitMask=3),
        MiniJ1939Signal(61441,1792,"ebc1_1792",7,1,1.0,0.0,maxRaw=1,bitShift=6,bitMask=3),
        MiniJ1939Signal(61441,973,"ebc1_973",4,1,0.4,0.0,maxRaw=250),
        MiniJ1939Signal(61441,1481,"ebc1_1481",6,1,1.0,0.0,maxRaw=253),
        MiniJ1939Signal(65192,1120,"bus_joint_angle",0,1,1.0,-125.0,maxRaw=250),
        MiniJ1939Signal(65198,1087,"brake_air1",2,1,0.08),
        MiniJ1939Signal(65198,1088,"brake_air2",3,1,0.08),
        MiniJ1939Signal(61442,161,"input_speed",5,2,0.125),
        MiniJ1939Signal(61442,191,"output_speed",1,2,0.125),
        MiniJ1939Signal(61442,522,"clutch_slip",3,1,0.4),
        MiniJ1939Signal(65272,177,"gearbox_temp",4,2,0.03125,-273.0),
        // ETC2, Eaton TRIG0930. Keep non-numeric modes (including raw 251) off the graph.
        MiniJ1939Signal(61445,524,"gear_selected",0,1,1.0,-125.0),
        MiniJ1939Signal(61445,523,"gear_current",3,1,1.0,-125.0),
        MiniJ1939Signal(61445,526,"gearbox_ratio",1,2,0.001),
        MiniJ1939Signal(65110,1761,"def_level",0,1,0.4),
        MiniJ1939Signal(65110,3031,"def_temp",1,1,1.0,-40.0),
        MiniJ1939Signal(64891,3719,"dpf_soot",0,1,1.0),
        MiniJ1939Signal(64891,3720,"dpf_ash",1,1,1.0),
        MiniJ1939Signal(64946,3251,"dpf_delta",4,2,0.1),
        MiniJ1939Signal(64830,4360,"scr_in_temp",0,2,0.03125,-273.0),
        MiniJ1939Signal(64830,4363,"scr_out_temp",3,2,0.03125,-273.0),
        MiniJ1939Signal(61454,3216,"at1_nox_in",0,2,0.05,-200.0,noxReady=true),
        MiniJ1939Signal(61455,3226,"at1_nox_out",0,2,0.05,-200.0,noxReady=true)
    ) + doors + stroke + lining + relative + scrDosing + restraints + cabControls + auxiliary
    private val byPgn=signals.groupBy{it.pgn}
    // Caller must establish the correct physical bus and ECU source first.
    // No implicit assumption that SA 0 identifies the selected engine.
    fun decode(id:Int,extended:Boolean,payload:ByteArray,expectedSource:Int):MiniJ1939Observation?{
        if(!extended || id !in 0..0x1FFFFFFF || payload.size!=8 || expectedSource !in 0..253)return null
        val source=id and 255
        if(source!=expectedSource)return null
        val pf=(id ushr 16) and 255
        val group=(id ushr 8) and 0x3FFFF
        val destination=if(pf<240) group and 255 else null
        val pgn=if(destination==null) group else group and 0x3FF00
        if(destination!=null && (destination==254 || (pgn!=42240 && pgn!=42496 && pgn!=42752)))return null
        val fields=byPgn[pgn]?:return null
        val values=fields.associate{f->
            var raw=0L
            for(i in 0 until f.length)raw=raw or ((payload[f.offset+i].toLong() and 255L) shl (8*i))
            raw=(raw ushr f.bitShift) and f.bitMask
            // Conservative NOx display: power, temperature and stable reading must be
            // affirmative; heater and NOx preliminary FMI must report no failure.
            val ready=!f.noxReady || ((payload[4].toInt() and 0x3F)==0x15 &&
                (payload[5].toInt() and 31)==31 && (payload[6].toInt() and 31)==31)
            val validPosition=(f.spn!=929 && f.spn!=2928 && f.spn!=927) || (raw and 15L)!=15L
            val target=f.spn!=1587 || (payload[0].toInt() and 255)!=255
            val validCoordinate = when (f.spn) {
                584 -> raw >= 1200000000L
                585 -> raw >= 300000000L
                else -> true
            }
            val validScr=when(f.spn){
                4332,4349,4385,4402 -> raw!=4L && raw !in 11L..13L
                else -> true
            }
            val validSwitch=when(f.spn){
                2872 -> raw<=3L || raw==8L || raw==14L
                2873 -> raw<=4L || raw==14L
                2876 -> raw<=2L || raw==14L
                else -> true
            }
            val validMode=validSwitch && (f.spn!=4963 || raw!=5L) && validScr && (f.spn!=1675 || raw !in 9L..11L) && (pgn!=64881 || raw !in 4L..5L)
            f.channel to if(validMode && validCoordinate && raw<=f.maxRaw && ready && validPosition && target)raw*f.scale+f.bias else null
        }
        // SAE J1939-71 (MAR2011), EEC1, SPN 4154. Keep SPN 513 independent.
        val fraction = if (pgn == 61444) ((payload[0].toInt() and 255) ushr 4)
            .takeIf { it < 8 }?.times(0.125) else null
        return MiniJ1939Observation(source,pgn,values,fraction,destination)
    }
}
internal data class MiniJ1939ImportedRow(val timeMs:Long,val observation:MiniJ1939Observation)
internal data class MiniJ1939Import(val rows:List<MiniJ1939ImportedRow>,val skipped:Int,val error:String?=null)
internal object MiniJ1939ParameterImport {
    // Same normalized one-bus text format as the existing DTC capture review.
    // Entire malformed input is rejected, not silently turned into valid data.
    fun parse(input:String,source:Int):MiniJ1939Import{
        fun bad(reason:String)=MiniJ1939Import(emptyList(),0,reason)
        if(source !in 0..253)return bad("Неверный источник")
        val frames=when(val parsed=TruckCanCapture.parse(input)){
            is TruckCanCapture.Parsed.Invalid -> return bad(parsed.reason)
            is TruckCanCapture.Parsed.Valid -> parsed.frames
        }
        var skipped=0
        val rows=mutableListOf<MiniJ1939ImportedRow>()
        for(frame in frames){
            val reading=MiniJ1939Parameters.decode(frame.id,true,frame.payload,source)
            if(reading==null)skipped++ else rows.add(MiniJ1939ImportedRow(frame.timestamp,reading))
        }
        return MiniJ1939Import(rows.toList(),skipped)
    }
}
