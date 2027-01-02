package ru.traksos.minidiagnostic

import java.io.File
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.charset.CodingErrorAction
import java.io.FileOutputStream
import java.io.OutputStream
import java.util.UUID

// Private local diagnostics. No network, replay, adapter identity or ECU claims.
// Files are never silently rotated; export and explicit deletion free capacity.
internal class AutocomLocalJournal(private val directory:File) {
    companion object {
        const val MAX_SESSIONS=4000
        const val MAX_TOTAL_BYTES=128L*1024*1024
        const val MAX_EXPORT_BYTES=132*1024*1024
        const val MAX_BYTES=256*1024
        internal const val INCOMPLETE_EXPORT_ROW="INCOMPLETE_LOCAL_ROW"
        private val NAME=Regex("[0-9a-f-]{36}\\.log")
    }
    private var active:Session?=null
    private var operation:Session?=null
    private fun openNames() = listOfNotNull(active?.fileName, operation?.fileName)
    private fun files():List<File> {
        val entries=directory.listFiles()
        if(entries==null) {
            // Only a confirmed absent child of a readable parent is an empty
            // initial journal. An inaccessible or replaced path is not empty.
            val parent=directory.absoluteFile.parentFile ?: error("JOURNAL_DIRECTORY_UNAVAILABLE")
            val siblings=parent.list() ?: error("JOURNAL_DIRECTORY_UNAVAILABLE")
            check(!directory.exists() && directory.name !in siblings){"JOURNAL_DIRECTORY_UNAVAILABLE"}
            return emptyList()
        }
        val candidates=entries.filter{NAME.matches(it.name)}
        check(candidates.all{it.isFile}){"JOURNAL_ENTRY_UNAVAILABLE"}
        return candidates.sortedWith(compareBy<File>{it.lastModified()}.thenBy{it.name})
    }
    internal fun readingFiles():List<File> {
        val (list,current)=synchronized(this){files() to openNames()}
        return list.asReversed().filter{it.name !in current}
    }
    @Synchronized fun count()=files().size
    // Read exact bytes, with a bound even if a damaged file grows after length().
    private fun readBounded(file:File):ByteArray {
        check(file.length()<=MAX_BYTES){"JOURNAL_LIMIT"}
        val out=ByteArrayOutputStream()
        file.inputStream().use { input ->
            val buffer=ByteArray(8192)
            while(true) {
                val n=input.read(buffer)
                if(n<0)break
                check(out.size()+n<=MAX_BYTES){"JOURNAL_LIMIT"}
                out.write(buffer,0,n)
            }
        }
        return out.toByteArray()
    }
    private data class CachedRow(val length:Long,val modified:Long,val row:AutocomJournalRow?)
    private val statisticsLock=Any()
    private val statisticsCache=mutableMapOf<String,CachedRow>()
    // Cache only inactive, unchanged files. The active session is always reread.
    // The statistics lock is independent of the owner lock and never held by writes.
    fun statistics():AutocomJournalStats = synchronized(statisticsLock) {
        val snapshot=synchronized(this){files() to openNames()}
        val names=snapshot.first.mapTo(mutableSetOf()){it.name}
        statisticsCache.keys.retainAll(names)
        var bytes=0L
        val rows=snapshot.first.mapNotNull{file->
            val length=file.length()
            val modified=file.lastModified()
            bytes+=length
            val isActive=file.name in snapshot.second
            val cached=statisticsCache[file.name]
            if(!isActive && cached!=null && cached.length==length && cached.modified==modified){
                cached.row
            }else{
                val row=runCatching{
                    if(length !in 1L..MAX_BYTES.toLong())null
                    else {
                        val raw=readBounded(file)
                        if(raw.size.toLong()!=length || raw.lastOrNull()!=10.toByte()) null
                        else {
                            val text=Charsets.UTF_8.newDecoder()
                                .onMalformedInput(CodingErrorAction.REPORT)
                                .onUnmappableCharacter(CodingErrorAction.REPORT)
                                .decode(ByteBuffer.wrap(raw)).toString()
                            text.reader().buffered().use { reader ->
                                AutocomJournalStats.parse(reader.lineSequence(),isActive)
                            }
                        }
                    }
                }.getOrNull()
                if(!isActive && file.isFile && length==file.length() && modified==file.lastModified())
                    statisticsCache[file.name]=CachedRow(length,modified,row)
                else statisticsCache.remove(file.name)
                row
            }
        }
        AutocomJournalStats(rows.sortedBy{it.startedAt},snapshot.first.size,bytes,snapshot.first.size-rows.size)
    }
    @Synchronized fun begin(mode:String,wallTime:Long,monotonic:()->Long):Session {
        require(mode in setOf("link","identity","metadata","passive","j1939bench","j1939pilot","mp3snapshot","scaniaS6","knorrTebs","wabcoTebs","btBench","fieldRead","obdCan","addressedblocked"))
        check(active==null && operation==null){"SESSION_ACTIVE"}
        val session=createSession(mode,wallTime,monotonic)
        active=session
        return session
    }
    // One foreground link may have one diagnostic record alongside it.
    // The parent's identity must match. A previous/foreign link is never accepted.
    @Synchronized fun beginHeld(parent:Session,mode:String,wallTime:Long,monotonic:()->Long):Session {
        require(mode in setOf("fieldRead","obdCan","j1939pilot","mp3snapshot"))
        check(active===parent && parent.link && operation==null){"SESSION_ACTIVE"}
        return createSession(mode,wallTime,monotonic).also{operation=it}
    }
    private fun createSession(mode:String,wallTime:Long,monotonic:()->Long):Session {
        check(directory.isDirectory || directory.mkdirs()){"JOURNAL_DIRECTORY"}
        val existing=files()
        check(existing.size<MAX_SESSIONS){"JOURNAL_FULL"}
        check(existing.sumOf{it.length()}<=MAX_TOTAL_BYTES-MAX_BYTES*(1+openNames().size)){"JOURNAL_STORAGE_FULL"}
        val file=File(directory,UUID.randomUUID().toString()+".log")
        check(file.createNewFile()){"JOURNAL_CREATE"}
        val session=Session(file,monotonic)
        session.start(mode,wallTime)
        return session
    }

    @Synchronized fun trailerBlocked(label:String,reason:String,wallTime:Long,clock:()->Long):Boolean =
        createSession("addressedblocked",wallTime,clock).finish("NOT_ATTEMPTED",(if(label.startsWith("WABCO")) "WABCO_TEBS" else "KNORR_TEBS")+" $reason $label")

    // A held idle Bluetooth connection owns its own session. Record an
    // unsent attempt separately while reserving space for both sessions.
    @Synchronized fun autoReadBlocked(vehicle:MiniSelectedRead,reason:String,block:String?,
        wallTime:Long,monotonic:()->Long):Boolean {
        require(reason.matches(Regex("[A-Z0-9_]{1,48}")))
        val session=createSession("addressedblocked",wallTime,monotonic)
        val label=listOf(vehicle.make,vehicle.model,vehicle.year.toString(),block?:"ALL").joinToString(" / ")
        val count=MiniAutoRead.candidates(vehicle.make)
        val scope=vehicle.system?.let { " SYSTEM="+it.name }.orEmpty()
        return session.finish("NOT_ATTEMPTED","$reason HD_CLUES=$count $label$scope")
    }
    /** Records a selection that was not sent to the adapter. No local vehicle alias is needed. */
    @Synchronized fun recordUnsupportedSelection(
        make: String, family: String, year: Int, system: String, wallTime: Long, monotonic: () -> Long
    ): Boolean {
        // This is a local rejection, not a transport session. A held Bluetooth
        // link may already own active; reserve capacity for both and do not
        // replace or close the active session merely to record an unsent request.
        val session = createSession("addressedblocked", wallTime, monotonic)
        val context = "${make.take(64)} / ${family.take(96)} / $year / ${system.take(48)}"
        return try { session.finish("NOT_ATTEMPTED", "NO_CONFIRMED_ADDRESSED_PROFILE $context") }
        catch (_: Exception) { false }
    }

    @Synchronized fun end(session:Session,outcome:String,detail:String=""):Boolean {
        if(operation===session){
            return try { session.finish(outcome,detail) } catch(_:Exception){false}
            finally { operation=null }
        }
        if(active!==session)return false
        return try { session.finish(outcome,detail) } catch(_:Exception){false}
        finally { active=null }
    }
    @Synchronized fun exportTo(output:OutputStream) {
        check(active==null && operation==null){"SESSION_ACTIVE"}
        writeExport(output,files())
    }
    @Synchronized fun exportCompletedTo(output:OutputStream){
        val activeNames=openNames()
        writeExport(output,files().filter{it.name !in activeNames})
    }
    private fun writeExport(output:OutputStream,exportFiles:List<File>) {
        output.write("TRAKSOS AUTOCOM JOURNAL v1\nRaw adapter observations; not verified ECU diagnostics.\n".toByteArray(Charsets.UTF_8))
        for(file in exportFiles) {
            val raw=readBounded(file)
            output.write("\n--- SESSION ${file.name} ---\n".toByteArray(Charsets.UTF_8))
            output.write(raw)
            // Separators must not turn a torn END into a valid terminal line.
            // Keep the original file bytes verbatim; mark the damage in the export
            // only. Both old and new importers reject this extra, non-event row.
            if(raw.isNotEmpty() && raw.last()!=10.toByte())
                output.write("\n$INCOMPLETE_EXPORT_ROW\n".toByteArray(Charsets.UTF_8))
            output.write('\n'.code)
        }
        output.flush()
    }
    @Synchronized fun clear():Boolean {
        check(active==null && operation==null){"SESSION_ACTIVE"}
        return files().map{it.delete()}.all{it}
    }
    internal class Session(private val file:File,private val monotonic:()->Long) {
        val fileName:String get()=file.name
        internal var trace:MiniTrace?=null
        private val start=monotonic()
        private var closed=false
        private var size=0
        private enum class Fault { LIMIT, STORAGE }
        private var fault:Fault?=null
        private fun append(line:String,terminal:Boolean=false) {
            // LIMIT is a preflight refusal, so the existing tail is intact and a
            // reserved FAILED terminal is possible. An I/O failure may have left
            // a torn record; do not extend it or invent a complete session.
            check(fault==null || (terminal && fault==Fault.LIMIT)){"JOURNAL_WRITE_FAILED"}
            val b=(line+"\n").toByteArray(Charsets.UTF_8)
            try {
                check(file.isFile && file.length()==size.toLong()){"JOURNAL_FILE_CHANGED"}
            } catch(e:Exception) {
                fault=Fault.STORAGE
                throw e
            }
            if(size+b.size>MAX_BYTES-(if(terminal)0 else 2048)) {
                if(fault==null)fault=Fault.LIMIT
                error("JOURNAL_LIMIT")
            }
            try {
                FileOutputStream(file,true).use{it.write(b);it.fd.sync()}
                check(file.isFile && file.length()==(size+b.size).toLong()){"JOURNAL_FILE_CHANGED"}
                size+=b.size
            } catch(e:Exception) {
                fault=Fault.STORAGE
                throw e
            }
        }
        internal var link=false
            private set
        @Synchronized fun start(mode:String,wall:Long) {
            link=mode=="link"
            append("START UTC_EPOCH_MS=$wall MODE=$mode")
        }
        @Synchronized fun bytes(direction:String,bytes:ByteArray) {
            check(!closed){"SESSION_CLOSED"}
            require(direction in setOf("TX_ATTEMPT","RX") && bytes.size in 1..4096)
            val hex=bytes.joinToString(" "){(it.toInt() and 255).toString(16).padStart(2,'0').uppercase()}
            append("${(monotonic()-start).coerceAtLeast(0)} $direction $hex")
            trace?.wire(direction=="TX_ATTEMPT",bytes)
        }
        private var selection=""
        // Catalog values only. Never persist the local alias, adapter name or phone address.
        @Synchronized fun networkSelection(label:String) {
            if(!closed) selection=label.take(170).map { if(it.isISOControl()) ' ' else it }.joinToString("")
        }
        @Synchronized fun event(code:String) {
            check(!closed){"SESSION_CLOSED"}
            require(code.matches(Regex("[A-Z0-9_]{1,64}")))
            append("${(monotonic()-start).coerceAtLeast(0)} EVENT $code")
        }
        // Keep parsed samples until a normal summary or an early END wins the lock.
        private val staged = mutableListOf<String>()
        private var stagedCount = 0
        @Synchronized fun stageSample(offset: Long, route: CdpJ1939Route,
            read: CdpJ1939ParameterRead, reply: CdpJ1939ParameterReply) {
            if (closed || fault!=null || stagedCount >= 5) return
            val rows = J1939SnapshotLog.rows(route, read, reply)
            stagedCount++
            staged.addAll(rows.map { "SAMPLE=$stagedCount OFFSET_MS=$offset $it" })
        }

        @Synchronized fun completeSeries(summary: String): Boolean {
            val saved = snapshot(staged + summary)
            staged.clear()
            stagedCount = 0
            return saved
        }
        // Paired queries are journaled immediately (not in the 5-entry single-PGN
        // staging buffer). Keep the number of committed responses for cancellation.
        private var pairedCount=0
        private var pairedRoute:CdpJ1939Route?=null
        private var pairedFinished=false
        private var pairedLastOffset=-1L
        @Synchronized fun recordPairedSample(offset:Long,route:CdpJ1939Route,sample:J1939PairedSample):Boolean {
            if(closed || fault!=null || pairedFinished || pairedCount>=10)return false
            if(sample.cycle!=pairedCount/2+1 || sample.pgn!=ExtraSnapshot.FUEL_AIR_SERIES.keys[pairedCount%2] ||
                offset<0 || offset<pairedLastOffset || (pairedRoute!=null && pairedRoute!=route))return false
            val saved=snapshot(J1939SnapshotLog.rows(route,sample.pgn,sample.reply).map {
                "PAIR_CYCLE=${sample.cycle} OFFSET_MS=$offset $it"
            })
            if(saved){
                pairedCount++
                pairedLastOffset=offset
                pairedRoute=route
            }
            return saved
        }
        @Synchronized fun completePairedSeries(status:String):Boolean {
            if(closed || fault!=null || pairedFinished)return false
            require(status.matches(Regex("[A-Z0-9_]{1,64}")))
            val actual=if(status=="COMPLETE" && pairedCount!=10)"INCOMPLETE" else status
            val saved=snapshot(listOf("PAIRED_SERIES_END COUNT=$pairedCount STATUS=$actual"))
            if(saved)pairedFinished=true
            return saved
        }
        @Synchronized fun roomForSample(): Boolean =
            !closed && fault==null && MAX_BYTES - size >= 96 * 1024

        @Synchronized fun snapshot(rows: List<String>, commonSnapshot:Boolean=false): Boolean {
            check(!closed) { "SESSION_CLOSED" }
            check(fault==null) { "JOURNAL_WRITE_FAILED" }
            if (rows.isEmpty()) return false
            val elapsed = (monotonic() - start).coerceAtLeast(0)
            val prefix = "$elapsed EVENT J1939_SNAPSHOT_V1 "
            // The common snapshot is emitted once, after the last wire observation.
            // Keep the 2 KiB terminal reserve and the per-session hard limit.
            val remaining = MAX_BYTES - size - 2048
            val budget = if(commonSnapshot) remaining else minOf(64 * 1024, remaining)
            val data = StringBuilder()
            var used = 0
            for (row in rows) {
                require(row.length in 1..2048 && row.none { it.isISOControl() })
                val line = prefix + row
                used += line.toByteArray(Charsets.UTF_8).size + 1
                if (used > budget) {
                    val skipped = prefix + "STATUS=SKIPPED_LIMIT"
                    if (skipped.length + 1 <= budget) append(skipped)
                    return false
                }
                if (data.isNotEmpty()) data.append('\n')
                data.append(line)
            }
            append(data.toString())
            return true
        }
        @Synchronized fun finish(outcome:String,detail:String):Boolean {
            if(closed)return false
            if (fault==null && stagedCount != 0) {
                try { completeSeries("SERIES_END COUNT=$stagedCount STATUS=INTERRUPTED") }
                catch (_: Exception) { if(fault==null)fault=Fault.STORAGE }
            }
            if(fault==null && pairedCount!=0 && !pairedFinished){
                try { completePairedSeries("INTERRUPTED") }
                catch(_:Exception){if(fault==null)fault=Fault.STORAGE}
            }
            closed=true
            if (fault==Fault.STORAGE)return false
            val limited=fault==Fault.LIMIT
            val safe=if(limited) "FAILED" else outcome.takeIf{it.matches(Regex("[A-Z0-9_]{1,64}"))}?:"UNKNOWN"
            val reason=if(limited) "JOURNAL_LIMIT $detail" else detail
            val clean=(if(selection.isBlank()) reason else reason.take(120)+" | SELECTED "+selection).take(300).map{if(it.isISOControl()) ' ' else it}.joinToString("")
            append("${(monotonic()-start).coerceAtLeast(0)} END $safe"+(if(clean.isNotBlank())" $clean" else ""),true)
            return fault==null
        }
    }
}
