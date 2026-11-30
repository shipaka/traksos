package ru.traksos.minidiagnostic

import java.util.Locale

enum class MiniGapReason(val title:String){
    UNKNOWN_CODE("Блок известен, код не расшифрован"),
    MEMORY_UNAVAILABLE("Блок отвечает, память ошибок недоступна"),
    UNKNOWN_ECU("Неизвестный блок / частичный ответ"),
    NO_DICTIONARY("Нет справочника для системы")
}
enum class MiniGapTokenKind(val title:String){ NONE("Без кода"), DTC("Код ошибки"), KWP_SID("Сервис KWP") }
data class MiniGapHint(val kind:MiniGapTokenKind,val token:String)
data class MiniGapKey(val vehicle:VehicleKind,val route:AutocomRecordedRoute,val format:AutocomRecordedFormat,
    val origin:MiniCaptureOrigin,val reason:MiniGapReason,val manufacturer:String,val part:String,
    val hardware:String,val software:String,val tokenKind:MiniGapTokenKind,val token:String)
data class MiniGapEntry(val key:MiniGapKey,val firstSeen:Long,val lastSeen:Long,val occurrences:Int=1)

object MiniGapQueue {
    const val LIMIT=100
    private fun field(s:String):Boolean=s.length<=48 && s==s.trim() &&
        s.all{it.isLetterOrDigit()||it in " .-/+_()"}
    fun normalizeToken(kind:MiniGapTokenKind,raw:String):String? {
        if(raw.length>48||raw.any{it.isISOControl()})return null
        val s=raw.trim().uppercase(Locale.ROOT).replace(Regex(" +")," ")
        return when(kind){
            MiniGapTokenKind.NONE -> s.takeIf{it.isEmpty()}
            MiniGapTokenKind.KWP_SID -> s.takeIf{it.matches(Regex("(TX|RX|NRC ДЛЯ SID) [0-9A-F]{2}"))}
            // Printed DTC, legacy code or composite SPN/FMI; preserve punctuation and leading zeros.
            MiniGapTokenKind.DTC -> s.takeIf{it.length in 1..48 && it.matches(Regex("[A-Z0-9][A-Z0-9 ./_-]*"))}
        }
    }
    fun valid(key:MiniGapKey):Boolean =
        key.route.kind==key.vehicle && key.format in AutocomRecordedRouter.formats(key.route) &&
        listOf(key.manufacturer,key.part,key.hardware,key.software).all(::field) &&
        normalizeToken(key.tokenKind,key.token)==key.token &&
        (key.tokenKind!=MiniGapTokenKind.KWP_SID||key.format==AutocomRecordedFormat.KWP_TRACE) &&
        (key.reason!=MiniGapReason.UNKNOWN_CODE||key.tokenKind!=MiniGapTokenKind.NONE)
    fun valid(row:MiniGapEntry)=valid(row.key)&&row.firstSeen>=0&&row.lastSeen>=row.firstSeen&&row.occurrences>0
    // Do not silently evict unresolved cases. Existing keys may still accumulate at capacity.
    fun add(existing:List<MiniGapEntry>,key:MiniGapKey,now:Long):List<MiniGapEntry>? {
        require(valid(key)&&now>=0)
        val rows=existing.filter{valid(it)}.distinctBy{it.key}.take(LIMIT)
        val old=rows.firstOrNull{it.key==key}
        if(old==null&&rows.size>=LIMIT)return null
        val next=if(old==null)MiniGapEntry(key,now,now)
            else old.copy(firstSeen=minOf(old.firstSeen,now),lastSeen=maxOf(old.lastSeen,now),
                occurrences=(old.occurrences.toLong()+1).coerceAtMost(Int.MAX_VALUE.toLong()).toInt())
        return listOf(next)+rows.filterNot{it.key==key}
    }
}
