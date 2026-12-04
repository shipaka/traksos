package ru.traksos.minidiagnostic

import java.io.ByteArrayOutputStream
import java.io.DataOutputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import org.junit.Assert.*
import org.junit.Test

class CdpPhoneCaptureImportTest {
    private fun log():ByteArray {
        val out=ByteArrayOutputStream()
        DataOutputStream(out).use {
            it.write(byteArrayOf(98,116,115,110,111,111,112,0))
            it.writeInt(1);it.writeInt(1002)
        }
        return out.toByteArray()
    }
    private fun zip(vararg entries:Pair<String,ByteArray>):ByteArray {
        val out=ByteArrayOutputStream()
        ZipOutputStream(out).use { z->
            for((name,bytes) in entries){
                z.putNextEntry(ZipEntry(name));z.write(bytes);z.closeEntry()
            }
        }
        return out.toByteArray()
    }
    @Test fun rawStillSupported(){
        assertEquals(0,CdpPhoneCaptureImport.review(log().inputStream())!!.packets)
    }
    @Test fun androidArchive(){
        val bytes=zip("bugreport.txt" to byteArrayOf(1,2),
            "FS/data/misc/bluetooth/logs/btsnoop_hci.log" to log())
        assertEquals(0,CdpPhoneCaptureImport.review(bytes.inputStream())!!.packets)
    }
    @Test fun refusesMultipleLogs(){
        assertNull(CdpPhoneCaptureImport.review(zip("btsnoop_hci.log" to log(),
            "btsnoop_hci.log.last" to log()).inputStream()))
    }
    @Test fun noLogAndInvalidLog(){
        assertNull(CdpPhoneCaptureImport.review(zip("report.txt" to log()).inputStream()))
        assertNull(CdpPhoneCaptureImport.review(zip("btsnoop_hci.log" to byteArrayOf(1)).inputStream()))
    }
    @Test fun oversizedLogRejected(){
        assertNull(CdpPhoneCaptureImport.review(zip("btsnoop_hci.log" to ByteArray(8*1024*1024+1)).inputStream()))
    }
}
