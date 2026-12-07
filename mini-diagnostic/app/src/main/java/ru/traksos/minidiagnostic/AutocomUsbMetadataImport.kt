package ru.traksos.minidiagnostic

import java.io.ByteArrayOutputStream
import java.io.InputStream

// Import only strict standalone metadata text, never PCAP or arbitrary ECU traffic.
object AutocomUsbMetadataImport {
    fun read(input:InputStream):BenchCaptureReview? {
        val out=ByteArrayOutputStream()
        val buf=ByteArray(256)
        while(true){
            val n=input.read(buf,0,minOf(buf.size,8193-out.size()))
            if(n<0)break
            if(n==0||out.size()+n>8192)return null
            if((0 until n).any{val b=buf[it].toInt() and 255;b!=10&&b!=13&&b !in 32..126})return null
            out.write(buf,0,n)
        }
        val text=out.toString("US-ASCII")
        val review=AutocomBenchCapture.review(text,BenchCaptureTransport.USB)
        if(review.rejected||review.issues.isNotEmpty()||review.ignored!=0)return null
        val keys=review.observations.map{it.key}
        if(keys.size !in 3..4||keys.distinct().size!=keys.size||
            !keys.containsAll(listOf(BenchMetaKey.DEVICE,BenchMetaKey.SERIAL,BenchMetaKey.FIRMWARE)))return null
        return review
    }
}
