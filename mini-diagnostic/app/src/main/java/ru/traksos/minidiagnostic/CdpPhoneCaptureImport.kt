package ru.traksos.minidiagnostic

import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.util.zip.ZipInputStream

// User-selected local file only. Never extract archive paths to disk.
// Bound decompression of ALL entries, including unrelated bugreport data.
// Reject ambiguous multiple logs rather than combine sessions.
internal object CdpPhoneCaptureImport {
    private const val MAX_ARCHIVE_EXPANDED=128*1024*1024
    private const val MAX_SNOOP=8*1024*1024
    private const val MAX_ENTRIES=2048
    private val allowedNames=setOf("btsnoop_hci.log","btsnoop_hci.log.last")

    fun review(input:InputStream):CdpSnoopSummary? {
        val stream=BufferedInputStream(input)
        return try {
            stream.mark(4)
            val a=stream.read();val b=stream.read();val c=stream.read();val d=stream.read()
            stream.reset()
            if(a==80 && b==75 && c==3 && d==4) reviewZip(stream)
            else CdpSnoopReview.review(stream)
        } catch (_:Exception){null}
    }
    private fun reviewZip(input:InputStream):CdpSnoopSummary? {
        val buffer=ByteArray(8192)
        var expanded=0L
        var entries=0
        var found:ByteArray?=null
        ZipInputStream(input).use { zip ->
            while(true) {
                val entry=zip.nextEntry ?: break
                if(++entries>MAX_ENTRIES)return null
                val name=entry.name.substringAfterLast('/')
                val selected=!entry.isDirectory && name in allowedNames
                if(selected && found!=null)return null
                if(entry.size>MAX_ARCHIVE_EXPANDED-expanded)return null
                if(selected && entry.size>MAX_SNOOP)return null
                val out=if(selected)ByteArrayOutputStream() else null
                while(true) {
                    val n=zip.read(buffer)
                    if(n<0)break
                    if(n==0)return null
                    expanded+=n
                    if(expanded>MAX_ARCHIVE_EXPANDED)return null
                    if(out!=null){
                        if(n>MAX_SNOOP-out.size())return null
                        out.write(buffer,0,n)
                    }
                }
                if(out!=null)found=out.toByteArray()
                zip.closeEntry()
            }
        }
        return found?.let { CdpSnoopReview.review(it.inputStream()) }
    }
}
