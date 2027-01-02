package ru.traksos.minidiagnostic

/** Projection of ONE local journal. No connection state, live selections or transport callbacks. */
internal data class MiniSavedReading(
    val vehicle:String,val blocks:List<MiniScanBlock>,val partial:Boolean
){
    val plan=blocks.map{it.id to it.title}
    // Only the responses in this recording are evidence for the archived vehicle.
    // The address list is the poll plan, not an inventory or a completeness target.
    private val board=miniBlockBoard(blocks,plan,null,false,false,incomplete=partial)
    val items=board.items
    val summary=if(partial)"Сеанс записан не полностью" else board.title
}

internal data class MiniLocalReview(val technical:List<String>,val saved:MiniSavedReading?)
internal const val miniClosedEmpty="В этом блоке список пуст. Весь опрос не завершён."

private fun MiniFamilyHistory.ScaniaArchive.visibleBlocks():List<MiniScanBlock> {
    if(!connected)return emptyList()
    return blocks.mapNotNull{row->
        // starting() runs before the first matching frame. A truncated recording
        // can stop right there, with no evidence of any attempted ECU exchange.
        val refusal=row.refused || row.title.endsWith("отказ открытия")
        if(!row.responded && !refusal && row.readNote!=CdpReadObservation.NO_DATA.label &&
            row.codes.isEmpty() && row.title=="ЭБУ "+row.id.removePrefix("S6_"))return@mapNotNull null
        val closedBeforeStop=safeScope && terminal in setOf("CANCELLED","FAILED") && row.listRead
        val empty=row.codes.isEmpty()
        val accepted=row.listRead && (clean || closedBeforeStop)
        // Keep the codes when the tail is damaged. The old parser is the
        // authority for matching a reference to a confirmed, closed block.
        row.copy(complete=accepted,refused=refusal,oemReference=reference(row),readNote=when{
            closedBeforeStop && empty -> miniClosedEmpty
            !accepted && empty && row.responded && row.readNote==null -> "Отсутствие ошибок не подтверждено."
            else -> row.readNote
        })
    }
}

internal fun miniSavedReading(log:String):MiniLocalReview{
    val header=log.substringBefore('\n')
    val scania=header.endsWith(" MODE=scaniaS6")
    val actros=header.endsWith(" MODE=mp3snapshot")
    if(!scania && !actros)return MiniLocalReview(BluetoothReadingReview.rows(log),null)
    if(log.contains("--- SESSION ") || log.contains("TRAKSOS AUTOCOM JOURNAL v1") || log.contains("\nSTART "))
        return MiniLocalReview(listOf("Ожидался один локальный сеанс"),null)
    val context=MiniSelectedJournalContext.selected(log.lineSequence().take(64).toList())
    val blocks:List<MiniScanBlock>
    val partial:Boolean
    val report:List<String>
    if(scania){
        var replay:MiniFamilyHistory.ScaniaArchive?=null
        report=MiniFamilyHistory.review(log){replay=it}
        val snapshot=replay ?: return MiniLocalReview(report,null)
        blocks=snapshot.visibleBlocks()
        partial=!snapshot.fullyReplayed
    }else{
        val (text,block)=BluetoothReadingReview.localResult(log)
        report=text
        if(block==null)return MiniLocalReview(report,null)
        blocks=listOf(block)
        partial=!block.complete && !block.linkOnly
    }
    if(blocks.isEmpty() || blocks.distinctBy{it.id}.size!=blocks.size)return MiniLocalReview(report,null)
    // The operator's choice is a caption, never a source of ECU identities.
    val vehicle=context?.takeIf{c->
        (if(scania)c.make=="Scania" else c.make=="Mercedes-Benz" && c.model=="Actros MP3") &&
            (c.ecu==null || blocks.singleOrNull()?.id==c.ecu)
    }?.let{it.make+" · "+it.model+" · "+it.yearLabel} ?: if(scania)"Scania" else "Mercedes-Benz · Actros MP3"
    return MiniLocalReview(report,MiniSavedReading(vehicle,blocks,partial))
}

internal data class MiniSavedHit(val item:MiniBlockItem,val index:Int?=null)

/** Search the displayed system and actual code, not bytes, frame numbers, dates
 * or text of some other block. Preserve duplicate occurrences by list position. */
internal fun miniSavedHits(items:List<MiniBlockItem>,query:String):List<MiniSavedHit>{
    val term=query.trim().replace(Regex("\\s+")," ")
    if(term.isBlank())return emptyList()
    val codeTerm=if(term.startsWith("код ",ignoreCase=true))term.drop(4).trim() else term
    val systemSearch=term.any{it.isLetter()} && !term.startsWith("код ",ignoreCase=true)
    return buildList{
        for(item in items){
            val row=item.block ?: continue
            val role=miniEquipment(item.id)
            if(systemSearch && listOfNotNull(item.driverTitle(),role?.name,role?.mark).any{it.contains(term,true)})
                add(MiniSavedHit(item))
            row.codes.forEachIndexed{index,raw->
                val number=raw.substringBefore('\n').substringAfterLast(' ')
                if(codeTerm.isNotBlank() && number.contains(codeTerm,ignoreCase=true))add(MiniSavedHit(item,index))
            }
        }
    }
}
