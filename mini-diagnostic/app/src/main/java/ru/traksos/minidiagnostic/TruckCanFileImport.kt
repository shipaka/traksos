package ru.traksos.minidiagnostic

import java.io.InputStream
import java.io.ByteArrayOutputStream

// Import only normalized ASCII records of a single declared CAN bus.
// The existing decoder verifies frame syntax, timestamp and DTC completeness.
object TruckCanFileImport {
    fun read(input:InputStream):String? {
        val max=TruckOfflineReview.MAX_INPUT
        val out=ByteArrayOutputStream()
        val buffer=ByteArray(1024)
        while(true){
            val n=input.read(buffer,0,minOf(buffer.size,max+1-out.size()))
            if(n<0)break
            if(n==0||out.size()+n>max)return null
            if((0 until n).any{val b=buffer[it].toInt() and 255; b!=9&&b!=10&&b!=13&&b !in 32..126})return null
            out.write(buffer,0,n)
        }
        val text=out.toString("US-ASCII")
        if(text.isBlank())return null
        return text.takeIf{TruckOfflineReview.decode(TruckOfflineProtocol.CAN_CAPTURE,it).outcome!=TruckReviewOutcome.INVALID}
    }
}
