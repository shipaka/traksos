package ru.traksos.minidiagnostic

import java.io.File
import java.io.FileOutputStream
import java.io.OutputStream
import java.util.UUID

// Private local diagnostics. No network, replay, adapter identity or ECU claims.
// Files are never silently rotated; export and explicit deletion free capacity.
internal class AutocomLocalJournal(private val directory:File) {
    companion object {
        const val MAX_SESSIONS=1000
        const val MAX_TOTAL_BYTES=64L*1024*1024
        const val MAX_EXPORT_BYTES=66*1024*1024
        const val MAX_BYTES=256*1024
        private val NAME=Regex("[0-9a-f-]{36}\\.log")
    }
    private var active:Session?=null
    private fun files()=directory.listFiles()?.filter { it.isFile && NAME.matches(it.name) }
        ?.sortedWith(compareBy<File>{it.lastModified()}.thenBy{it.name}).orEmpty()
    @Synchronized fun count()=files().size
    // Capture file list and active identity on the owner lock; parse off the UI thread.
    fun statistics():AutocomJournalStats {
        val snapshot=synchronized(this){files() to active?.fileName}
        val rows=snapshot.first.mapNotNull{file->
            runCatching{
                if(file.length() !in 1L..MAX_BYTES.toLong())null
                else file.bufferedReader(Charsets.UTF_8).use{reader->
                    AutocomJournalStats.parse(reader.lineSequence(),file.name==snapshot.second)
                }
            }.getOrNull()
        }
        return AutocomJournalStats(rows.sortedBy{it.startedAt},snapshot.first.size,
            snapshot.first.sumOf{it.length()},snapshot.first.size-rows.size)
    }
    @Synchronized fun begin(mode:String,wallTime:Long,monotonic:()->Long):Session {
        require(mode in setOf("link","identity","metadata","passive"))
        check(active==null){"SESSION_ACTIVE"}
        check(directory.isDirectory || directory.mkdirs()){"JOURNAL_DIRECTORY"}
        val existing=files()
        check(existing.size<MAX_SESSIONS){"JOURNAL_FULL"}
        check(existing.sumOf{it.length()}<=MAX_TOTAL_BYTES-MAX_BYTES){"JOURNAL_STORAGE_FULL"}
        val file=File(directory,UUID.randomUUID().toString()+".log")
        check(file.createNewFile()){"JOURNAL_CREATE"}
        val session=Session(file,monotonic)
        session.start(mode,wallTime)
        active=session
        return session
    }
    @Synchronized fun end(session:Session,outcome:String,detail:String=""):Boolean {
        if(active!==session)return false
        return try { session.finish(outcome,detail) } catch(_:Exception){false}
        finally { active=null }
    }
    @Synchronized fun exportTo(output:OutputStream) {
        check(active==null){"SESSION_ACTIVE"}
        output.write("TRAKSOS AUTOCOM JOURNAL v1\nRaw adapter observations; not verified ECU diagnostics.\n".toByteArray(Charsets.UTF_8))
        for(file in files()) {
            check(file.length()<=MAX_BYTES){"JOURNAL_LIMIT"}
            output.write("\n--- SESSION ${file.name} ---\n".toByteArray(Charsets.UTF_8))
            file.inputStream().use{it.copyTo(output)}
            output.write('\n'.code)
        }
        output.flush()
    }
    @Synchronized fun clear():Boolean {
        check(active==null){"SESSION_ACTIVE"}
        return files().map{it.delete()}.all{it}
    }
    internal class Session(private val file:File,private val monotonic:()->Long) {
        val fileName:String get()=file.name
        private val start=monotonic()
        private var closed=false
        private var size=0
        private var writeFailed=false
        private fun append(line:String,terminal:Boolean=false) {
            val b=(line+"\n").toByteArray(Charsets.UTF_8)
            try {
                check(size+b.size<=MAX_BYTES-(if(terminal)0 else 2048)){"JOURNAL_LIMIT"}
                FileOutputStream(file,true).use{it.write(b);it.fd.sync()}
                size+=b.size
            } catch(e:Exception) { writeFailed=true;throw e }
        }
        @Synchronized fun start(mode:String,wall:Long) {
            append("START UTC_EPOCH_MS=$wall MODE=$mode")
        }
        @Synchronized fun bytes(direction:String,bytes:ByteArray) {
            check(!closed){"SESSION_CLOSED"}
            require(direction in setOf("TX_ATTEMPT","RX") && bytes.size in 1..4096)
            val hex=bytes.joinToString(" "){(it.toInt() and 255).toString(16).padStart(2,'0').uppercase()}
            append("${(monotonic()-start).coerceAtLeast(0)} $direction $hex")
        }
        @Synchronized fun event(code:String) {
            check(!closed){"SESSION_CLOSED"}
            require(code.matches(Regex("[A-Z0-9_]{1,64}")))
            append("${(monotonic()-start).coerceAtLeast(0)} EVENT $code")
        }
        @Synchronized fun finish(outcome:String,detail:String):Boolean {
            if(closed)return false
            closed=true
            val safe=outcome.takeIf{it.matches(Regex("[A-Z0-9_]{1,64}"))}?:"UNKNOWN"
            val clean=detail.take(300).map{if(it.isISOControl()) ' ' else it}.joinToString("")
            append("${(monotonic()-start).coerceAtLeast(0)} END $safe"+(if(clean.isNotBlank())" $clean" else ""),true)
            return !writeFailed
        }
    }
}
