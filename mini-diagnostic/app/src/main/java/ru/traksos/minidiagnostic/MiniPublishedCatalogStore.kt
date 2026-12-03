package ru.traksos.minidiagnostic

import android.content.Context
import android.util.AtomicFile
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileNotFoundException

// Private local import boundary; not yet connected to a network downloader or the UI.
// All instances in the app process share a lock. A corrupt existing cache fails closed.
class MiniPublishedCatalogStore(context:Context, trustedSpki:ByteArray) {
    private val key=trustedSpki.copyOf()
    private val file=AtomicFile(File(context.applicationContext.filesDir,"published-dtc-v1.bin"))
    companion object { private val lock=Any() }
    private fun read():ByteArray? {
        val stream=try { file.openRead() } catch(e:FileNotFoundException) {
            if(file.baseFile.exists()||File(file.baseFile.path+".bak").exists())throw e
            return null
        }
        return stream.use {
            val out=ByteArrayOutputStream()
            val buffer=ByteArray(8192)
            while(true){
                val n=it.read(buffer)
                if(n<0)break
                require(n>0&&out.size()+n<=MiniPublishedCatalogCodec.MAX_BYTES)
                out.write(buffer,0,n)
            }
            out.toByteArray()
        }
    }
    fun install(bytes:ByteArray,now:Long):MiniPublishedCatalog=synchronized(lock) {
        require(bytes.size<=MiniPublishedCatalogCodec.MAX_BYTES)
        val candidate=bytes.copyOf()
        val next=MiniPublishedCatalogCodec.decodeCurrent(candidate,key,now)
        val previousBytes=read()
        val previous=previousBytes?.let { MiniPublishedCatalogCodec.decodeAuthenticated(it,key) }
        // Identical refresh is harmless; a different signed payload at the same sequence is not.
        if(previous!=null&&next.sequence==previous.sequence&&candidate.contentEquals(previousBytes!!))return@synchronized next
        require(previous==null||next.sequence>previous.sequence){"Catalogue sequence must increase"}
        val out=file.startWrite()
        try {
            out.write(candidate)
            file.finishWrite(out)
        } catch(e:Exception) {
            file.failWrite(out)
            throw e
        }
        next
    }
    fun current(now:Long):MiniPublishedCatalog?=synchronized(lock) {
        read()?.let { MiniPublishedCatalogCodec.decodeCurrent(it,key,now) }
    }
}
