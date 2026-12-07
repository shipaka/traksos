package ru.traksos.minidiagnostic

import java.util.Locale

enum class MiniGapReason(val title:String){
    UNKNOWN_CODE("Блок известен, код не расшифрован"),
    MEMORY_UNAVAILABLE("Блок отвечает, память ошибок недоступна"),
    UNKNOWN_ECU("Неизвестный блок / частичный ответ"),
    NO_DICTIONARY("Нет подтверждённой расшифровки"),
    INVALID_CAPTURE("Повреждённая или неверная запись"),
    NO_OBSERVATION("Диагностический ответ не найден")
}
enum class MiniGapTokenKind(val title:String){ NONE("Без кода"), DTC("Код ошибки"), KWP_SID("Сервис KWP"), J1939_RECORD("Запись J1939"), J1587_RECORD("Запись J1587"), UDS_RECORD("Запись UDS"), UDS_NRC("Отказ UDS") }
data class MiniGapHint(val kind:MiniGapTokenKind,val token:String)
data class MiniGapKey(val vehicle:VehicleKind,val route:AutocomRecordedRoute,val format:AutocomRecordedFormat,
    val origin:MiniCaptureOrigin,val reason:MiniGapReason,val manufacturer:String,val part:String,
    val hardware:String,val software:String,val tokenKind:MiniGapTokenKind,val token:String)
data class MiniGapEntry(val key:MiniGapKey,val firstSeen:Long,val lastSeen:Long,val occurrences:Int=1)

object MiniGapQueue {
    const val LIMIT=1000
    private fun field(s:String):Boolean=s.length<=48 && s==s.trim() &&
        s.all{it.isLetterOrDigit()||it in " .-/+_()"}
    fun normalizeToken(kind:MiniGapTokenKind,raw:String):String? {
        if(raw.length>48||raw.any{it.isISOControl()})return null
        val s=raw.trim().uppercase(Locale.ROOT).replace(Regex(" +")," ")
        return when(kind){
            MiniGapTokenKind.NONE -> s.takeIf{it.isEmpty()}
            MiniGapTokenKind.KWP_SID -> s.takeIf{it.matches(Regex("(TX|RX|NRC ДЛЯ SID) [0-9A-F]{2}"))}
            MiniGapTokenKind.J1939_RECORD -> s.takeIf{
                val m=Regex("SA (0|[1-9][0-9]{0,2}) DM[12] [0-9A-F]{6} CM [01]").matchEntire(it)
                m!=null&&m.groupValues[1].toInt() in 0..253
            }
            MiniGapTokenKind.J1587_RECORD -> s.takeIf{
                val m=Regex("MID ([1-9][0-9]{2}) DTC [0-9A-F]{4}").matchEntire(it)
                m!=null&&m.groupValues[1].toInt() in 128..255
            }
            MiniGapTokenKind.UDS_RECORD -> s.takeIf{it.matches(Regex("DTC [0-9A-F]{6} ST [0-9A-F]{2}"))}
            MiniGapTokenKind.UDS_NRC -> s.takeIf{it.matches(Regex("NRC [0-9A-F]{2}"))&&it!="NRC 78"}
            // Printed DTC, legacy code or composite SPN/FMI; preserve punctuation and leading zeros.
            MiniGapTokenKind.DTC -> s.takeIf{it.length in 1..48 && it.matches(Regex("[A-Z0-9][A-Z0-9 ./_-]*"))}
        }
    }
    fun accepts(kind:MiniGapTokenKind,format:AutocomRecordedFormat):Boolean=when(kind){
        MiniGapTokenKind.NONE,MiniGapTokenKind.DTC -> true
        MiniGapTokenKind.KWP_SID -> format==AutocomRecordedFormat.KWP_TRACE
        MiniGapTokenKind.J1939_RECORD -> format in setOf(AutocomRecordedFormat.J1939_DM1,AutocomRecordedFormat.J1939_DM2,
            AutocomRecordedFormat.J1939_CAPTURE,AutocomRecordedFormat.CAN_ENVELOPE_J1939,AutocomRecordedFormat.CAN_WINDOW_J1939)
        MiniGapTokenKind.J1587_RECORD -> format==AutocomRecordedFormat.J1587
        MiniGapTokenKind.UDS_RECORD,MiniGapTokenKind.UDS_NRC -> format in setOf(AutocomRecordedFormat.UDS,AutocomRecordedFormat.UDS_ISOTP,
            AutocomRecordedFormat.CAN_ENVELOPE_UDS,AutocomRecordedFormat.CAN_WINDOW_UDS)
    }
    fun valid(key:MiniGapKey):Boolean =
        key.route.kind==key.vehicle && key.format in AutocomRecordedRouter.formats(key.route) &&
        listOf(key.manufacturer,key.part,key.hardware,key.software).all(::field) &&
        normalizeToken(key.tokenKind,key.token)==key.token &&
        accepts(key.tokenKind,key.format) &&
        (key.tokenKind!=MiniGapTokenKind.J1939_RECORD || when(key.format){
            AutocomRecordedFormat.J1939_DM1 -> key.token.contains(" DM1 ")
            AutocomRecordedFormat.J1939_DM2 -> key.token.contains(" DM2 ")
            else -> true
        }) &&
        (key.reason!=MiniGapReason.UNKNOWN_CODE||key.tokenKind!=MiniGapTokenKind.NONE)
    // Use only parser-produced structured tokens. Never infer ECU identity from a mixed capture.
    fun batchKeys(vehicle:VehicleKind,route:AutocomRecordedRoute,format:AutocomRecordedFormat,
        origin:MiniCaptureOrigin,hints:List<MiniGapHint>):List<MiniGapKey> =
        hints.asSequence().take(MiniDiagnosticHints.LIMIT)
            .filter{it.kind in setOf(MiniGapTokenKind.KWP_SID,MiniGapTokenKind.J1939_RECORD,
                MiniGapTokenKind.J1587_RECORD,MiniGapTokenKind.UDS_RECORD,MiniGapTokenKind.UDS_NRC)}
            .map{h->MiniGapKey(vehicle,route,format,origin,
                if(h.kind==MiniGapTokenKind.UDS_NRC)MiniGapReason.MEMORY_UNAVAILABLE else MiniGapReason.NO_DICTIONARY,
                "","","","",h.kind,h.token)}
            .filter{valid(it)}.distinct().toList()
    // Atomic planning: validate the entire previous snapshot and capacity before
    // constructing any changes. Never discard corrupt or duplicate stored rows.
    // Use one index per batch instead of rescanning every row for every key.
    fun addBatch(existing:List<MiniGapEntry>,keys:List<MiniGapKey>,now:Long):List<MiniGapEntry>? {
        if(keys.isEmpty()||keys.size>MiniDiagnosticHints.LIMIT+1||now<0||keys.any{!valid(it)})return null
        if(existing.size>LIMIT)return null
        val old=LinkedHashMap<MiniGapKey,MiniGapEntry>(existing.size)
        for(row in existing){
            if(!valid(row)||old.put(row.key,row)!=null)return null
        }
        val distinct=keys.distinct()
        if(old.size+distinct.count{it !in old}>LIMIT)return null
        val changed=distinct.map{key->
            val row=old.remove(key)
            if(row==null)MiniGapEntry(key,now,now)
            else row.copy(firstSeen=minOf(row.firstSeen,now),lastSeen=maxOf(row.lastSeen,now),
                occurrences=(row.occurrences.toLong()+1).coerceAtMost(Int.MAX_VALUE.toLong()).toInt())
        }
        // Keep the same newest-first ordering as sequential insertion.
        return changed.asReversed()+old.values
    }
    fun valid(row:MiniGapEntry)=valid(row.key)&&row.firstSeen>=0&&row.lastSeen>=row.firstSeen&&row.occurrences>0
    // Existing keys may still accumulate at capacity; new ones must not evict them.
    fun add(existing:List<MiniGapEntry>,key:MiniGapKey,now:Long):List<MiniGapEntry>? {
        require(valid(key)&&now>=0)
        return addBatch(existing,listOf(key),now)
    }

}
