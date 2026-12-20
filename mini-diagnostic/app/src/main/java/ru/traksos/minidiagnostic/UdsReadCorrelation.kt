package ru.traksos.minidiagnostic

import java.util.Locale

/**
 * Offline correlation only, for explicitly selected normal-addressed 29-bit physical IDs.
 * No generated request, no 11-bit offset guess, no ECU identity or live permission.
 * The ten-second window is a local evidence bound, not a UDS timing specification.
 */
internal class UdsReadCorrelation(responseIds:Set<Int>) {
    private data class Request(val service:Int,val sub:Int,val mask:Int,val group:String?,val at:Long)
    private data class Slot(val request:Request?,val at:Long,val pending:Int=0)
    private val slots=mutableMapOf<Int,Slot>()
    private fun swapped(key:Int)=(key and 0x3FFF0000) or ((key and 255) shl 8) or ((key ushr 8) and 255)
    // An explicitly selected response ID must not also be treated as a tester.
    private val reverse=responseIds.filter{
        CdpCanAddressEvidence.physicalShape(it and 0x1FFFFFFF,it and 0x20000000!=0) &&
            swapped(it) !in responseIds
    }.associateBy(::swapped)
    private val eligible=reverse.values.toSet()

    private fun live(key:Int,now:Long):Slot? {
        val slot=slots[key]?:return null
        if(now-slot.at>=10000L){slots.remove(key);return null}
        return slot
    }
    private fun block(key:Int,now:Long){if(key in eligible)slots[key]=Slot(null,now)}
    private fun byte(n:Int)=String.format(Locale.ROOT,"%02X",n)

    fun frame(key:Int,bytes:List<Int>,now:Long,assembling:Set<Int>) {
        val response=reverse[key]?:return
        val old=live(response,now)
        // Accept an FC-shaped frame as non-request only during observed assembly.
        // This does not claim that flow control, its timing or bus delivery is valid.
        if(response in assembling && bytes.size>=3 && bytes[0] in 0x30..0x32)return
        if(old!=null || response in assembling) {
            // Overlap cannot safely be resolved by just the next terminal response:
            // a second response may still be outstanding. Quarantine this address.
            block(response,now)
            return
        }
        val request=when {
            bytes.size>=4 && bytes[0]==3 && bytes[1]==0x19 && bytes[2] in 1..2 ->
                Request(0x19,bytes[2],bytes[3],null,now)
            // Recognize an already observed classical single-frame clear request only.
            // Its group is copied from the capture, never generated or transmitted.
            bytes.size>=5 && bytes[0]==4 && bytes[1]==0x14 ->
                Request(0x14,0,0,bytes.subList(2,5).joinToString(""){byte(it)},now)
            else -> null
        }
        if(request==null)block(response,now)
        else slots[response]=Slot(request,now)
    }

    fun beginResponse(key:Int,now:Long) {
        val request=live(key,now)?.request?:return
        // At equal timestamps ordering is not established by the capture clock.
        if(now<=request.at)block(key,now)
    }

    fun invalidate(key:Int,now:Long)=block(key,now)

    fun response(key:Int,data:ByteArray,now:Long):String? {
        if(key !in eligible)return null
        val slot=live(key,now)
        val request=slot?.request
        val negative=data.size==3 && (data[0].toInt() and 255)==0x7F
        val service=if(negative)data[1].toInt() and 255 else -1
        val reason=if(negative)data[2].toInt() and 255 else -1
        if(slot==null || request==null){
            // Orphan pending means a request may still be outstanding.
            if(negative && reason==0x78)block(key,now)
            return null
        }
        if(now<=request.at){block(key,now);return null}
        if(negative && service==request.service && reason==0x78){
            slots[key]=slot.copy(pending=slot.pending+1)
            return null
        }
        val detail=if(negative && service==request.service) {
            "NRC "+byte(reason)
        }else if(request.service==0x14) {
            if(data.size==1 && (data[0].toInt() and 255)==0x54)
                "наблюдаемое положительное подтверждение"
            else null
        }else when(val decoded=UdsDtcDecoder.decode(data)) {
            is UdsDtcResponse.Count ->
                if(request.sub==1 && (request.mask and decoded.availabilityMask)!=0)
                    "количество "+decoded.count+" · формат "+byte(decoded.formatIdentifier)
                else null
            is UdsDtcResponse.Report ->
                if(request.sub==2 && (request.mask and decoded.availabilityMask)!=0 &&
                    decoded.records.all{(it.effectiveStatus and request.mask)!=0})
                    "записей "+decoded.records.size
                else null
            else -> null
        }
        if(detail==null){block(key,now);return null}
        slots.remove(key)
        val timing=" · интервал "+(now-request.at)+" мс · промежуточных "+slot.pending
        return if(request.service==0x14)
            "Наблюдаемая пара UDS стирания · группа "+request.group+" · "+detail+timing+
                ". Запись обмена не доказывает очистку памяти; повторное чтение необходимо. Не разрешение на отправку."
        else "Наблюдаемая пара UDS 19 "+byte(request.sub)+" · маска "+byte(request.mask)+
            " · "+detail+timing+
            ". Только совпадение адресов, сервиса и порядка; не привязка к модели ЭБУ."
    }
}
