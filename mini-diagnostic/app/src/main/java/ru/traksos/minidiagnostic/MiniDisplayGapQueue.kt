package ru.traksos.minidiagnostic

// Separate local namespace: a printed code is not an electronic DTC.
// Keep the original edition and spelling, without cross-family fallback.
internal data class MiniDisplayGapKey(val edition:DisplayReferenceEdition,val targetId:String?,
    val code:String,val status:DisplayBatchStatus)
internal data class MiniDisplayGapEntry(val key:MiniDisplayGapKey,val first:Long,val last:Long,val observations:Int)
internal object MiniDisplayGapQueue {
    const val LIMIT=100
    // Deliberately limited technical labels; no arbitrary comments or long
    // identifiers, VIN, serial number, raw PDU or full capture.
    fun safeCode(s:String):Boolean=s.length in 1..32&&s==s.trim()&&
        s.matches(Regex("[A-Za-zА-Яа-яЁё0-9][A-Za-zА-Яа-яЁё0-9 ./_№-]*"))&&
        s.split(Regex("[ ./_№-]+")).all{it.length<=12}&&
        s.any{it in '0'..'9'}
    fun valid(key:MiniDisplayGapKey):Boolean=key.status!=DisplayBatchStatus.EXACT_REFERENCE&&safeCode(key.code)&&
        (key.targetId==null||key.edition in ReferenceSelection.forTarget(key.targetId))
    fun valid(row:MiniDisplayGapEntry)=valid(row.key)&&row.first>=0&&row.last>=row.first&&row.observations>0
    fun plan(report:DisplayBatchReport,targetId:String?):List<MiniDisplayGapKey>{
        if(report.outsideSelectedFamily||(targetId!=null&&report.edition !in ReferenceSelection.forTarget(targetId)))return emptyList()
        return report.rows.map{MiniDisplayGapKey(report.edition,targetId,it.code,it.status)}
            .filter(::valid).distinct()
    }
    fun add(existing:List<MiniDisplayGapEntry>,keys:List<MiniDisplayGapKey>,now:Long):List<MiniDisplayGapEntry>?{
        if(now<0||keys.isEmpty()||keys.size>DisplayReferenceBatch.MAX_LINES||
            keys.any{!valid(it)}||existing.size>LIMIT||existing.any{!valid(it)}||
            existing.distinctBy{it.key}.size!=existing.size)return null
        val rows=existing.associateBy{it.key}.toMutableMap()
        for(key in keys.distinct()){
            val old=rows[key]
            if(old==null&&rows.size>=LIMIT)return null
            rows[key]=if(old==null)MiniDisplayGapEntry(key,now,now,1) else old.copy(
                first=minOf(old.first,now),last=maxOf(old.last,now),
                observations=(old.observations.toLong()+1).coerceAtMost(Int.MAX_VALUE.toLong()).toInt())
        }
        return rows.values.sortedByDescending{it.last}
    }
}
