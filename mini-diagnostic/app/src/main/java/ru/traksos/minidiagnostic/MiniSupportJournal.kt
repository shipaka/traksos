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
                "autocom-events.csv contains a shareable relative timeline without raw payloads or free-form detail. The entire ZIP is not anonymized.\n"+
                "Owner trace contains screen/context changes and named diagnostic/navigation actions with wall and monotonic time; not keyboard text or every tap; bounded to 512 KiB.\n"+
                "Raw wire export contains completed sessions; any currently open link is excluded without disconnecting it.\n"+
                "scania-dtc-redecoded.csv contains derived, scope-checked DTC text for completed local files, no raw identity or alias; activity is unknown. Original wire data is unchanged.\n"+
                "Reports, gaps and parameters reflect retained local records and their storage limits.\n")
            entry("autocom.txt"){wire.exportCompletedTo(zip)}
            text("autocom-statistics.csv",wire.statistics().csv())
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
            miniSupportParameterFiles(params.ecuFiles()).forEach{file->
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
