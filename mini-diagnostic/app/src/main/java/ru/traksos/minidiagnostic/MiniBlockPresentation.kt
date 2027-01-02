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
    val earlier:Boolean, val catalog:Boolean,
    val peers:Map<String,List<MiniFaultOrigin>> = emptyMap(),
    val option:Boolean=false,val seenBefore:Boolean=false
) {
    val noAnswer get()=phase==MiniBlockPhase.NO_DATA || phase==MiniBlockPhase.UNCONFIRMED
    val hasCodes get()=!block?.codes.isNullOrEmpty()
}
internal enum class MiniBlockFilter(val label:String) {
    ALL("Все"), CODES("С ошибками"), MISSING("Без ответа"), OPTIONS("Оснащение");
    fun includes(item:MiniBlockItem)=when(this){
        ALL -> !item.option
        CODES -> item.hasCodes
        MISSING -> item.noAnswer && !item.option
        OPTIONS -> item.option
    }
}
internal data class MiniBlockBoard(
    val items:List<MiniBlockItem>, val answered:Int, val read:Int, val codes:Int,
    val title:String, val plannedCount:Int, val current:String?, val previous:Boolean, val total:Int,
    val linkCheckCount:Int=0, val incomplete:Boolean=false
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
    previous:Boolean, interest:TruckSystem?=null, oldIds:Set<String> = emptySet(),
    linkChecks:Set<String> = emptySet(), incomplete:Boolean=false,
    known:Set<String> = emptySet(),gearbox:MiniGearbox=MiniGearbox.UNKNOWN
):MiniBlockBoard {
    val byId=rows.associateBy{it.id}
    val plan=if(previous && rows.any{row->planned.none{it.first==row.id}})emptyMap() else planned.toMap()
    val active=currentId.takeIf{reading && !previous}
    val peers=if(previous)emptyMap() else MiniFaultOrigins.peers(byId.values.toList(),oldIds)
    val raw=(plan.keys+byId.keys).map{id->
        val row=byId[id]
        val catalog=row==null || (row.id.startsWith("S6_") && !row.responded && id in plan)
        val label=if(catalog)miniEquipment(id)?.name ?: plan.getValue(id).removePrefix("По каталогу · ").removeSuffix(" · "+id.removePrefix("S6_"))
            else requireNotNull(row).displayTitle(rows)
        val old=previous || id in oldIds
        MiniBlockItem(id,label,row,miniBlockPhase(row,!old && active==id,reading && !old),old,catalog,if(old)emptyMap() else peers)
    }
    val all=if(reading)raw else miniEquipmentScope(raw,known,previous)
    // A repeat may keep other blocks for comparison. Their counts belong to the older attempt.
    val counted=all.filter{previous || !it.earlier}
    val observed=counted.mapNotNull{it.block}
    val linkCount=counted.count{it.id in plan && it.id in linkChecks}
    val read=observed.count{it.listRead && it.id !in linkChecks}
    val answered=observed.count{it.responded && !it.refused}
    val codes=observed.sumOf{it.codes.size}
    val options=counted.count{it.option}
    val gearMissing=gearbox==MiniGearbox.ROBOT && !reading && !previous &&
        miniReadAttention(counted,gearbox).gearboxQuestion
    val partial=incomplete || gearMissing || read<counted.size-linkCount-options ||
        counted.any{it.id in linkChecks && it.phase!=MiniBlockPhase.LINK}
    val title=when {
        previous -> "Предыдущее чтение"
        reading -> "Идёт опрос"
        counted.isEmpty() -> "Нет данных ЭБУ"
        read==0 && answered==0 -> "Нет подтверждённых ответов"
        read==0 && observed.all{it.linkOnly} -> "Проверка связи"
        partial -> "Частичное чтение"
        options>0 -> "Результаты опроса"
        plan.isEmpty() -> "Результаты по блокам"
        else -> "Чтение завершено"
    }
    // Keep positions stable during polling. Afterward surface readable faults first.
    val sorted=if(reading)all else all.sortedWith(compareBy<MiniBlockItem>{it.earlier}
        .thenByDescending{it.block?.matchesInterest(interest)==true}
        .thenByDescending{it.hasCodes}.thenByDescending{it.block?.responded==true}
        .thenBy{it.block==null})
    return MiniBlockBoard(sorted,answered,read,codes,title,plan.keys.count{it !in oldIds || previous},
        all.firstOrNull{it.id==active && !it.earlier}?.title,previous,counted.size,linkCount,partial)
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
    val previous:Boolean=false,val oldIds:Set<String> = emptySet(),val notice:String="",
    val linkChecks:Set<String> = emptySet(),val incomplete:Boolean?=null,
    val known:Set<String> = emptySet()
)

/** One occurrence in one response. Equal DTC numbers remain distinct, including on the same ECU. */
internal data class MiniDriverFault(
    val blockId:String,val index:Int,val code:String,val status:String,val description:String,
    val action:String,val referenceOnly:Boolean,val ambiguous:Boolean,val technical:String,
    val origin:MiniFaultOrigin?=null
)
internal fun miniFaultCount(n:Int)=n.toString()+" "+when{
    n%100 in 11..14 -> "ошибок"
    n%10==1 -> "ошибка"
    n%10 in 2..4 -> "ошибки"
    else -> "ошибок"
}

private fun MiniScanBlock.scopedReference():String?{
    val required=when(id){
        "S6_00"->MiniScaniaFaultReference.ems
        "S6_0B"->MiniScaniaFaultReference.bms
        "S6_17"->MiniScaniaFaultReference.icl
        "S6_2F"->MiniScaniaFaultReference.ecas
        "S6_1E"->MiniScaniaFaultReference.cuv
        "S6_27"->MiniScaniaFaultReference.coo
        "S6_19"->MiniScaniaFaultReference.acc
        else -> null
    }
    return oemReference?.takeIf{it==required}
}

// Plain wording for the scoped Scania reference records. Only observations for the driver.
// The original reference, applicability warnings and bytes remain in the technical disclosure.
private fun miniDriverScania(scope:String,code:String):Pair<String,String>? {
    MiniLocalCodes.scania(scope,code)?.let {
        return it.meaning to "Сохраните код и название блока. Попросите мастера сверить номер ЭБУ и версию ПО."
    }
    val light="На стоянке проверьте, какие огни включаются. Сообщите мастеру, с какой стороны есть проблема."
    val heat="Отметьте, меняются ли температура и обдув при обычной настройке климата. Передайте код мастеру."
    val brake="Проверьте предупреждения на панели. При нарушении торможения безопасно остановитесь и вызовите помощь. Передайте этот код специалисту по тормозам."
    val scr="Сфотографируйте сообщения о системе очистки выхлопа и AdBlue на панели. Передайте их мастеру вместе с кодом двигателя."
    val power="Отметьте, когда появилась ошибка и было ли отключение аккумулятора. Сообщите мастеру, какие ещё приборы отключались."
    return when(scope){
        MiniScaniaFaultReference.ems -> when(code){
            "5657" -> "Питание блока двигателя пропало раньше выключения зажигания." to power
            "5635" -> "Вентилятор вращался не с той скоростью, которую запросил двигатель." to
                "Запишите показания температуры и предупреждения на панели. Не приближайтесь к вентилятору. Обратитесь в сервис."
            "4106" -> "Двигатель не получил данные от датчика оксидов азота (NOx)." to scr
            "4108" -> "Пропала связь двигателя с блоком очистки выхлопа (SCR)." to scr
            "4114" -> "Система подачи AdBlue не успела набрать нужное давление." to scr
            "4124" -> "Напряжение питания дозатора AdBlue вышло за допустимые пределы." to scr
            "4144" -> "Блок сообщил о сбое насоса AdBlue. Точная причина зависит от версии блока." to scr
            "8263" -> "В цепи дозатора AdBlue возможен обрыв или замыкание на массу." to scr
            "8704" -> "Возможны два значения. В одной версии блока это обрыв цепи датчика NOx после SCR, в другой это повышенное напряжение в цепи датчика давления наддува." to
                "Покажите мастеру номер блока и версию его программы. До сверки нельзя выбрать одну из двух причин."
            else -> null
        }
        MiniScaniaFaultReference.bms -> when(code){
            "21524","21525" -> ("Напряжение питания выключателя блокировки дифференциала "+
                if(code=="21524")"слишком высокое." else "слишком низкое.") to brake
            "31431","30919" -> ("Датчик колеса "+(if(code=="31431")"3" else "1")+" сообщил о большой разнице износа тормозов на одной оси.") to brake
            "31253","31252","30741" -> ("Сигнал датчика износа тормозов колеса "+(if(code=="30741")"1" else "3")+
                if(code=="31252")" выше нормы." else " ниже нормы.") to brake
            "14358" -> "Датчик сообщил о предельном износе тормозных накладок. Фактический износ требует проверки." to brake
            "2790" -> "Блок тормозов не получил корректные данные от двигателя." to brake
            "3087","3088" -> "Блок тормозов обнаружил сбой линии связи с прицепом." to
                ("Укажите мастеру, был ли подключён прицеп. "+brake)
            "65513" -> "Блок тормозов не получил данные от координатора машины." to brake
            "2788" -> "Блок тормозов получил неверные данные от системы управления подвеской." to brake
            else -> null
        }
        MiniScaniaFaultReference.icl -> when(code){
            "1794" -> "На приборной панели было низкое напряжение питания." to power
            "4208" -> "Блок обнаружил сбой динамика приборной панели." to "Проверьте визуальные предупреждения. Сообщите мастеру, слышны ли звуковые сигналы панели."
            else -> null
        }
        MiniScaniaFaultReference.coo -> when(code){
            "689" -> "Сигнал датчика давления хладагента ниже нормы." to heat
            "65424" -> "Координатор получил от блока тормозов недостоверную скорость колеса." to brake
            "801" -> "На некоторых машинах с механической коробкой так обозначается неверный сигнал задней передачи." to
                "Сообщите мастеру тип коробки и когда появилось сообщение. Сначала нужно уточнить версию блока."
            else -> null
        }
        MiniScaniaFaultReference.cuv -> when(code){
            "23" -> "Блок обнаружил перегрузку в цепи стояночных огней." to light
            "3" -> "Перегружена цепь правой фары ближнего света." to light
            "101" -> "Блок получил противоречивые сигналы от переключателя света." to light
            "122" -> "Сигнал рычага дальнего света держался слишком долго." to "На стоянке проверьте, вернулся ли рычаг в обычное положение. Сообщите мастеру, как работает дальний свет."
            "65495" -> "Блок освещения получил от двигателя сообщение о зарядке." to "Посмотрите на индикатор зарядки и сохраните ошибки двигателя для мастера."
            else -> null
        }
        MiniScaniaFaultReference.ecas -> if(code=="306")
            "Сигнал левого датчика высоты подвески на ведущем мосту вне нормы." to
                "На стоянке снаружи отметьте, есть ли перекос. Не залезайте под машину. Передайте код специалисту по подвеске."
            else null
        MiniScaniaFaultReference.acc -> when(code){
            "2" -> "Блок не может определить положение заслонки." to heat
            "4" -> "Блок сообщил о сбое привода крана отопителя." to heat
            "5" -> "Блок получил неверный сигнал о положении крана отопителя." to heat
            "6" -> "Кран отопителя не достиг заданного положения." to heat
            "20" -> "Поток воздуха от вентилятора кабины слабый." to heat
            "22" -> "Блок сообщил о сбое вентилятора датчика температуры в кабине." to heat
            else -> null
        }
        else -> null
    }
}

internal fun miniDriverFault(row:MiniScanBlock,index:Int,demo:Boolean=false):MiniDriverFault?{
    val raw=row.codes.getOrNull(index) ?: return null
    if(!demo && row.id==MiniIsuzuTk4.id)MiniIsuzuTk4.fault(row,index)?.let{return it}
    val scope=row.scopedReference()
    val actros=if(!demo && row.networkSystem==null && row.oemReference==null)
        AddressedFaultProfile.entries.singleOrNull{it.name==row.id && it.screenName==row.title} else null
    val mb=actros?.actrosText(raw)
    val shown=if(mb==null)miniOemCodeDisplay(raw,scope) else raw.substringBefore('\n')+"\n"+mb+raw.removePrefix(raw.substringBefore('\n'))
    val heading=raw.substringBefore('\n')
    val ambiguous=MiniScaniaFaultReference.ambiguous(scope,raw)
    val number=Regex("Код ([0-9]{1,5})").matchEntire(heading)?.groupValues?.get(1)
    val matched=if(scope!=null && number!=null && shown!=raw &&
        !shown.lines().contains("Расшифровка отсутствует"))miniDriverScania(scope,number)
            ?: scaniaCatalogDescription(scope,number)?.let{it to "Сверьте номер блока и версию ПО с источником в подробностях."}
        else null
    val network=if(row.networkSystem!=null && row.activeResult!=null)
        Regex("""(Активная|Сохранённая) · SPN (\d{1,6}|не определён) / FMI (\d{1,2})""").matchEntire(heading) else null
    val sae=network?.groupValues?.let{v->
        val fmi=v[3].toIntOrNull()?.takeIf{it in 0..31} ?: return@let null
        val spn=v[2].toIntOrNull()
        if(spn!=null && spn !in 0..524287)return@let null
        val generic=MiniFaultPresentation.j1939(spn,fmi,row.networkSystem,v[1])
        val variants=if(spn!=null && row.networkSystem!=null)
            MiniLocalCodes.variants(spn,fmi,row.networkSystem) else null
        if(variants==null)generic else generic.copy(plain=generic.plain+"\n"+variants)
    }
    val isuzu=if(!demo && row.networkSystem==null && row.oemReference==null)
        MiniIsuzuFgCodes.fromBlock(row.title,heading) else null
    val obdStatus=if(!demo && row.id=="OBD_ENGINE" && row.networkSystem==null && row.oemReference==null)
        raw.substringAfter('\n',"").takeIf{it=="Сохранённая" || it=="Ожидает подтверждения" || it=="Постоянная"}
        else null
    val obd=if(obdStatus!=null)row.obdDescriptions[heading] else null
    val legacy=if(!demo && row.networkSystem==null && row.oemReference==null && heading.startsWith("MID ")) MiniProtocolLabels.manual(heading) else null
    val description=when{
        legacy!=null -> legacy
        obd!=null -> obd
        demo -> raw.lines().getOrNull(1) ?: "Учебная запись"
        mb!=null -> mb
        isuzu!=null -> isuzu
        matched!=null -> matched.first
        sae!=null -> listOf(sae.title,sae.meaning,sae.plain).distinct().joinToString("\n")
        else -> "Для этого блока пока нет точной расшифровки."
    }
    val action=when{
        demo -> "Сохраните код и название блока. Расскажите мастеру, когда появилось предупреждение."
        matched!=null -> matched.second
        sae!=null -> sae.next
        else -> "Сфотографируйте предупреждение на панели. Покажите мастеру код вместе с названием блока и попросите сверить версию блока."
    }
    return MiniDriverFault(row.id,index,sae?.code ?: heading,
        sae?.status ?: obdStatus ?: "Активность неизвестна",description,action,matched!=null || mb!=null || isuzu!=null,ambiguous,shown,
        if(demo)null else row.originAt(index))
}

private fun scaniaCatalogDescription(scope:String,code:String):String? {
    val (family,prefix)=when(scope){
        MiniScaniaFaultReference.cuv -> BulletinFamily.SCANIA_VIS_CUV_R13 to "VIS/CUV "
        MiniScaniaFaultReference.ecas -> BulletinFamily.SCANIA_SMS_6_REF to "SMS "
        MiniScaniaFaultReference.acc -> BulletinFamily.SCANIA_CCS_ACC_R11 to "CCS/ACC "
        else -> return MiniScaniaFieldCandidates.find(scope,code)?.meaning
    }
    return TruckBulletinCatalog.lookup(family,prefix+code)?.description
}
