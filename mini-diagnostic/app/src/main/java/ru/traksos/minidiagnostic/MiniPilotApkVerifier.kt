package ru.traksos.minidiagnostic

import java.io.InputStream
import java.io.OutputStream
import java.security.MessageDigest

// Streaming verification: no unbounded memory, no trust in HTTP Content-Length.
internal object MiniPilotApkVerifier {
    fun copyVerified(input:InputStream,output:OutputStream,size:Long,sha256:String,
        checkCancelled:()->Unit={},progress:(Long)->Unit={}){
        require(size in 1L..209715200L && sha256.matches(Regex("[0-9a-f]{64}")))
        val digest=MessageDigest.getInstance("SHA-256")
        val bytes=ByteArray(65536)
        var count=0L
        while(true){
            checkCancelled()
            val n=input.read(bytes)
            if(n<0)break
            require(n>0 && n.toLong()<=size-count){"APK_SIZE_MISMATCH"}
            output.write(bytes,0,n)
            digest.update(bytes,0,n)
            count+=n
            progress(count)
        }
        checkCancelled()
        require(count==size){"APK_SIZE_MISMATCH"}
        val actual=digest.digest().joinToString(""){"%02x".format(it.toInt() and 255)}
        require(actual==sha256){"APK_DIGEST_MISMATCH"}
        output.flush()
    }
}
