package ru.traksos.minidiagnostic

import java.io.ByteArrayInputStream
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.security.MessageDigest
import java.util.concurrent.CancellationException
import org.junit.Assert.*
import org.junit.Test

class MiniPilotResumableDownloadTest {
    private val payload = "123456789-test-APK".toByteArray()
    private val size = payload.size.toLong()
    private val sha = MessageDigest.getInstance("SHA-256").digest(payload).joinToString("") { "%02x".format(it.toInt() and 255) }
    private val tag = "\"$sha\""
    private val cut = 4
    private fun response(status:Int, input:InputStream, lengthBytes:Long, tagValue:String?=tag,
        rangeValue:String?=null, encodingValue:String?=null) = object : MiniPilotTransferResponse {
        override val code=status
        override val etag=tagValue
        override val range=rangeValue
        override val length=lengthBytes
        override val encoding=encodingValue
        override fun body()=input
        override fun close()=input.close()
    }
    private fun short()=object:InputStream(){
        private var done=false
        override fun read():Int=error("bulk only")
        override fun read(b:ByteArray,off:Int,len:Int):Int{
            if(done)throw IOException("link lost")
            payload.copyInto(b,off,0,cut)
            done=true
            return cut
        }
    }
    private fun partial()=ByteArrayInputStream(payload.copyOfRange(cut,payload.size))
    private fun expectedRange()="bytes $cut-${size-1}/$size"
    private fun withFile(block:(File)->Unit){
        val f=File.createTempFile("mini-apk-transfer-test",".apk")
        try{block(f)}finally{f.delete()}
    }

    @Test fun resumesOnlyRemainingBytesWithStrongValidator()=withFile{ f->
        val calls=mutableListOf<Pair<Long,String?>>()
        MiniPilotResumableDownload.download(f,size,sha,{off,match->
            calls.add(off to match)
            if(off==0L)response(200,short(),size)
            else response(206,partial(),size-cut,rangeValue=expectedRange())
        })
        assertEquals(listOf(0L to null,cut.toLong() to tag),calls)
        assertArrayEquals(payload,f.readBytes())
    }
    @Test fun fullFallbackTruncatesPartialBeforeCheckingDigest()=withFile{ f->
        var n=0
        MiniPilotResumableDownload.download(f,size,sha,{off,_->
            if(n++==0)response(200,short(),size)
            else {assertEquals(cut.toLong(),off);response(200,ByteArrayInputStream(payload),size)}
        })
        assertEquals(2,n)
        assertArrayEquals(payload,f.readBytes())
    }
    @Test fun noValidatorRestartsAndDoesNotSendRange()=withFile{ f->
        var n=0
        MiniPilotResumableDownload.download(f,size,sha,{off,match->
            assertEquals(0L,off);assertNull(match)
            if(n++==0)response(200,short(),size,null)
            else response(200,ByteArrayInputStream(payload),size,null)
        })
        assertEquals(2,n)
        assertArrayEquals(payload,f.readBytes())
    }
    @Test fun wrongRangeAndChangedValidatorNeverAppend()=withFile{ f->
        for(i in 0..2){
            f.writeBytes(byteArrayOf())
            val e=assertThrows(IllegalArgumentException::class.java){
                MiniPilotResumableDownload.download(f,size,sha,{off,_->
                    if(off==0L)response(200,short(),size)
                    else response(206,partial(),size-cut,
                        tagValue=when(i){1->null;2->"\"changed\"";else->tag},
                        rangeValue=if(i==0)"bytes 3-${size-1}/$size" else expectedRange())
                })
            }
            assertTrue(e.message in listOf("APK_RANGE_MISMATCH","APK_VERSION_CHANGED"))
            assertEquals(cut.toLong(),f.length())
        }
    }
    @Test fun retriesStopAfterThreeIncompleteResponses()=withFile{ f->
        var calls=0
        assertThrows(IOException::class.java){
            MiniPilotResumableDownload.download(f,size,sha,{_,_->
                ++calls;response(200,ByteArrayInputStream(byteArrayOf(1)),size,null)
            })
        }
        assertEquals(3,calls)
    }
    @Test fun malformedFullBodiesAndWrongDigestAreNeverAccepted()=withFile{ f->
        val wrong=payload.copyOf().apply{ this[0]=42 }
        for((bytes,tagNow,encoding) in listOf(
            Triple(wrong,tag,null),Triple(payload+byteArrayOf(42),tag,null),Triple(payload,tag,"gzip")
        )){
            f.writeBytes(byteArrayOf())
            assertThrows(IllegalArgumentException::class.java){
                MiniPilotResumableDownload.download(f,size,sha,{_,_->
                    response(200,ByteArrayInputStream(bytes),size,tagNow,encodingValue=encoding)
                })
            }
        }
    }
    @Test fun cancellationDoesNotRetryOrReturnThePartialFile()=withFile{ f->
        var calls=0
        assertThrows(CancellationException::class.java){
            MiniPilotResumableDownload.download(f,size,sha,{_,_->
                ++calls;response(200,short(),size)
            },progress={throw CancellationException("cancelled")})
        }
        assertEquals(1,calls)
    }
    @Test fun realHttpConnectionResumesAfterSocketDrops()=withFile{ f->
        val address=java.net.InetAddress.getByName("127.0.0.1")
        java.net.ServerSocket(0,2,address).use { server->
            server.soTimeout=5000
            val replies=java.util.concurrent.Executors.newSingleThreadExecutor()
            val served=replies.submit<List<Map<String,String>>>{
                (0..1).map { requestIndex->
                    server.accept().use { socket->
                        socket.soTimeout=5000
                        val input=socket.getInputStream().bufferedReader(Charsets.US_ASCII)
                        check(input.readLine().startsWith("GET /pilot.apk "))
                        val headers=generateSequence { input.readLine() }.takeWhile { it.isNotBlank() }
                            .associate { it.substringBefore(':').lowercase(java.util.Locale.ROOT) to it.substringAfter(':').trim() }
                        val output=socket.getOutputStream()
                        val wire=if(requestIndex==0)
                            "HTTP/1.1 200 OK\r\nETag: $tag\r\nContent-Length: $size\r\nConnection: close\r\n\r\n"
                        else "HTTP/1.1 206 Partial Content\r\nETag: $tag\r\nContent-Length: ${size-cut}\r\nContent-Range: ${expectedRange()}\r\nConnection: close\r\n\r\n"
                        output.write(wire.toByteArray(Charsets.US_ASCII))
                        if(requestIndex==0)output.write(payload,0,cut) else output.write(payload,cut,payload.size-cut)
                        output.flush()
                        headers
                    }
                }
            }
            try{
                val url=java.net.URL("http://127.0.0.1:${server.localPort}/pilot.apk")
                MiniPilotResumableDownload.download(f,size,sha,{off,match->MiniPilotResumableDownload.open(url,off,match)})
                assertArrayEquals(payload,f.readBytes())
                val headers=served.get(6,java.util.concurrent.TimeUnit.SECONDS)
                assertNull(headers[0]["range"])
                assertEquals("bytes=$cut-",headers[1]["range"])
                assertEquals(tag,headers[1]["if-range"])
                assertEquals("identity",headers[1]["accept-encoding"])
            }finally{replies.shutdownNow()}
        }
    }
}
