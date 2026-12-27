package ru.traksos.minidiagnostic

// Display hints for the existing OEM routes only. A candidate is never proof
// of installation, equipment condition, ECU identity or permission to poll.
// Address keys and alternatives: ScaniaS6.candidateTitle / AddressedFaultProfile.
// Terminology: Scania 16:07-01; 00:01-06 p.51 (MGU/BMU); bodybuilder.scania.com
// "Terms and abbreviations" (BWS/BCI). BCS is only a chassis catalogue hint.
internal enum class MiniEquipmentKind { CORE, TRANSMISSION, EQUIPMENT }
internal data class MiniEquipment(val name:String,val mark:String,
    val kind:MiniEquipmentKind=MiniEquipmentKind.EQUIPMENT,val detail:String="")

private val miniEquipmentNames=mapOf(
    "S6_00" to MiniEquipment("Двигатель","EMS",MiniEquipmentKind.CORE),
    "S6_0B" to MiniEquipment("Тормоза","ABS / EBS",MiniEquipmentKind.CORE),
    "S6_27" to MiniEquipment("Координатор","COO",MiniEquipmentKind.CORE,"Связывает основные системы машины."),
    "S6_03" to MiniEquipment("Коробка передач","GMS · OPC4 / OPC5",MiniEquipmentKind.TRANSMISSION),
    "S6_DC" to MiniEquipment("Коробка передач","GMS · TMS",MiniEquipmentKind.TRANSMISSION),
    "S6_17" to MiniEquipment("Панель приборов","ICL"),
    "S6_2F" to MiniEquipment("Задняя подвеска","ECAS"),
    "S6_30" to MiniEquipment("Подготовка сжатого воздуха","APS"),
    "S6_1E" to MiniEquipment("Освещение и обзорность","CUV"),
    "S6_10" to MiniEquipment("Замедлитель","GMS · RET"),
    "S6_19" to MiniEquipment("Климат в кабине","ACC"),
    "S6_1D" to MiniEquipment("Замки и сигнализация","LAS / LAS2"),
    "S6_21" to MiniEquipment("Управление шасси","BCS"),
    "S6_28" to MiniEquipment("Таймер отопителя","AHS · CTS"),
    "S6_2A" to MiniEquipment("Контроль дистанции","DIS2"),
    "S6_2C" to MiniEquipment("Аудиосистема","AUSM1"),
    "S6_2E" to MiniEquipment("Управление надстройкой","BWS"),
    "S6_44" to MiniEquipment("Воздушный отопитель","AHS · ATA"),
    "S6_45" to MiniEquipment("Жидкостный отопитель","AHS · WTA"),
    "S6_64" to MiniEquipment("Защита при столкновении","CSS"),
    "S6_04" to MiniEquipment("Полный привод","AWD"),
    "S6_01" to MiniEquipment("Управление газовым двигателем","OCS · Euro 6"),
    "S6_E6" to MiniEquipment("Интерфейс надстройки","BWE · BCI"),
    "S6_E8" to MiniEquipment("Передняя камера","FLC"),
    "S6_F0" to MiniEquipment("Мотор-генератор","MGU",detail="Гибридная силовая установка."),
    "S6_F3" to MiniEquipment("Управление тяговой батареей","BMU5",detail="Гибридная силовая установка."),
    "S6_FB" to MiniEquipment("Бортовой компьютер","RTI"),
    "MR" to MiniEquipment("Двигатель","MR",MiniEquipmentKind.CORE),
    "BS" to MiniEquipment("Тормоза","BS · ABS / EBS",MiniEquipmentKind.CORE),
    "FR" to MiniEquipment("Управление движением","FR",MiniEquipmentKind.CORE),
    "GM" to MiniEquipment("Основной модуль","GM",MiniEquipmentKind.CORE,"Центральный блок электрооборудования."),
    "GS" to MiniEquipment("Коробка передач","GS",MiniEquipmentKind.TRANSMISSION),
    "INS" to MiniEquipment("Панель приборов","INS"),
    "EAPU" to MiniEquipment("Подготовка сжатого воздуха","EAPU"),
    "FM" to MiniEquipment("Передний модуль","FM"),
    "SUSPENSION" to MiniEquipment("Подвеска","")
)
internal fun miniEquipment(id:String)=miniEquipmentNames[id]
internal enum class MiniGearbox(val caption:String) { UNKNOWN("Не знаю"), ROBOT("Робот"), MANUAL("Механика") }
internal data class MiniReadAttention(
    val missing:List<String>,val unread:List<String>,val skipped:List<String>,
    val gearboxQuestion:Boolean,val gearboxAlternate:Boolean
){
    val warning get()=missing.isNotEmpty() || unread.isNotEmpty()
    val summary get()=buildList{
        if(missing.isNotEmpty())add("Без ответа — "+missing.joinToString())
        if(unread.isNotEmpty())add("Ошибки не прочитаны полностью — "+unread.joinToString())
        if(skipped.isNotEmpty())add("Не проверены — "+skipped.joinToString())
    }.joinToString("\n")
}

// Compare only actual targets of this attempt. A network scan has no OEM
// inventory. Never turn a skipped, old, refused or partial read into silence.
internal fun miniReadAttention(items:List<MiniBlockItem>,gearbox:MiniGearbox=MiniGearbox.UNKNOWN):MiniReadAttention {
    val fresh=items.filterNot{it.earlier}
    val important=fresh.filter{miniEquipment(it.id)?.kind==MiniEquipmentKind.CORE}
    val gears=fresh.filter{miniEquipment(it.id)?.kind==MiniEquipmentKind.TRANSMISSION}
    fun names(predicate:(MiniBlockItem)->Boolean)=important.filter(predicate).mapNotNull{miniEquipment(it.id)?.name}.distinct()
    fun unread(item:MiniBlockItem)=item.phase==MiniBlockPhase.REFUSED || item.phase==MiniBlockPhase.INCOMPLETE
    val absent=names{it.noAnswer}.toMutableList()
    val incomplete=names(::unread).toMutableList()
    val skipped=names{it.phase==MiniBlockPhase.SKIPPED}
    val gearAnswered=gears.any{it.block?.responded==true && it.phase!=MiniBlockPhase.REFUSED}
    val gearUnread=gears.none{it.block?.listRead==true} && gears.any(::unread)
    val noGear=!gearAnswered && gears.any{it.noAnswer}
    val question=gearUnread || noGear
    // On Scania 03 and DC are alternate profiles. Failure to access one
    // must not invalidate an answer from the other, or imply two gearboxes.
    val alternate=gears.any{it.id.startsWith("S6_")} && gears.count{it.noAnswer || unread(it)}==1 && !gearAnswered
    if(gearbox==MiniGearbox.ROBOT && question){
        val label=if(alternate)"выбранный вариант КПП" else "коробка передач"
        if(gearUnread)incomplete.add(label) else absent.add(label)
    }
    return MiniReadAttention(absent,incomplete,skipped,question,alternate)
}

internal fun MiniBlockItem.driverTitle():String {
    val hint=miniEquipment(id) ?: return title
    return if(catalog || title.startsWith("ЭБУ ") || !id.startsWith("S6_"))hint.name else title
}

internal fun MiniBlockItem.driverHint():String? {
    val hint=miniEquipment(id) ?: return null
    if(!id.startsWith("S6_"))return hint.mark.takeIf{it.isNotBlank()}
    if(!catalog && !title.startsWith("ЭБУ "))return null
    return hint.mark+" · по каталогу · "+id.removePrefix("S6_")
}

internal fun miniBlockAdvice(item:MiniBlockItem):String? {
    if(item.earlier || item.phase in listOf(MiniBlockPhase.WAITING,MiniBlockPhase.READING))return null
    val hint=miniEquipment(item.id)
    if(item.phase==MiniBlockPhase.SKIPPED)return "Опрос до этого блока не дошёл."
    val issue=item.noAnswer || item.phase==MiniBlockPhase.REFUSED || item.phase==MiniBlockPhase.INCOMPLETE
    if(!issue)return hint?.detail?.takeIf{it.isNotBlank()}
    return when(hint?.kind){
        MiniEquipmentKind.CORE -> "Важный блок. Повторите чтение отдельно. Если результат не изменится, покажите журнал мастеру."
        MiniEquipmentKind.TRANSMISSION -> "На машине с роботом важно прочитать управление коробкой. Уточните тип КПП и исполнение блока."
        MiniEquipmentKind.EQUIPMENT -> "Проверьте, есть ли это оборудование на машине. Блок мог быть снят или заменён. По результату опроса нельзя судить о неисправности."
        null -> "Состояние блока неизвестно. Проверьте подключение и комплектацию машины."
    }
}
