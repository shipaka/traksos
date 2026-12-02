package ru.traksos.minidiagnostic

import java.io.ByteArrayInputStream
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

internal enum class MiniPassivePath(val wire:Int,val format:Int){
    ISO11992(1,1),KLINE(2,2),ISO11898(3,1)
}
internal data class MiniPassiveWindow(val path:MiniPassivePath,val text:String,val count:Int)
// Authenticated engineering observation. Does not establish vehicle connector,
// protocol, electrical compatibility or the absence of ECU faults.
internal object MiniPassiveAuthenticated {
    const val HEADER=8
    const val TAG=32
    const val MAX_KLINE=32+128*(10+1+2*32+1)
    private val domain="TRAKSOS-MINI-PASSIVE-V1\u0000".toByteArray(Charsets.US_ASCII)
    internal fun verify(key:ByteArray,expected:MiniPassivePath,packet:ByteArray):MiniPassiveWindow?{
        if(key.size!=32||packet.size !in (HEADER+TAG+1)..(HEADER+MAX_KLINE+TAG))return null
        fun u(i:Int)=packet[i].toInt() and 255
        if(u(0)!=0x54||u(1)!=0x50||u(2)!=1||u(3)!=expected.wire||u(4)!=expected.format||u(5)!=0)return null
        val len=(u(6) shl 8) or u(7)
        val max=if(expected==MiniPassivePath.KLINE)MAX_KLINE else MiniCaptureBinary.MAX_BYTES
        if(len !in 1..max||packet.size!=HEADER+len+TAG)return null
        val authentic=try{
            val mac=Mac.getInstance("HmacSHA256")
            mac.init(SecretKeySpec(key,"HmacSHA256"))
            mac.update(domain);mac.update(packet,0,HEADER+len)
            MiniAdapterAuth.matches(mac.doFinal(),packet.copyOfRange(HEADER+len,packet.size))
        }catch(_:java.security.GeneralSecurityException){false}
        if(!authentic)return null
        val text=if(expected!=MiniPassivePath.KLINE){
            MiniCaptureBinary.read(ByteArrayInputStream(packet,HEADER,len))?:return null
        }else{
            if((HEADER until HEADER+len).any{u(it)!=10&&u(it) !in 32..126})return null
            String(packet,HEADER,len,Charsets.US_ASCII)
        }
        val lines=text.trimEnd('\n').split('\n')
        val head=lines.firstOrNull()?.split(' ')?:return null
        if(head.size!=5||head[0]!=(if(expected==MiniPassivePath.KLINE)"KLINE1" else "TCWINDOW1")||
            head.drop(2)!=listOf("0","0","0"))return null
        val count=head[1].takeIf{it.matches(Regex("[0-9]{1,3}"))}?.toIntOrNull()?:return null
        if(count !in 0..128||lines.size!=count+1)return null
        if(expected==MiniPassivePath.KLINE){
            var last=-1L
            for(line in lines.drop(1)){
                val parts=line.split(' ')
                if(parts.size!=2||!parts[0].matches(Regex("[0-9]{1,10}"))||
                    !parts[1].matches(Regex("(?:[0-9A-F]{2}){1,32}")))return null
                val time=parts[0].toLong()
                if(time !in 0..0xffffffffL||time<last)return null
                last=time
            }
        }
        return MiniPassiveWindow(expected,text,count)
    }
}
