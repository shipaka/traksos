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
        val pairs=lines.firstOrNull()=="Запись;TX оригинала;RX оригинала;Адрес;Запрос;Данные HEX;U16 LE 1 (сырое);U16 LE 2 (сырое);В плане Mini;Эхо совпало"
        val csv=pairs || lines.firstOrNull()==sampleHeader
        val sourceRows=linkedMapOf<Pair<String,String>,String>()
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
            var origin=""
            if(pairs){
                val f=line.split(';')
                if(f.size!=10 || f[9]!="да" || f[0] !in listOf("A","B"))continue
                val tx=f[1].toIntOrNull() ?: continue
                val rx=f[2].toIntOrNull() ?: continue
                if(tx<=0 || rx<=tx)continue
                val q=f[4].uppercase()
                if(!q.matches(Regex("21_0[37]|22_1[DE]_[0-9A-F]{2}")))continue
                lookup=f[3].uppercase()+q.removePrefix("22_").replace("_","")
                hex=f[5].replace(" ","").uppercase()
                origin="Запись "+f[0]+" · TX "+tx+" → RX "+rx
            }else if(csv){
                val f=line.split(';')
                if(f.size!=8) continue
                if(f[7]!="0"){hidden++;continue}
                val q=f[1].uppercase()
                if(!q.matches(Regex("21_0[37]|22_1[DE]_[0-9A-F]{2}"))) continue
                if(f[0].uppercase() !in listOf("A4","A8","89","02","91")) continue
                lookup=f[0].uppercase()+q.removePrefix("22_").replace("_","")
                hex=f[6].replace(" ","").uppercase()
            }else{
                val m=can.matchEntire(line.trim()) ?: continue
                val full=m.groupValues[1].uppercase()
                val code=full.toLong(16)
                if(code>0x1FFFFFFFL)continue
                lookup=when(code and 0x03FFFFFFL){
                    0xFF8600L->"18FF8600"
                    0xFF8700L->"18FF8700"
                    0xFF8100L->"0CFF8100"
                    else->continue
                }
                if(full!=lookup)origin="CAN ID "+full
                hex=m.groupValues[2].uppercase()
            }
            val key=id[lookup] ?: continue
            if(hex.length!=BrandParameterCalc.examples.getValue(key).split(" ").size*2 ||
                !hex.matches(Regex("[0-9A-F]+"))) continue
            val pair=(if(pairs)origin.substringBefore(" ·") else origin)+"|"+key to hex
            hits++
            if(pair in rows || rows.size<500){ rows[pair]=(rows[pair] ?: 0)+1; if(pair !in sourceRows)sourceRows[pair]=origin }
        }
        val omitted=hits-rows.values.sum()
        return listOf((if(csv) "Actros MP3" else "Scania · candump")+
            " · совпало $hits из $total · скрыто $hidden · вне списка $omitted")+
            rows.map { (pair,count) ->
                val key=pair.first.substringAfter("|")
                val hex=pair.second
                val prefix=sourceRows[pair].orEmpty().let{if(it.isEmpty()) "" else "Первый пример · $it\n"}
                prefix+"$key × $count\n"+hex.chunked(2).joinToString(" ")+"\n"+BrandParameterCalc.decode(key,hex)
            }
    }
}
