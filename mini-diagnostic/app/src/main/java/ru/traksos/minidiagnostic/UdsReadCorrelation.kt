package ru.traksos.minidiagnostic

import java.util.Locale

/**
 * Offline correlation only, for selected normal-addressed 29-bit physical IDs.
 * No request generation, no 11-bit offset guess, no inference of vehicle or ECU.
 * The ten-second window is a local evidence bound, not a UDS timing specification.
 */
internal class UdsReadCorrelation(responseIds:Set<Int>) {
    private data class Request(val sub:Int,val mask:Int,val at:Long)
    private data class Slot(val request:Request?,val last:Long,val pending:Int=0)
    private val slots=mutableMapOf<Int,Slot>()
    private val reverse=responseIds.filter{CdpCanAddressEvidence.physicalShape(it and 0x1FFFFFFF,it and 0x20000000!=0)}
        .associateBy{key->(key and 0x3FFF0000) or ((key and 255) shl 8) or ((key ushr 8) and 255)}
    private fun live(key:Int,now:Long):Slot? {
        val slot=slots[key]?:return null
        if(now-slot.last>=10000L){slots.remove(key);return null}
        return slot
    }
    private fun byte(n:Int)=String.format(Locale.ROOT,"%02X",n)

    fun frame(key:Int,bytes:List<Int>,now:Long) {
        val response=reverse[key]?:return
        val old=live(response,now)
        // Flow control is not a new diagnostic request. Its validity is not
        // established by this observer; the existing reassembler remains in charge.
        if(bytes.size>=3 && bytes[0] ushr 4==3)return
        val exact=bytes.size>=4 && bytes[0]==3 && bytes[1]==0x19 && bytes[2] in 1..2
        if(old!=null) {
            // Overlapping, repeated or unrelated requests make attribution
            // ambiguous until a terminal response or the observation limit.
            slots[response]=Slot(null,now)
        } else if(exact) {
            slots[response]=Slot(Request(bytes[2],bytes[3],now),now)
        }
    }

    fun invalidate(key:Int,now:Long) {
        if(live(key,now)!=null)slots[key]=Slot(null,now)
    }

    fun response(key:Int,data:ByteArray,now:Long):String? {
        val slot=live(key,now)?:return null
        val request=slot.request
        val decoded=UdsDtcDecoder.decode(data)
        if(decoded is UdsDtcResponse.Negative && decoded.reason==0x78) {
            // A pending response is not a list or a terminal negative.
            if(request!=null && now>request.at)slots[key]=slot.copy(pending=slot.pending+1)
            return null
        }
        slots.remove(key)
        if(request==null || now<=request.at)return null
        val detail=when(decoded) {
            is UdsDtcResponse.Count -> {
                if(request.sub!=1 || (decoded.count>0 && (request.mask and decoded.availabilityMask)==0))return null
                "количество "+decoded.count+" · формат "+byte(decoded.formatIdentifier)
            }
            is UdsDtcResponse.Report -> {
                if(request.sub!=2 || decoded.records.any{(it.effectiveStatus and request.mask)==0})return null
                "записей "+decoded.records.size
            }
            is UdsDtcResponse.Negative -> "NRC "+byte(decoded.reason)
            else -> return null
        }
        return "Наблюдаемая пара UDS 19 "+byte(request.sub)+" · маска "+byte(request.mask)+
            " · "+detail+" · интервал "+(now-request.at)+" мс · промежуточных "+slot.pending+
            ". Только совпадение адресов, сервиса и порядка; не привязка к модели ЭБУ."
    }
}
