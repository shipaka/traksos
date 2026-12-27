package ru.traksos.minidiagnostic

import kotlin.math.sin

// Generated values for unit tests only.
internal object MiniParameterDemo {
    fun values(channels:List<MiniChannel>,elapsedMs:Long):Map<String,Double?> {
        val t=elapsedMs/1000.0
        val wave=sin(t/6.0)
        return channels.associate{c->
            val v=when(c.id){
                "rail_target" -> 850+330*wave
                "rail_actual" -> 845+320*sin((t-0.8)/6.0)
                "fuel_before_filter" -> 5.2+0.35*wave
                "fuel_after_filter" -> 4.9+0.3*wave
                "fuel_supply" -> 4.7+0.25*wave
                "boost_target" -> 165+45*wave
                "boost_actual" -> 162+43*sin((t-1.0)/6.0)
                "rpm" -> 1200+350*wave
                "air_target" -> 210+70*wave
                "air_actual" -> 208+65*sin((t-0.5)/6.0)
                "barometric" -> 101.2
                "fuel_temp" -> 42+2*wave
                "intake_temp" -> 25+wave
                "charge_temp" -> 40+6*wave
                "retarder_torque" -> -30.0+15.0*wave
                "gear_selected", "gear_current" -> 5.0
                "lock_location","start_mode" -> 0.0
                "axle_angle" -> 5.0*wave
                "axle_state","heater_mode" -> 1.0
                "axle_location" -> 16.0
                "service_hour_id","service_week_id","service_km_id" -> 0.0
                "nav_lat" -> 0.001*wave
                "nav_lon" -> 0.001*wave
                "nav_pitch" -> 2*wave
                "steering_wheel_angle" -> 0.3*wave
                "pto_speed" -> 995.0+5.0*wave
                "pto_set_speed" -> 1000.0
                "tire_location" -> 0.0
                "tire_loss" -> 0.0
                "tire_temperature" -> 28.0+wave
                "gearbox_ratio" -> 3.2+0.1*wave
                "manifold_abs" -> 160+40*wave
                "def_temp" -> 20+2*wave
                "def_level" -> 65+wave
                "dpf_soot" -> 40+5*wave
                "dpf_ash" -> 15+wave
                else -> when {
                    c.id.startsWith("injector_") -> 0.6*sin(t/4+c.id.last().digitToInt())
                    c.id.startsWith("lamp_") -> if(wave>0)1.0 else 0.0
                    c.unit=="0/1" -> if(sin(t/5+c.id.length)>0)1.0 else 0.0
                    c.unit=="%" -> 45+20*sin(t/5+c.id.length)
                    c.unit=="°C" -> 75+3*wave
                    c.unit=="бар" -> 6+0.6*wave
                    c.unit=="В" -> 27+0.2*wave
                    c.unit=="об/мин" -> 900+200*wave
                    c.unit=="км/ч" -> 35+8*wave
                    c.unit=="мм" -> 250+4*wave
                    c.unit=="ppm" -> 75+20*wave
                    c.unit=="кПа" -> 10+2*wave
                    else -> 45+8*wave
                }
            }
            c.id to v
        }
    }
}
