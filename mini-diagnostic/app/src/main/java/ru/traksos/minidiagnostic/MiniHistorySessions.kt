package ru.traksos.minidiagnostic

import java.io.File
import java.io.RandomAccessFile
import java.text.DateFormat
import java.util.Date

/** Each card is bound to one immutable journal file, never to a make, time or list position. */
internal data class MiniHistorySession(
    val file:File,val started:Long,val stamp:String,val title:String,val detail:String,val searchable:String
)

private val sessionEnd=Regex("""[0-9]+ END ([A-Z0-9_]{1,64})(?: .{0,300})?""")
private val visitTag=Regex("""^VISIT_(V[A-F0-9]{8})_[A-Z0-9_]{1,32} · """)

// The writer reserves 2 KiB for END. Avoid replaying up to 4,000 files to build a menu.
private fun historyEnd(file:File):String=RandomAccessFile(file,"r").use{input->
    val n=minOf(2048L,input.length()).toInt()
    input.seek(input.length()-n)
    val bytes=ByteArray(n)
    input.readFully(bytes)
    val tail=String(bytes,Charsets.UTF_8)
    if(tail.endsWith('\n'))tail.dropLast(1).substringAfterLast('\n') else ""
}

internal fun miniHistorySession(file:File,format:DateFormat):MiniHistorySession? {
    require(file.length() in 1L..AutocomLocalJournal.MAX_BYTES.toLong())
    val prefix=file.bufferedReader().use{it.lineSequence().take(64).toList()}
    val head=prefix.firstOrNull() ?: return null
    val label=when(head.substringAfter(" MODE=")){
        "j1939pilot"->"Блоки автомобиля · J1939"
        "fieldRead"->"Опрос блока"
        "obdCan"->if(prefix.any{"OBD614_YMZ_J1939" in it})"ЯМЗ · J1939" else "Двигатель · OBD"
        "mp3snapshot"->"Actros MP3"
        "scaniaS6"->"Scania"
        "wabcoTebs"->"WABCO TEBS E"
        "btBench"->"Проверка на стенде"
        "knorrTebs"->"Knorr TEBS"
        "addressedblocked"->"Опрос не начат"
        else->return null // Pairing, metadata, etc. are not vehicle diagnostics.
    }
    val date=head.substringAfter("UTC_EPOCH_MS=").substringBefore(' ').toLongOrNull() ?: file.lastModified()
    val stamp=format.format(Date(date))
    val selected=MiniSelectedJournalContext.selected(prefix)
    val end=historyEnd(file)
    val outcome=sessionEnd.matchEntire(end)?.groupValues?.get(1)
    // The operator's selection is only a caption, never evidence for a decoder.
    val recorded=if(outcome==null)"" else end.substringAfter(" | SELECTED ","")
    val caption=recorded.replaceFirst(visitTag,"").trim()
    // VISIT is a convenience for finding related steps only. Even identical
    // labels must not merge replies, terminals or codes across journal files.
    val visit=visitTag.find(recorded)?.groupValues?.get(1)
    val blocked=MiniSelectedJournalContext.blocked(prefix)?.substringBefore(" · причина:")
    val title=selected?.let{it.make+" · "+it.model+" · "+it.yearLabel}
        ?: caption.takeIf{it.isNotEmpty()} ?: label
    val role=selected?.ecu?.let(::miniEquipment)
    val system=role?.let{it.name+" "+it.mark} ?: TruckSystem.entries.firstOrNull{it.name==selected?.system}?.title
    val note=when(outcome){
        null->"Запись прервана"
        "FAILED"->"Опрос не завершён"
        "CANCELLED"->"Опрос отменён"
        "SPP_NO_ECU_DATA"->"Нет подтверждённого ответа"
        "NOT_ATTEMPTED"->blocked.orEmpty()
        else->system.orEmpty()
    }
    val detail=listOfNotNull(note.takeIf(String::isNotBlank),visit?.let{"Опрос "+it}).joinToString(" · ")
    return MiniHistorySession(file,date,stamp,title,detail,
        listOfNotNull(title,stamp,detail,system,label,selected?.label).joinToString(" "))
}

internal const val MINI_HISTORY_PAGE=8
internal fun miniHistoryMatches(rows:List<MiniHistorySession>,query:String):List<MiniHistorySession>{
    val terms=query.trim().split(Regex("\\s+")).filter(String::isNotBlank)
    return if(terms.isEmpty())rows else rows.filter{row->terms.all{row.searchable.contains(it,ignoreCase=true)}}
}

/** Additional, read-only view of positive observations. No inference of zero,
 * completeness, live status or exact ECU identification from saved events. */
internal data class MiniHistoryBlock(val title:String,val source:String,val codes:List<MiniFaultHelp>)

private val snapshotLine=Regex("""[0-9]+ EVENT J1939_SNAPSHOT_V1 (DTC .+)""")
private val archiveHead=Regex("""START UTC_EPOCH_MS=[0-9]{1,19} MODE=(obdCan|fieldRead|j1939pilot)""")
private fun archiveLines(log:String):List<String>{
    if(!archiveHead.matches(log.substringBefore('\n')))return emptyList()
    if(!log.endsWith('\n') || log.contains("\nSTART ") || log.contains("--- SESSION ") ||
        log.contains("TRAKSOS AUTOCOM JOURNAL v1"))return emptyList()
    val lines=log.dropLast(1).lines()
    if(!sessionEnd.matches(lines.last()) || lines.count{sessionEnd.matches(it)}!=1)return emptyList()
    return lines
}

/** Additional lines from the phone's existing offline viewer. A formatted
 * line is never parsed back into a fault, used as identity or counted twice. */
internal fun miniHistoryDetails(log:String):List<String>{
    val lines=archiveLines(log)
    if(lines.isEmpty() || !lines.last().substringAfter(" END ").startsWith("SPP_CONNECTED "))return emptyList()
    val mode=lines.first().substringAfter(" MODE=")
    if(mode !in setOf("fieldRead","obdCan"))return emptyList()
    val tags=lines.mapNotNull{it.substringAfter(" EVENT ","").takeIf(String::isNotBlank)}
    if("TX_FAILED" in tags || "SPP_DISCONNECTED" in tags)return emptyList()
    var pending=false
    for(line in lines){
        when{
            " TX_ATTEMPT " in line->{if(pending)return emptyList();pending=true}
            line.endsWith(" EVENT TX_OK")->{if(!pending)return emptyList();pending=false}
            pending && " RX " in line ->return emptyList()
        }
    }
    if(pending)return emptyList()
    val tk4=mode=="fieldRead" && MiniFieldVisit.row(lines)?.substringAfterLast(',')=="C0253"
    val uds=mode=="fieldRead" && tags.count{it.endsWith("_LIST_RECEIVED")}==1 &&
        (MiniUdsSession.CONFIRMED in tags || MercedesCanOem.confirmed in tags)
    val obd=mode=="obdCan" && tags.count{it=="OBD614_PID00_OK"}==1
    if(!tk4 && !uds && !obd)return emptyList()
    val replay=runCatching{MiniRecordedFile.read(log.byteInputStream())}.getOrNull() ?: return emptyList()
    if(replay.sessions!=1 || replay.skipped!=0)return emptyList()
    val lists=replay.rows.filter{it.state==MiniRecordedExchange.State.LIST}
    if(!obd && lists.size!=1)return emptyList()
    return lists.mapNotNull{row->
        val relevant=when{
            tk4 -> row.title.startsWith("Isuzu · TK4-24") && row.detail.endsWith("C0253")
            uds -> row.title.startsWith("UDS · ")
            else -> row.title.startsWith("ISO 15765-4")
        }
        if(relevant)"Отдельный ответ в записи · "+row.title+"\n"+row.detail else null
    }
}

internal fun miniHistoryBlocks(log:String):List<MiniHistoryBlock>{
    val lines=archiveLines(log)
    if(lines.isEmpty())return emptyList()
    if(lines.first().endsWith(" MODE=obdCan")){
        val fields=MiniVisitBlocks.rows(lines).map{it.split(',')}
            .filter{it[7]=="OBSERVED" && it[9].isNotBlank()}
        if(fields.isEmpty())return emptyList()
        val names=MiniObdCan.descriptions(MiniObdVehicle.FIELD_AUTO,fields.map{it[9]})
        val codes=fields.map{r->
            val status=if(r[6]=="STORED")"Сохранённая в записи" else "Ожидала подтверждения при чтении"
            val base=MiniFaultPresentation.unknown(r[9],status,TruckSystem.ENGINE)
            names[r[9]]?.let{name->base.copy(title=name,meaning="Расшифровка OBD",
                source="Встроенный справочник OBD")} ?: base
        }
        return listOf(MiniHistoryBlock("Двигатель и выбросы","OBD",codes))
    }
    if(!lines.first().endsWith(" MODE=j1939pilot"))return emptyList()
    val parts=lines.mapNotNull{line->
        val snapshot=snapshotLine.matchEntire(line)?.groupValues?.get(1) ?: return@mapNotNull null
        J1939DtcSnapshotLog.validatedParts(snapshot) ?: return emptyList()
    }
    // Validate the group before presenting any of its pages as observations.
    // Repeated codes at different positions are valid, duplicate pages are not.
    for(group in parts.groupBy{it[1] to it[2]}.values){
        val summary=group.first()
        if(summary.size!=6 || group.drop(1).any{it.size!=9})return emptyList()
        val bySource=group.drop(1).groupBy{it[3].toInt()}
        if(bySource.size!=(summary[4].toIntOrNull() ?: 0))return emptyList()
        for(pages in bySource.values){
            var offset=0
            for((index,part) in pages.withIndex()){
                if(part.subList(4,7)!=pages.first().subList(4,7))return emptyList()
                if(part[8].isBlank() && (index!=0 || pages.size>1))return emptyList()
                if((part[8].toIntOrNull() ?: 0)!=offset)return emptyList()
                if(part[7]!="-")offset+=part[7].count{it==','}+1
            }
        }
    }
    val replies=linkedMapOf<Pair<String,Int>,MutableList<MiniFaultHelp>>()
    for(fields in parts){
        if(fields.size!=9 || fields[7]=="-")continue
        val sa=fields[3].toInt()
        val codes=replies.getOrPut(fields[1] to sa){mutableListOf()}
        for(token in fields[7].split(',')){
            val (spn,fmi,oc)=token.split('/')
            val status=if(fields[2]=="DM1")"В записи активных · кандидат" else "В записи сохранённых · кандидат"
            val help=MiniFaultPresentation.j1939(spn.toInt(),fmi.toInt(),miniScanSystem(sa),status)
            codes.add(if(oc=="-")help else help.copy(plain=help.plain+"\nСчётчик в записи · "+oc))
        }
    }
    return replies.map{(key,codes)->
        val (route,sa)=key
        val channel=CdpJ1939Route.entries.firstOrNull{it.name==route}?.label ?: CdpJ1939Eobd.LABEL
        val address=sa.toString(16).uppercase().padStart(2,'0')
        MiniHistoryBlock(miniSourceTitle(sa),"J1939 · SA "+address+" · "+channel,codes)
    }
}
