package ru.traksos.minidiagnostic

enum class TruckResearchReason(val title:String) {
    NO_PROFILE("Нет подтверждённого профиля"),
    NO_REPLY("Нет ответа в исходной записи"),
    PARTIAL_REPLY("Получен частичный ответ"),
    UNKNOWN_CODE("Код не расшифрован")
}
data class TruckResearchEntry(val key:TruckEcuProfileKey,val reason:TruckResearchReason,
    val lastSeenMs:Long,val occurrences:Int=1)

// Pure bounded queue of manually reported research gaps, never evidence of live diagnostics.
object TruckResearchQueue {
    const val LIMIT=100
    fun add(existing:List<TruckResearchEntry>,key:TruckEcuProfileKey,reason:TruckResearchReason,now:Long):List<TruckResearchEntry> {
        require(now>=0)
        val fields=listOf(key.configuration.maker,key.configuration.family,key.configuration.generation,key.ecuPart,
            key.ecuHardware,key.ecuSoftware,key.adapterModel,key.adapterFirmware,key.cableId)
        require(fields.all { it.length<=96 && it.none { c->c.isISOControl() } })
        require(key.configuration.maker.isNotBlank() && key.configuration.family.isNotBlank())
        val old=existing.firstOrNull { it.key==key && it.reason==reason }
        val count=if(old==null) 1 else (old.occurrences.toLong()+1).coerceIn(1,Int.MAX_VALUE.toLong()).toInt()
        return (listOf(TruckResearchEntry(key,reason,maxOf(now,old?.lastSeenMs?:0),count))+
            existing.filterNot { it.key==key && it.reason==reason }).take(LIMIT)
    }
}
