package ru.traksos.minidiagnostic

import java.io.InputStream

internal object BrandLogReader {
    private val sampleHeader="target;selector;tx;clock_tx;rx;clock_rx;raw_hex;redacted"
    private val can=Regex("""(?:\([0-9.]+\)\s+)?(?:[\w.-]+\s+)?([0-9a-fA-F]{8})#([0-9a-fA-F]{16})""")
    private val id=BrandParameterCalc.examples.keys.associateBy {
        val label=it.substringBefore(" · ")
        (if(label.startsWith("EMS")) "" else label.substringAfterLast(" ")) + it.substringAfter(" · ")
    }
    fun read(input: InputStream): List<String> {
        val bytes=ByteArray(4194305)
        var size=0
        while(size<bytes.size){
            val n=input.read(bytes,size,bytes.size-size)
            if(n<0) break
            require(n>0)
            size+=n
        }
        require(size<bytes.size){"Файл больше 4 МиБ"}
        val lines=String(bytes,0,size,Charsets.UTF_8).removePrefix("\uFEFF").lineSequence()
        val csv=lines.firstOrNull()==sampleHeader
        val rows=linkedMapOf<Pair<String,String>,Int>()
        var total=0
        var hits=0
        var hidden=0
        for(line in lines.drop(if(csv) 1 else 0)){
            if(line.isBlank()) continue
            total++
            if(line.length>512) continue
            val lookup:String
            val hex:String
            if(csv){
                val f=line.split(';')
                if(f.size!=8) continue
                if(f[7]!="0"){hidden++;continue}
                val q=f[1].uppercase()
                if(q!="21_03" && !q.matches(Regex("22_1D_0[1-4]"))) continue
                if(f[0].uppercase() !in listOf("A4","A8","89")) continue
                lookup=f[0].uppercase()+q.removePrefix("22_").replace("_","")
                hex=f[6].replace(" ","").uppercase()
            }else{
                val m=can.matchEntire(line.trim()) ?: continue
                lookup=m.groupValues[1].uppercase()
                hex=m.groupValues[2].uppercase()
            }
            val key=id[lookup] ?: continue
            if(hex.length!=BrandParameterCalc.examples.getValue(key).split(" ").size*2 ||
                !hex.matches(Regex("[0-9A-F]+"))) continue
            val pair=key to hex
            hits++
            if(pair in rows || rows.size<500) rows[pair]=(rows[pair] ?: 0)+1
        }
        val omitted=hits-rows.values.sum()
        return listOf((if(csv) "Actros MP3" else "Scania · candump")+
            " · совпало $hits из $total · скрыто $hidden · вне списка $omitted")+
            rows.map { (pair,count) ->
                val (key,hex)=pair
                "$key × $count\n"+hex.chunked(2).joinToString(" ")+"\n"+BrandParameterCalc.decode(key,hex)
            }
    }
}
