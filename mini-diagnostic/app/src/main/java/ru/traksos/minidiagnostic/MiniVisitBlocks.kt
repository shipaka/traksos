package ru.traksos.minidiagnostic

import java.io.File
import java.io.OutputStream

/** Index of validated observations. Never inspect raw frames, VIN, component
 * names or arbitrary vehicle labels. Never join separate sessions by SA. */
internal object MiniVisitBlocks {
    const val header="attempt,vehicle,session_result,channel,sa_hex,role,list,state,count,obd,spn,fmi,oc"
    private val dtc=Regex("[PCBU][0-3][0-9A-F]{3}")
    private val end=Regex("[0-9]+ END .*")
    private val event=Regex("""[0-9]+ EVENT (.+)""")
    private const val chunk=7
    private const val prefix="J1939_SNAPSHOT_V1 DTC "
    private const val missing="NOT_RECORDED"

    /** Only the two decoded OBD lists for a field search. No new requests.
     * Batches stay below the journal's 64-character EVENT limit. */
    fun record(mode:Int,codes:List<String>,emit:(String)->Unit){
        require(mode==3 || mode==7)
        require(codes.size<=255 && codes.all{dtc.matches(it) && it!="P0000"})
        codes.chunked(chunk).forEachIndexed{i,page->
            emit("FIELD_LIST_"+mode+"_"+i+"_"+page.joinToString("_"))
        }
    }

    private fun obd(attempt:List<String>,tags:List<String>,key:String):List<String>{
        val channel=attempt[4]
        if(channel.isEmpty() || tags.count{it=="OBD614_PID00_OK"}!=1)return emptyList()
        val out=mutableListOf<String>()
        for(mode in listOf(3,7)){
            val head=key+",ISO_"+channel.replace('-','_')+",,ENGINE,"+if(mode==3)"STORED," else "PENDING,"
            val count=attempt[if(mode==3)6 else 7].toIntOrNull()?.takeIf{it in 0..255}
            val pages=tags.filter{it.startsWith("FIELD_LIST_"+mode+"_")}
            if(count==null){
                out.add(head+missing+",,,,,")
                continue
            }
            if(pages.isEmpty() && count>0){
                out.add(head+"COUNT_ONLY,"+count+",,,,")
                continue
            }
            if(pages.size!=(count+chunk-1)/chunk)return emptyList()
            val found=mutableListOf<String>()
            for((i,page) in pages.withIndex()){
                val marker="FIELD_LIST_"+mode+"_"+i+"_"
                if(!page.startsWith(marker) || page.length>64)return emptyList()
                val part=page.removePrefix(marker).split('_')
                if(part.size!=minOf(chunk,count-i*chunk) || part.any{!dtc.matches(it) || it=="P0000"})return emptyList()
                found.addAll(part)
            }
            val state=if(attempt[3]!="SPP_CONNECTED")"UNCONFIRMED" else if(count==0)"ZERO" else "OBSERVED"
            if(count==0)out.add(head+state+if(state=="ZERO")",0,,,," else ",,,,,")
            for(code in found)out.add(head+state+","+count+","+code+",,,")
        }
        return out
    }

    private data class Source(val state:String,val count:Int,val codes:List<String>)
    private data class Group(val status:String,val byAddress:Map<Int,Source>)
    private fun group(parts:List<List<String>>):Group?{
        if(parts.isEmpty())return Group(missing,emptyMap())
        // Summary has 5 capture groups, source pages have 8.
        if(parts.first().size!=6 || parts.drop(1).any{it.size!=9})return null
        val s=parts.first()
        if(s[3]!="DATA")return if(parts.size==1)Group(s[3],emptyMap()) else null
        val sources=parts.drop(1).groupBy{it[3].toInt()}
        if(sources.size!=s[4].toInt())return null
        val answers=linkedMapOf<Int,Source>()
        for((sa,pages) in sources){
            val first=pages.first()
            val count=first[5].toInt()
            val codes=mutableListOf<String>()
            for((i,p) in pages.withIndex()){
                if(p.subList(4,7)!=first.subList(4,7))return null
                if(p[8].isEmpty()){
                    if(i!=0 || pages.size!=1)return null
                }else if(p[8].toInt()!=codes.size)return null
                if(p[7]!="-")codes.addAll(p[7].split(','))
            }
            // Legacy previews and missing pages must not imply a full list.
            val complete=codes.size==count && first[4]=="COMPLETE" && s[5].toInt()==0
            answers[sa]=Source(if(complete)"OBSERVED" else "PARTIAL",count,codes)
        }
        return Group(if(s[5].toInt()==0)"NO_REPLY" else "PARTIAL",answers)
    }

    private fun network(attempt:List<String>,tags:List<String>,key:String):List<String>{
        val route=MiniFieldNetwork.route.name
        if(tags.filter{it.startsWith("J1939_ROUTE_")}!=listOf("J1939_ROUTE_"+route))return emptyList()
        val closed=tags.filter{it.startsWith("J1939_RESULT_"+route+"_CLOSE_")}==listOf("J1939_RESULT_"+route+"_CLOSE_OK") &&
            tags.none{it.startsWith("J1939_FAILURE_"+route+"_")}
        val parts=tags.filter{it.startsWith(prefix)}.map{
            val p=J1939DtcSnapshotLog.validatedParts(it.removePrefix("J1939_SNAPSHOT_V1 ")) ?: return emptyList()
            if(p[1]!=route)return emptyList()
            p
        }
        if(parts.isEmpty())return emptyList()
        val groups=linkedMapOf<String,Group>()
        for(read in listOf("DM1","DM2")){
            groups[read]=group(parts.filter{it[2]==read}) ?: return emptyList()
        }
        val addresses=groups.values.flatMap{it.byAddress.keys}.distinct().sorted()
        val result=mutableListOf<String>()
        for((read,g) in groups){
            if(addresses.isEmpty())result.add(key+","+route+",,,"+read+","+g.status+",,,,,")
            for(sa in addresses){
                val hex=sa.toString(16).uppercase().padStart(2,'0')
                val head=key+","+route+","+hex+","+miniScanSystem(sa).name+","+read+","
                val row=g.byAddress[sa]
                if(row==null){
                    result.add(head+g.status+",,,,,")
                    continue
                }
                val state=when {
                    row.state=="PARTIAL" -> "PARTIAL"
                    !closed || attempt[3]!="SPP_CONNECTED" -> "UNCONFIRMED"
                    row.count==0 -> "ZERO"
                    else -> row.state
                }
                val line=head+state+","+(if(row.count==0 && state!="ZERO")"" else row.count.toString())
                if(row.codes.isEmpty())result.add(line+",,,,")
                for(item in row.codes){
                    val (spn,fmi,oc)=item.split('/')
                    result.add(line+",,"+spn+","+fmi+","+oc.takeUnless{it=="-"}.orEmpty())
                }
            }
        }
        return result
    }

    fun rows(lines:List<String>):List<String>{
        if(lines.count{end.matches(it)}!=1)return emptyList()
        val a=MiniFieldVisit.row(lines)?.split(',') ?: return emptyList()
        val tags=lines.mapNotNull{event.matchEntire(it)?.groupValues?.get(1)}
        val key=listOf(a[0],a[1],a[3]).joinToString(",")
        return when(a[2]){
            "obdCan" -> obd(a,tags,key)
            "j1939pilot" -> network(a,tags,key)
            else -> emptyList()
        }
    }

    fun write(out:OutputStream,files:List<File>){
        fun line(row:String){out.write((row+"\n").toByteArray(Charsets.UTF_8))}
        line(header)
        for(file in files)rows(MiniFieldVisit.readSession(file)).forEach{line(it)}
    }
}
