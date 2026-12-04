package ru.traksos.minidiagnostic

// Standard classic J1939 broadcast decoding, not a CDP+ wire parser.
// Source/scale cross-check: CANboat J1939 PGN reference; Vector ET1;
// AJMyers1991 broadcast reference; SAE J1939-71 for pressure semantics.
// Reserved/error/not available codes are never interpreted as measurements.
internal data class MiniJ1939Signal(val pgn:Int,val spn:Int,val channel:String,
    val offset:Int,val length:Int,val scale:Double,val bias:Double=0.0,val maxRaw:Int=if(length==1)250 else 64255)
internal data class MiniJ1939Observation(val source:Int,val pgn:Int,val values:Map<String,Double?>)
internal object MiniJ1939Parameters {
    val signals=listOf(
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
        MiniJ1939Signal(65266,183,"fuel_rate",0,2,0.05)
    )
    private val byPgn=signals.groupBy{it.pgn}
    // Caller must establish the correct physical bus and ECU source first.
    // No implicit assumption that SA 0 identifies the selected engine.
    fun decode(id:Int,extended:Boolean,payload:ByteArray,expectedSource:Int):MiniJ1939Observation?{
        if(!extended || id !in 0..0x1FFFFFFF || payload.size!=8 || expectedSource !in 0..253)return null
        val source=id and 255
        if(source!=expectedSource)return null
        val pf=(id ushr 16) and 255
        if(pf<240)return null
        val pgn=(id ushr 8) and 0x3FFFF
        val fields=byPgn[pgn]?:return null
        val values=fields.associate{f->
            var raw=0
            for(i in 0 until f.length)raw=raw or ((payload[f.offset+i].toInt() and 255) shl (8*i))
            f.channel to if(raw<=f.maxRaw)raw*f.scale+f.bias else null
        }
        return MiniJ1939Observation(source,pgn,values)
    }
}
internal data class MiniJ1939ImportedRow(val timeMs:Long,val observation:MiniJ1939Observation)
internal data class MiniJ1939Import(val rows:List<MiniJ1939ImportedRow>,val skipped:Int,val error:String?=null)
internal object MiniJ1939ParameterImport {
    // Same normalized one-bus text format as the existing DTC capture review.
    // Entire malformed input is rejected, not silently turned into valid data.
    fun parse(input:String,source:Int):MiniJ1939Import{
        fun bad(reason:String)=MiniJ1939Import(emptyList(),0,reason)
        if(source !in 0..253 || input.length>16384)return bad("Неверный источник или размер")
        val lines=input.lineSequence().map{it.trim()}.filter{it.isNotEmpty()}.toList()
        if(lines.size !in 1..512)return bad("Нужно от 1 до 512 кадров")
        var previous=-1L
        var skipped=0
        val rows=mutableListOf<MiniJ1939ImportedRow>()
        for((i,line) in lines.withIndex()){
            val t=line.split(Regex("\\s+"))
            fun invalid()=bad("Некорректная строка "+(i+1))
            if(t.size !in 3..10)return invalid()
            val time=t[0].takeIf{it.matches(Regex("[0-9]{1,15}"))}?.toLongOrNull()?:return invalid()
            if(time<previous)return invalid()
            previous=time
            val id=t[1].takeIf{it.matches(Regex("[0-9A-Fa-f]{8}"))}?.toIntOrNull(16)
                ?.takeIf{it in 0..0x1FFFFFFF}?:return invalid()
            if(t.drop(2).any{!it.matches(Regex("[0-9A-Fa-f]{2}"))})return invalid()
            val bytes=t.drop(2).map{it.toInt(16).toByte()}.toByteArray()
            val reading=MiniJ1939Parameters.decode(id,true,bytes,source)
            if(reading==null)skipped++ else rows.add(MiniJ1939ImportedRow(time,reading))
        }
        return MiniJ1939Import(rows.toList(),skipped)
    }
}
