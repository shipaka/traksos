package ru.traksos.minidiagnostic

import java.io.Closeable
import java.io.EOFException
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.URL

internal interface MiniPilotTransferResponse : Closeable {
    val code: Int
    val etag: String?
    val range: String?
    val length: Long
    val encoding: String?
    fun body(): InputStream
}

// Bounded retries during one download. The caller owns a private temporary file and
// still validates package identity and signer after the complete SHA-256 check.
internal object MiniPilotResumableDownload {
    private const val REQUEST_LIMIT = 3

    fun open(url: URL, offset: Long, ifRange: String?): MiniPilotTransferResponse {
        val conn=url.openConnection() as HttpURLConnection
        return try{
            conn.instanceFollowRedirects=false;conn.connectTimeout=10000;conn.readTimeout=15000
            conn.setRequestProperty("Accept-Encoding","identity")
            if(offset>0){
                conn.setRequestProperty("Range","bytes=$offset-")
                conn.setRequestProperty("If-Range",requireNotNull(ifRange))
            }
            val status=conn.responseCode
            object:MiniPilotTransferResponse {
                override val code=status
                override val etag=conn.getHeaderField("ETag")
                override val range=conn.getHeaderField("Content-Range")
                override val length=conn.contentLengthLong
                override val encoding=conn.getHeaderField("Content-Encoding")
                override fun body()=conn.inputStream
                override fun close()=conn.disconnect()
            }
        }catch(e:Exception){conn.disconnect();throw e}
    }

    fun download(file: File, size: Long, sha256: String,
        request: (offset: Long, ifRange: String?) -> MiniPilotTransferResponse,
        checkCancelled: () -> Unit = {}, progress: (Long) -> Unit = {}) {
        require(size in 1L..209715200L && sha256.matches(Regex("[0-9a-f]{64}")))
        require(file.length() == 0L)
        val expectedTag = "\"$sha256\""
        val bytes = ByteArray(65536)
        var canResume = false
        var requests = 0
        while (file.length() < size) {
            checkCancelled()
            val offset = if (canResume) file.length() else 0L
            val last = ++requests == REQUEST_LIMIT
            try {
                request(offset, expectedTag.takeIf { offset > 0 }).use { response ->
                    require(response.encoding == null || response.encoding.equals("identity", true)) { "APK_ENCODING" }
                    require(response.etag == null || response.etag == expectedTag) { "APK_VERSION_CHANGED" }
                    val append = response.code == 206
                    require(response.code == 200 || append) { "APK_HTTP" }
                    if (append) {
                        require(offset > 0 && response.etag == expectedTag &&
                            response.range == "bytes $offset-${size - 1}/$size" &&
                            response.length == size - offset) { "APK_RANGE_MISMATCH" }
                    } else {
                        require(response.range == null && (response.length == -1L || response.length == size)) {
                            "APK_SIZE_MISMATCH"
                        }
                    }
                    canResume = response.etag == expectedTag
                    var count = if (append) offset else 0L
                    java.io.FileOutputStream(file, append).use { output ->
                        response.body().use { input ->
                            while (true) {
                                checkCancelled()
                                val n = input.read(bytes)
                                if (n < 0) break
                                require(n > 0 && n.toLong() <= size - count) { "APK_SIZE_MISMATCH" }
                                output.write(bytes, 0, n)
                                count += n
                                progress(count)
                            }
                        }
                    }
                    if (count != size) throw EOFException("APK_INCOMPLETE")
                }
            } catch (e: IOException) {
                checkCancelled()
                if (last || file.length() >= size) throw e
            }
        }
        checkCancelled()
        val sink = object : OutputStream() {
            override fun write(b: Int) = Unit
            override fun write(b: ByteArray, off: Int, len: Int) = Unit
        }
        file.inputStream().use { MiniPilotApkVerifier.copyVerified(it, sink, size, sha256, checkCancelled) }
    }
}
