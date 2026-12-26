package ru.traksos.minidiagnostic

/** Presentation only. Catalogue addresses can fill the queue, never the received rows. */
internal enum class MiniBlockPhase(val caption:String) {
    WAITING("В очереди"), SKIPPED("Не проверен"), READING("Идёт опрос"),
    REFUSED("Отказ в чтении"), NO_DATA("Нет данных ЭБУ"), UNCONFIRMED("Ответ не подтверждён"),
    LINK("Ответил · проверена только связь"), INCOMPLETE("Ответил · список неполный"),
    FAULTS("Ответил · есть коды"), CLEAR("Ответил · ошибок нет")
}
internal data class MiniBlockItem(
    val id:String, val title:String, val block:MiniScanBlock?, val phase:MiniBlockPhase,
    val earlier:Boolean, val catalog:Boolean
) {
    val noAnswer get()=phase==MiniBlockPhase.NO_DATA || phase==MiniBlockPhase.UNCONFIRMED
    val hasCodes get()=!block?.codes.isNullOrEmpty()
}
internal enum class MiniBlockFilter(val label:String) {
    ALL("Все"), CODES("С кодами"), MISSING("Без ответа");
    fun includes(item:MiniBlockItem)=when(this){
        ALL -> true
        CODES -> item.hasCodes
        MISSING -> item.noAnswer
    }
}
internal data class MiniBlockBoard(
    val items:List<MiniBlockItem>, val answered:Int, val read:Int, val codes:Int,
    val title:String, val plannedCount:Int, val current:String?, val previous:Boolean, val total:Int
)

internal fun miniBlockPhase(row:MiniScanBlock?, active:Boolean, reading:Boolean):MiniBlockPhase=when{
    row==null -> when { active -> MiniBlockPhase.READING; reading -> MiniBlockPhase.WAITING; else -> MiniBlockPhase.SKIPPED }
    row.refused || (row.id.startsWith("S6_") && row.title.endsWith("отказ открытия")) -> MiniBlockPhase.REFUSED
    row.listRead -> if(row.codes.isEmpty())MiniBlockPhase.CLEAR else MiniBlockPhase.FAULTS
    row.responded && row.linkOnly -> MiniBlockPhase.LINK
    row.responded -> MiniBlockPhase.INCOMPLETE
    row.readNote==CdpReadObservation.NO_DATA.label -> MiniBlockPhase.NO_DATA
    active -> MiniBlockPhase.READING
    reading && '/' in row.id -> MiniBlockPhase.WAITING
    else -> MiniBlockPhase.UNCONFIRMED
}

internal fun miniBlockBoard(
    rows:List<MiniScanBlock>, planned:List<Pair<String,String>>, currentId:String?, reading:Boolean,
    previous:Boolean, interest:TruckSystem?=null, oldIds:Set<String> = emptySet()
):MiniBlockBoard {
    val byId=rows.associateBy{it.id}
    val plan=if(previous && rows.any{row->planned.none{it.first==row.id}})emptyMap() else planned.toMap()
    val active=currentId.takeIf{reading && !previous}
    val all=(plan.keys+byId.keys).map{id->
        val row=byId[id]
        val catalog=row==null || (row.id.startsWith("S6_") && !row.responded && id in plan)
        val label=if(catalog)plan.getValue(id).removePrefix("По каталогу · ").removeSuffix(" · "+id.removePrefix("S6_"))
            else requireNotNull(row).displayTitle(rows)
        val old=previous || id in oldIds
        MiniBlockItem(id,label,row,miniBlockPhase(row,!old && active==id,reading && !old),old,catalog)
    }
    // A repeat may keep other blocks for comparison. Their counts belong to the older attempt.
    val counted=all.filter{previous || !it.earlier}
    val observed=counted.mapNotNull{it.block}
    val read=observed.count{it.listRead}
    val answered=observed.count{it.responded && !it.refused}
    val codes=observed.sumOf{it.codes.size}
    val title=when {
        previous -> "Предыдущее чтение"
        reading -> "Идёт опрос"
        counted.isEmpty() -> "Нет данных ЭБУ"
        read==0 && answered==0 -> "Нет подтверждённых ответов"
        read==0 && observed.all{it.linkOnly} -> "Проверка связи"
        read<counted.size -> "Частичное чтение"
        plan.isEmpty() -> "Результаты по блокам"
        else -> "Чтение завершено"
    }
    // Keep positions stable during polling. Afterward surface readable faults first.
    val sorted=if(reading)all else all.sortedWith(compareBy<MiniBlockItem>{it.earlier}
        .thenByDescending{it.block?.matchesInterest(interest)==true}
        .thenByDescending{it.hasCodes}.thenByDescending{it.block?.responded==true}
        .thenBy{it.block==null})
    return MiniBlockBoard(sorted,answered,read,codes,title,plan.keys.count{it !in oldIds || previous},
        all.firstOrNull{it.id==active && !it.earlier}?.title,previous,counted.size)
}

internal fun miniBlockLinkText(ui:MiniConnectionUi?):String=when{
    ui==null -> "Связь не проверена"
    ui.transportBlocked -> "Отключение не подтверждено"
    ui.ecu.contains("ДЕМО") -> "Демо · без связи"
    ui.bluetoothHealth==MiniBluetoothHealth.OFF -> "Bluetooth выключен"
    ui.bluetoothHealth==MiniBluetoothHealth.PERMISSION_REQUIRED -> "Нужен доступ к Bluetooth"
    ui.bluetoothHealth==MiniBluetoothHealth.PAIRING_LOST -> "Сопряжение потеряно"
    ui.bluetoothHealth==MiniBluetoothHealth.UNSUPPORTED -> "Bluetooth недоступен"
    ui.bluetoothHealth!=MiniBluetoothHealth.READY -> "Связь не проверена"
    ui.tone==MiniConnectionTone.OPEN && !ui.historical -> "Подключён"
    ui.tone==MiniConnectionTone.WORKING -> "Подключение…"
    else -> "Не подключён"
}

internal fun miniScaniaPlan()=ScaniaS6.addresses().map{"S6_"+it to ScaniaS6.candidateTitle(it)}

/** Never let an interrupted session imply a confirmed negative DM1 or DM2. */
internal fun MiniScanBlock.interruptedList():MiniScanBlock {
    fun uncertain(value:String?)=if(value=="нет")"результат не подтверждён" else value
    return copy(complete=false,activeResult=uncertain(activeResult),storedResult=uncertain(storedResult))
}

/** Read-only projection for a selected SAE attempt that has a separate confirmation screen. */
internal data class MiniSelectedBlockView(val session:Long,val rows:List<MiniScanBlock> = emptyList(),val previous:Boolean=false,val notice:String=""){
    fun merge(incoming:List<MiniScanBlock>,transportIssue:Boolean=false):MiniSelectedBlockView {
        val next=(rows+incoming).associateBy{it.id}.values.toList()
        return copy(rows=if(transportIssue)next.map{it.interruptedList()} else next,
            notice=if(transportIssue)"Связь прервана. Списки ошибок не подтверждены." else notice)
    }
    fun finish(reply:MiniBenchResult):MiniSelectedBlockView {
        val result=merge(reply.blocks,reply.transportIssue)
        return result.copy(notice=buildList{
            if(reply.transportIssue)add(result.notice)
            else if(reply.outcome!=MiniBenchOutcome.SPP_CONNECTED)add("Опрос не завершён. Показаны полученные ответы.")
            if(reply.journalIssue)add("Не удалось сохранить журнал полностью.")
        }.joinToString(" "))
    }
    fun visible(exact:Boolean,selectedSession:Long?,liveSession:Long):List<MiniScanBlock> =
        if(exact && session>0 && session==selectedSession && session==liveSession)rows else emptyList()
}

internal data class MiniBlockSnapshot(
    val rows:List<MiniScanBlock>,val plan:List<Pair<String,String>> = emptyList(),val current:String?=null,
    val previous:Boolean=false,val oldIds:Set<String> = emptySet(),val notice:String=""
)
