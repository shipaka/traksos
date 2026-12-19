package ru.traksos.minidiagnostic

import java.security.MessageDigest
import java.math.BigDecimal

internal class ArchiveSignals private constructor(val groups:Map<Int,List<Field>>) {
    data class Field(val pgn:Int,val spn:Int,val name:String,val offset:Int,val width:Int,
        val scale:BigDecimal,val bias:BigDecimal,val unit:String,val maximum:Long){
        val label get()="PGN $pgn · SPN $spn · $name"
        fun value(b:ByteArray):String?{
            if(offset+width>b.size)return null
            var raw=0L
            for(i in 0 until width)raw=raw or ((b[offset+i].toLong() and 255L) shl (8*i))
            if(raw>maximum)return "недоступно"
            if(spn in setOf(3216,3226) && (b.size<8 || (b[4].toInt() and 63)!=21 ||
                (b[5].toInt() and 31)!=31 || (b[6].toInt() and 31)!=31))return "NOx · готовность не подтверждена"
            return (BigDecimal.valueOf(raw)*scale+bias).stripTrailingZeros().toPlainString()+" "+unit
        }
    }
    companion object {
        private val units=mapOf("Celsius" to "°C","KiloPascal" to "кПа","Percentage" to "%","RPM" to "об/мин",
            "Hour" to "ч","Volt" to "В","Ampere" to "А","KiloMetrePerHour" to "км/ч","Litre" to "л","None" to "",
            "PartsPerMillion" to "ppm","MegaPascal" to "МПа","Ohm" to "Ом","KiloMetre" to "км","Second" to "с")
        fun load(bytes:ByteArray):ArchiveSignals{
            require(bytes.size==134814 || bytes.size==136628)
            val digest=MessageDigest.getInstance("SHA-256").digest(bytes).joinToString(""){(it.toInt() and 255).toString(16).padStart(2,'0')}
            require(digest=="4d7d22797bde5e2e731bebfcc5de877cc44e75b9a561bf524dc0c047528f812d" || digest=="0b25ad5144c76010197cb94d9fb312e1739645f0eba2e99fa21889aed8c92762")
            val fields=String(bytes,Charsets.UTF_8).lineSequence().drop(1).filter{it.isNotBlank()}.map{line->
                val p=line.split(';',limit=10)
                val title=p[9].substringBeforeLast(';').substringBeforeLast(';').trim('"').ifBlank{"Название неизвестно"}
                Field(p[0].toInt(),p[1].toInt(),p[2]+" · "+title,p[3].toInt()-1,p[4].toInt(),
                    p[5].toBigDecimal(),p[6].toBigDecimal(),units[p[7]]?:p[7],p[8].toLong())
            }.toList()
            require(fields.size==1384)
            return ArchiveSignals(fields.groupBy{it.pgn})
        }
        private val request=Regex("""\*608V00_([0-9A-F]{2})_([0-9A-F]{2})\r""")
        private fun bytes(s:String):ByteArray?{
            val parts=s.split(' ')
            if(parts.size>4096 || parts.any{it.length!=2 || it.toIntOrNull(16) !in 0..255})return null
            return ByteArray(parts.size){parts[it].toInt(16).toByte()}
        }
        fun segments(raw:String):Map<Int,ByteArray>{
                val parts=raw.split('&')
                if(parts.size>64)return emptyMap()
                val replies=linkedMapOf<Int,ByteArray>()
                for(part in parts){
                    if(part.trim()=="#")continue
                    val v=bytes(part.trim().removeSuffix("#").trim().replace(Regex(" +")," "))?:return emptyMap()
                    if(v.size!=9)return emptyMap()
                    val sa=v[0].toInt() and 255
                    if(sa>253 || sa in replies)return emptyMap()
                    replies[sa]=v.copyOfRange(1,9)
                }
                return replies
        }
        fun replay(log:String,accept:(Int,Int,ByteArray)->Unit){
            if(!log.lineSequence().firstOrNull().orEmpty().endsWith(" MODE=j1939pilot"))return
            var sources=emptySet<Int>()
            var pgn:Int?=null
            var sent=false
            var collector=CdpJ1939RawReply()
            fun flush(){
                val key=pgn?:return
                val raw=collector.logical()?:return
                if(!sent)return
                if(key==0xFECA){
                    val dm1=CdpJ1939Envelope.parseLogical(raw) as? CdpJ1939Reply.Data ?:return
                    sources=dm1.ecus.map{it.source}.toSet()
                    return
                }
                if(sources.isEmpty() || key==0xFECB)return
                val replies=segments(raw)
                for((sa,data) in replies)if(sa in sources)accept(key,sa,data)
            }
            for(line in log.lineSequence()){
                val f=line.split(" ",limit=3)
                if(f.size<3)continue
                when(f[1]){
                    "TX_ATTEMPT"->{
                        flush()
                        collector=CdpJ1939RawReply()
                        sent=false
                        val cmd=bytes(f[2])?.toString(Charsets.US_ASCII).orEmpty()
                        val m=request.matchEntire(cmd)
                        pgn=m?.let{(it.groupValues[1]+it.groupValues[2]).toInt(16)}
                        if(pgn==null || pgn==0xFECA)sources=emptySet()
                    }
                    "EVENT"->if(f[2]=="TX_OK")sent=true else if(f[2].startsWith("J1939_ROUTE_")){flush();pgn=null;sources=emptySet()}
                    "RX"->if(sent){val chunk=bytes(f[2]);if(chunk==null)pgn=null else collector.feed(chunk)}else pgn=null
                    "END"->{flush();return}
                }
            }
            flush()
        }
    }
    fun readings(pgn:Int,data:ByteArray):List<String>{
        val fields=groups[pgn]?:return emptyList()
        return fields.mapNotNull{f->f.value(data)?.let{f.label+"\n"+it}}
    }
}