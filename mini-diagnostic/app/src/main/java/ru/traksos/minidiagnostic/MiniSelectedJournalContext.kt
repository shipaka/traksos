package ru.traksos.minidiagnostic

import java.nio.ByteBuffer
import java.nio.charset.CodingErrorAction

/** Human-readable operator selection from bounded journal tags, not an ECU identification. */
internal object MiniSelectedJournalContext {
    private val timed=Regex("[0-9]{1,19} EVENT ([A-Z0-9_]{1,64})")
    private val blockedHead=Regex("START UTC_EPOCH_MS=([0-9]{1,19}) MODE=addressedblocked")
    private val blockedEnd=Regex("([0-9]{1,19}) END NOT_ATTEMPTED (.{1,300})")
    private val automaticBlocked=Regex("([A-Z0-9_]{1,48}) HD_CLUES=([0-9]{1,10}) (.{1,300})")
    private val trailerBlocked=Regex("(WABCO_TEBS|KNORR_TEBS) (.{1,300})")
    data class Selection(val make:String,val model:String,val year:Int?,val system:String,val mode:String,val ecu:String?,
                         val span:IntRange?=null) {
        val yearLabel get()=span?.let(MiniConnectionYears::label) ?: year.toString()
        val label:String get()=listOfNotNull(make,model,yearLabel,
            TruckSystem.entries.firstOrNull{it.name==system}?.title,
            if(mode=="SCANIA_PGR7")"7 блоков" else if(mode=="SCANIA_OEM")ecu?.let{"ЭБУ "+it.removePrefix("S6_")} else ecu).joinToString(" · ")
    }
    /** Local unsent recordings from all three journal writers. Exactly two
     * bounded rows, never transport evidence; preserve the old context label. */
    fun blocked(lines:List<String>):String? {
        if(lines.size!=2 || lines.any{row->row.any(Char::isISOControl)})return null
        val start=blockedHead.matchEntire(lines[0])?:return null
        if(start.groupValues[1].toLongOrNull()==null)return null
        val end=blockedEnd.matchEntire(lines[1])?:return null
        if(end.groupValues[1].toLongOrNull()==null)return null
        val detail=end.groupValues[2]
        automaticBlocked.matchEntire(detail)?.let{match->
            val context=match.groupValues[3]
            if(match.groupValues[2].toIntOrNull()==null || context.isBlank())return null
            return context+" · причина: "+match.groupValues[1]
        }
        // Do not mistake a malformed automatic record for a legacy refusal.
        val legacy="NO_CONFIRMED_ADDRESSED_PROFILE "
        if(detail.startsWith(legacy)){
            val context=detail.removePrefix(legacy)
            return context.takeIf{it.isNotBlank() && !it.startsWith("HD_CLUES")}
        }
        return trailerBlocked.matchEntire(detail)?.takeIf{it.groupValues[2].isNotBlank()}?.value
    }
    fun selected(lines:List<String>):Selection? {
        val header=lines.firstOrNull()?:return null
        val transport=header.substringAfter(" MODE=","")
        if(transport !in setOf("j1939pilot","mp3snapshot","scaniaS6"))return null
        if(transport=="scaniaS6" && !Regex("START UTC_EPOCH_MS=[0-9]{1,19} MODE=scaniaS6").matches(header))return null
        val events=lines.drop(1).takeWhile{timed.matches(it)}.map { timed.matchEntire(it)!!.groupValues[1] }
        val start=events.indexOf("SELECTED_READ_V1")
        val end=events.indexOf("SELECTED_READ_COMPLETE")
        if(start !in 0..1||end<=start|| events.count{it=="SELECTED_READ_V1"}!=1||
            events.count{it=="SELECTED_READ_COMPLETE"}!=1)return null
        // At most the earlier MP3 selection event can precede the tagged selection.
        if(start==1&&(transport=="scaniaS6"||!events[0].startsWith("SELECTED_MP3_")))return null
        val tags=events.subList(start+1,end)
        val remaining=tags.toMutableList()
        fun field(key:String):String? {
            val prefix="SEL_${key}_"
            val rows=remaining.filter{it.startsWith(prefix)}
            if(rows.isEmpty()||rows.size>16)return null
            val bytes=mutableListOf<Byte>()
            for((i,row) in rows.withIndex()){
                val expected=prefix+i.toString().padStart(3,'0')+"_"
                if(!row.startsWith(expected))return null
                val hex=row.removePrefix(expected)
                if(hex.length !in 2..40||hex.length%2!=0||hex.any{it !in "0123456789ABCDEF"}||
                    (i<rows.lastIndex&&hex.length!=40))return null
                bytes+=hex.chunked(2).map{it.toInt(16).toByte()}
            }
            remaining.removeAll(rows.toSet())
            return runCatching { Charsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes.toByteArray())).toString() }
                .getOrNull()?.takeIf{it.isNotBlank()&&it.length<=256&&it.none(Char::isISOControl)}
        }
        fun one(prefix:String):String? {
            val row=remaining.singleOrNull{it.startsWith(prefix)} ?: return null
            remaining.remove(row)
            return row.removePrefix(prefix)
        }
        val make=field("MAKE")?:return null
        val model=field("MODEL")?:return null
        val rangeTag=one("SEL_RANGE_")
        val span=rangeTag?.let {
            if(!Regex("[0-9]{4}_[0-9]{4}").matches(it))return null
            val first=it.take(4).toInt()
            val last=it.takeLast(4).toInt()
            if(first !in 1990..2026 || last !in first+1..2026)return null
            first..last
        }
        val year=if(span!=null)null else one("SEL_YEAR_")?.toIntOrNull()?.takeIf{it in 1990..2026}?:return null
        val years=span ?: requireNotNull(year).let{it..it}
        val system=one("SEL_SYSTEM_")?.takeIf{it=="NETWORK"||TruckSystem.entries.any{s->s.name==it}}?:return null
        val mode=one("SEL_MODE_")?:return null
        val ecu=one("SEL_ECU_")
        if(remaining.isNotEmpty())return null
        if(transport=="j1939pilot" && (mode!="J1939_NETWORK"||ecu!=null))return null
        if(transport=="mp3snapshot" && (mode !in setOf("ADDRESSED_LINK","ADDRESSED_LIST") ||
                ecu==null || AddressedFaultProfile.entries.none{it.name==ecu}))return null
        if(transport=="scaniaS6"){
            val seven=mode=="SCANIA_PGR7"
            if((!seven && mode!="SCANIA_OEM") || years.any{!ScaniaS6.supports(make,model,it)})return null
            if(seven && (ecu!=null || system!="NETWORK"))return null
            if(ecu!=null && (!ecu.startsWith("S6_")||!ScaniaS6.acceptsAddress(ecu.removePrefix("S6_"))))return null
            // The context remains recoverable even if the process dies immediately
            // after COMPLETE. If route metadata is present, it may not contradict it.
            val tail=events.drop(end+1)
            val yearTag="SCANIA_"+(rangeTag?.let{"RANGE_"+it} ?: year.toString())+"_CAN250"
            val routeTagsAllowed=if(seven)setOf("SCANIA_ROUTES_7") else if(ecu==null)setOf("SCANIA_ROUTES_27","SCANIA_ROUTES_26","SCANIA_ROUTES_8") else setOf("SCANIA_ROUTES_1")
            val yearTags=tail.filter{it.startsWith("SCANIA_")&&it.endsWith("_CAN250")}
            val routeTags=tail.filter{it.startsWith("SCANIA_ROUTES_")}
            if(yearTags.isNotEmpty()&&yearTags!=listOf(yearTag) ||
                routeTags.isNotEmpty()&&routeTags.singleOrNull() !in routeTagsAllowed)return null
        }
        return Selection(make,model,year,system,mode,ecu,span)
    }
}
