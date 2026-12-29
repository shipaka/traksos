package ru.traksos.minidiagnostic

import android.content.Context
import org.json.JSONObject
import java.io.File
import java.io.OutputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

// Local support archive. No credentials, account keys, phone numbers, Android IDs,
// location, or automatic uploads. Transport data may contain ECU identifiers.
internal fun miniSupportParameterFiles(files:List<File>):List<File> =
    files.take(MINI_PARAMETER_HISTORY_CAPACITY)

internal class MiniSupportJournal(private val context:Context) {
    private val trace=File(context.noBackupFilesDir,"mini-support-actions-v1.jsonl")
    companion object {
        private val lock=Any()
        private const val LIMIT=512*1024L
    }
    fun observe(state:Map<String,String>):Boolean=append(JSONObject().put("utcMs",System.currentTimeMillis())
        .put("elapsedMs",android.os.SystemClock.elapsedRealtime()).put("state",JSONObject(state)))
    fun action(code:String,wall:Long,elapsed:Long):Boolean {
        if(!code.matches(Regex("[A-Z0-9_]{1,80}")))return false
        return append(JSONObject().put("utcMs",wall).put("elapsedMs",elapsed).put("action",code))
    }
    private fun append(record:JSONObject):Boolean=synchronized(lock){
        runCatching {
            val row=record.toString()+"\n"
            val bytes=row.toByteArray(Charsets.UTF_8)
            check(bytes.size<=4096)
            if(trace.length()+bytes.size>LIMIT)return@synchronized false
            trace.appendBytes(bytes)
            true
        }.getOrDefault(false)
    }
    fun export(output:OutputStream,wire:AutocomLocalJournal,includeOwnerTrace:Boolean){
        // Revalidate the actual signed device grant at export, not a UI flag.
        if(includeOwnerTrace)check(MiniFounderGrant.enabled()&&MiniFounderGrant.active(context))
        ZipOutputStream(output).use{zip->
            fun entry(name:String,body:()->Unit){
                zip.putNextEntry(ZipEntry(name));body();zip.closeEntry()
            }
            fun text(name:String,value:String)=entry(name){zip.write(value.toByteArray(Charsets.UTF_8))}
            text("README.txt","TrakSOS Mini Diagnostic support export\nAPK versionCode: "+BuildConfig.VERSION_CODE+
                "\nLocal observations and offline imports only; not verified ECU readings.\n"+
                "Autocom RX/TX may contain identifiers; review before sharing. No account credentials or location exported.\n"+
                "vehicle-attempts.csv groups completed field sessions by automatic attempt ID. One attempt may span two sessions. Blank is unknown, not zero.\n"+
                "vehicle-blocks.csv links validated DM1/DM2 or OBD lists to field attempts. SA is hex. A role is inferred, not a component ID. Missing, partial and unconfirmed are not a clean result.\n"+
                "adapter-routes.csv lists observed attempts and replies only. Requested pairs and SAE J1962 standard pairs are not measured pins. S6_LIST counts records, not active faults. 64B_03 and 668_1 identify command patterns only. F191_PAYLOAD omits hardware data. UDS19_DTC and STATUS use hex. UDS19_SHAPE counts aligned records after a request, not confirmed ECU identity or validated faults.\n"+
                "autocom-events.csv contains a shareable relative timeline without raw payloads or free-form detail. The entire ZIP is not anonymized.\n"+
                "Owner trace contains screen/context changes and named diagnostic/navigation actions with wall and monotonic time; not keyboard text or every tap; bounded to 512 KiB.\n"+
                "Raw wire export contains completed sessions; any currently open link is excluded without disconnecting it.\n"+
                "scania-dtc-redecoded.csv contains derived, scope-checked DTC text for completed local files, no raw identity or alias; activity is unknown. Original wire data is unchanged.\n"+
                "Reports, gaps and parameters reflect retained local records and their storage limits.\n")
            entry("autocom.txt"){wire.exportCompletedTo(zip)}
            text("autocom-statistics.csv",wire.statistics().csv())
            entry("vehicle-attempts.csv"){MiniFieldVisit.write(zip,wire.readingFiles().asReversed())}
            entry("vehicle-blocks.csv"){MiniVisitBlocks.write(zip,wire.readingFiles().asReversed())}
            entry("adapter-routes.csv"){MiniRouteEvidence.write(zip,wire.readingFiles().asReversed())}
            entry("autocom-events.csv"){MiniSafeWireTimeline.write(zip,wire.readingFiles().asReversed())}
            entry("scania-dtc-redecoded.csv"){MiniScaniaHistoryExport.write(zip,wire.readingFiles().asReversed())}
            text("android-process-exits.csv",MiniProcessExitReport.collect(context))
            val reports=MiniReportStore(context).read()
            text("imported-reports.txt",reports.getOrNull()?.joinToString("\n\n"){r->
                listOf("utcMs="+r.createdAt,"vehicle="+r.vehicle.name,"route="+r.route.name,
                    "format="+r.format.name,"origin="+r.origin.name,"outcome="+r.outcome.name,
                    "truncated="+r.truncated).joinToString(" ")+"\n"+r.details.joinToString("\n")
            } ?: "READ_FAILED")
            text("unknown-responses.txt",MiniGapStore(context).read().exportText())
            val display=MiniDisplayGapStore(context).read()
            text("display-gaps.txt",display?.joinToString("\n"){it.toString()} ?: "READ_FAILED")
            val params=MiniParameterStore(File(context.noBackupFilesDir,"parameter-recordings-v1"))
            miniSupportParameterFiles(params.files()).forEach{file->
                entry("parameters/"+file.name){file.inputStream().use{it.copyTo(zip)}}
            }
            if(includeOwnerTrace)synchronized(lock){
                if(trace.isFile){
                    check(trace.length()<=LIMIT)
                    entry("owner-actions.jsonl"){trace.inputStream().use{it.copyTo(zip)}}
                }
            }
        }
    }
}

// Offline only. Never infer physical contacts from a protocol response.
internal object MiniRouteEvidence {
    // Passive only. No TX builder. SIM 2 does not inherit SIM 1 framing.
    private val k3=Regex("""\*64B_03_(?:81_(10|14|21|2D|38|9A|9C|A8|D0|FB)_F0|80_(1B|20|2C|31|98)_F0_01)_3E""")
    private val can668=Regex("""\*668_1_500_18DA([0-9A-F]{2})F2_18DAF2\1_000_18DA\1F2_02_3E_00_00_00_00_00_00_050_22_F1_91#""")
    private fun decimalBytes(rx:String):List<Int>? {
        if(!rx.startsWith("*"))return null
        return rx.drop(1).split(' ').map{word->
            val n=word.toIntOrNull() ?: return null
            if(n !in 0..255 || word!=n.toString())return null
            n
        }
    }
    private fun hexByte(n:Int)=n.toString(16).uppercase().padStart(2,'0')
    private val canTargets by lazy {
        MiniAutocomMatrix.rows.filter{it.make in setOf("Volvo","Renault Trucks") &&
            it.family=="68" && it.sim=="1" && it.speed==500 && it.state=="full" &&
            it.id.startsWith("18DAF2") && it.id.length==8}.map{it.id.takeLast(2)}.toSet()
    }
    private val pilot=Regex("""\*65B_(6E|3B|BC)_(250|500)""")
    private val s6=Regex("""\*66A_1_250_18DA([0-9A-F]{2})FA_18DAFA\1_000_0""")
    private val k=Regex("""\*(644|64B)_07_8[017]_([0-9A-F]{2})_F2(_[0-9A-F]{2})+""")
    private val wire=Regex("""\d+ (TX_ATTEMPT|RX) ((?:[0-9A-F]{2} )*[0-9A-F]{2})""")
    fun write(out:OutputStream,files:List<File>){
        out.write("session,command,requested_pair,kbps,address,observation,count,standard_pair\n".toByteArray())
        files.forEachIndexed { index,file ->
            file.useLines { lines -> scan(lines){ row ->
                out.write((""+(index+1)+","+row+","+(if(row.contains(",ISO15765_4_29BIT,") || row.contains(",ISO15765_4_11BIT,")) "6/14" else "")+"\n").toByteArray())
            } }
        }
    }
    fun scan(lines:Sequence<String>,emit:(String)->Unit){
        var route=""
        var pending=""
        var reply=""
        var scania=false
        var canReady=false
        var opened=false
        for(line in lines){
            if(line.startsWith("START ") || line.contains(" END ")){
                route="";pending="";reply="";opened=false;canReady=false
                scania=line.startsWith("START ") && line.endsWith(" MODE=scaniaS6")
                continue
            }
            val match=wire.matchEntire(line) ?: continue
            val data=match.groupValues[2].split(' ').joinToString(""){it.toInt(16).toChar().toString()}
            if(match.groupValues[1]=="TX_ATTEMPT"){
                reply=""
                pending=data.removeSuffix("\r")
                if(!data.endsWith("\r") || '\r' in pending) pending=""
                if((pending.startsWith("*608_") || pending=="*203") && opened) continue
                opened=false
                val p=pilot.matchEntire(pending)
                val a=s6.matchEntire(pending)
                val b=k.matchEntire(pending)
                val man=k3.matchEntire(pending)
                val target=can668.matchEntire(pending)?.groupValues?.get(1)
                val afterCan=canReady
                canReady=false
                if(afterCan && route.startsWith("668_1,") && pending=="*608_19_02_FF"){
                    emit(route+",UDS19_ATTEMPT,")
                    continue
                }
                route=when {
                    p!=null -> {
                        val pair=when(p.groupValues[1]){"6E"->"6/14";"3B"->"3/11";else->"11/12"}
                        "65B_"+p.groupValues[1]+","+pair+","+p.groupValues[2]+","
                    }
                    a!=null && scania -> "66A_1,unknown,250,"+a.groupValues[1]
                    man!=null -> "64B_03,3,,"+man.groupValues.drop(1).single{it.isNotEmpty()}
                    target!=null && target in canTargets -> "668_1,unknown,500,"+target
                    b!=null -> b.groupValues[1]+"_07,unknown,,"+b.groupValues[2]
                    scania && (pending.startsWith("*66A_1_500_18DA00FA_18DAFA00_") ||
                        pending.startsWith("*66A_1_500_1CDA00FA_1CDAFA00_")) -> "66A_1_500,unknown,500,00"
                    pending.startsWith("*66A_1_500_1CDA27FA_1CDAFA27_") -> "66A_1_500,unknown,500,27"
                    pending.startsWith("*66B_1_125_18CEC8F1_18CEF1C8_000_0A_") -> "66B_F1_000_0A,unknown,125,C8"
                    pending.startsWith("*66B_1_125_18CEC8F1_18CEF1C8_000_0B_") -> "66B_F1_000_0B,unknown,125,C8"
                    pending.startsWith("*66B_1_125_18CEC8F1_18CEF1C8_050_0B_") -> "66B_F1_050_0B,unknown,125,C8"
                    pending.startsWith("*66B_1_250_18CE0BF1_18CEF10B_") &&
                        pending.endsWith("_0H10L08#") -> "66B_F1_0H10L08,unknown,250,0B"
                    pending.startsWith("*667_0_500_24A_54A_64A_") -> "667_0,unknown,500,24A_54A_64A"
                    pending.startsWith("*667_0_500_7E0_5E8_7E8_") -> "667_0,unknown,500,7E0_5E8_7E8"
                    pending=="*619_07_80_28_F1_01_3E" -> "619_07,unknown,,28"
                    pending=="*61D_0A_80_0B_FF_01_3E" -> "61D_0A,unknown,,0B"
                    pending=="*652" -> "652,unknown,,"
                    pending.startsWith("*66B_1_125_18CEC8E8_18CEE8C8_") -> "66B_1_E8,unknown,125,C8"
                    pending=="*66C_6E_125_0_4F0_4F1" -> "66C_6E,6/14,125,4F0_4F1"
                    pending=="*652_9_8" -> "652_9_8,unknown,,"
                    else -> ""
                }
                if(route.isNotEmpty())emit(route+",TX_ATTEMPT,")
                continue
            }
            if(route.isEmpty() || pending.isEmpty()) continue
            reply+=data
            if(reply.length>4096){pending="";continue}
            if('\r' !in reply)continue
            val cmd=pending
            pending=""
            if(!reply.endsWith("\r") || reply.count{it=='\r'}!=1)continue
            val rx=reply.dropLast(1)
            when {
                route.startsWith("668_1,") && cmd.startsWith("*668_") && rx.startsWith("*98 241 145 ") -> {
                    val bytes=decimalBytes(rx)?.drop(3) ?: continue
                    if(bytes.size !in 1..1024 || bytes.all{it==0 || it==255 || it==32})continue
                    canReady=true
                    emit(route+",F191_PAYLOAD,"+bytes.size)
                }
                route.startsWith("668_1,") && cmd.startsWith("*668_") && rx=="*256" -> {
                    canReady=true
                    emit(route+",ADAPTER_256,")
                }
                route.startsWith("668_1,") && cmd=="*608_19_02_FF" && rx.startsWith("*89 2 ") -> {
                    val bytes=decimalBytes(rx) ?: continue
                    if(bytes.size<3 || (bytes.size-3)%4!=0)continue
                    val mask=bytes[2]
                    val records=bytes.drop(3).chunked(4)
                    if(mask!=0 && records.all{r->
                            r[3]!=0 && (r[3] and mask)==r[3] &&
                            !r.take(3).all{it==0} && !r.take(3).all{it==255}
                        }){
                        for(r in records){
                            val code=r.take(3).joinToString(""){hexByte(it)}
                            emit(route+",UDS19_DTC_"+code+"_STATUS_"+hexByte(r[3])+",")
                        }
                    }
                    emit(route+",UDS19_SHAPE,"+records.size)
                }
                route.startsWith("668_1,") && cmd=="*608_19_02_FF" && rx.startsWith("*127 25 ") -> {
                    val bytes=decimalBytes(rx) ?: continue
                    if(bytes.size==3)emit(route+",UDS19_NRC_"+hexByte(bytes[2])+",")
                }
                rx=="*1" -> emit(route+",ADAPTER_1,")
                rx=="*!" -> emit(route+",ADAPTER_BANG,")
                rx=="*255" -> emit(route+",NO_DATA_255,")
                cmd=="*652_9_8" -> MiniObdCan.protocol(rx)?.let{channel->
                    emit("652_9_8,unknown,"+channel.substringAfter('-')+",,ISO15765_4_"+channel.substringBefore('-')+"BIT,")
                }
                route.startsWith("66C_") && rx=="*2" -> emit(route+",ADAPTER_2,")
                (route.startsWith("66B_") || route.startsWith("66A_1_500,")) && rx=="*256" ->
                    emit(route+",ADAPTER_256,")
                route.startsWith("66A_1,") && cmd.startsWith("*66A") && rx=="*256" -> {
                    opened=true
                    emit(route+",ADAPTER_256,")
                }
                opened && cmd=="*608_17_FF_FF" && rx.startsWith("*87 ") -> {
                    val fields=rx.drop(1).split(' ')
                    val n=fields[1].toIntOrNull() ?: continue
                    if(n in 0..255 && fields.size==2+10*n &&
                        fields.all{(it.toIntOrNull() ?: -1) in 0..255})
                        emit(route+",S6_LIST,"+n)
                }
            }
        }
    }
}
