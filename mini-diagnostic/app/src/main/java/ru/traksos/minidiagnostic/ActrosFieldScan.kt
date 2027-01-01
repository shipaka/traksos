package ru.traksos.minidiagnostic

// Keep the first line stable for history, detail matching and export.
internal fun AddressedFaultProfile.actrosText(raw:String):String? {
    if(fieldRequest!=null && '\n' in raw){
        val parts=raw.lines()
        if(parts.size!=2)return null
        val prefix=name.removePrefix("ECU_")+" · запись HEX "
        val code=parts.first().removePrefix("Код ")
        val bytes=parts.last().removePrefix(prefix).split(' ')
        if(bytes.size !in 9..10 || bytes.any{!Regex("[0-9A-F]{2}").matches(it)})return null
        val reply="*87 1 "+bytes.joinToString(" "){it.toInt(16).toString()}
        if(ActrosRecordedDetails.record(this,code,reply)!=parts.last())return null
        return actrosText(parts.first())
    }
    if(this==AddressedFaultProfile.ECU_98 && raw=="Код C760")
        return MiniWsReference.text("C760")?.let{"Если адрес 98 относится к WS · "+it}
    // Mercedes-Benz B09925280B, GM pp. 59–65. Never match these against GS or BS.
    if(this==AddressedFaultProfile.GM){
        val lines=raw.lines()
        if(lines.drop(1).any{!it.startsWith("GM · запись HEX ")})return null
        return when(lines.first()){
            // Recorded MP3 pairs. Applicability and sources: PROJECT_MAP.md, #394.
            "Код 1023" -> "Обрыв цепи клеммы 31 между базовым и передним модулями GM и FM"
            "Код 7044" -> "Обрыв цепи ночной подсветки со стороны водителя"
            "Код 7144" -> "Обрыв цепи ночной подсветки со стороны пассажира"
            "Код A061" -> "Нет связи с передним модулем FM"
            "Код B223" -> "Сбой связи по шине CAN шасси · по отчёту Actros 2004, сверьте исполнение"
            "Код 4044" -> "Обрыв цепи левого переднего габаритного фонаря"
            "Код 4144" -> "Обрыв цепи правого переднего габаритного фонаря"
            "Код 9714" -> "Цепь разблокировки кабины — обрыв или замыкание на плюс. Проверьте фиксацию кабины до движения."
            "Код 9712" -> "Неисправность выключателей разблокировки кабины S20/S21"
            "Код 1540" -> "Не отключается реле K5 клеммы 15R"
            else -> null
        }
    }
    // AD00.19-N-9039GA / 9041GA / 9045GA. Candidate modules are not ECU identities.
    if(fieldRequest!=null)return when(this){
        // F186 in the field capture: A9434460523 and A0004463232.
        // B09925280B pp. 135, 169, 172. A different variant may use another module.
        // AD00.19-N-9032EA. A0004469429 in the field capture.
        AddressedFaultProfile.ECU_9D -> if(raw=="Код 0200")
            "Если блок ZHE · Неоднократное погасание пламени автономного отопителя" else null
        AddressedFaultProfile.ECU_97 -> if(raw=="Код 2317")
            "Если блок MSF · Проверьте состав панели переключателей. Выключатель отсутствует, лишний или неисправен." else null
        AddressedFaultProfile.ECU_20 -> if(raw=="Код 2B14")
            "Если это дверной модуль · Обрыв в цепи обогрева наружного зеркала" else null
        AddressedFaultProfile.ECU_3D -> when(raw){
            // Recorded MP3 pairs. Applicability and sources: PROJECT_MAP.md, #394.
            "Код 6820" -> "FM · Замыкание на плюс в цепи левого переднего контурного фонаря"
            "Код 691E" -> "FM · Обрыв цепи правого переднего освещения. В B09925279G указан контурный огонь, в отчёте Delphi указан указатель поворота. Сверьте исполнение."
            "Код 641E" -> "FM · Обрыв в цепи левого переднего указателя поворота"
            "Код 681E" -> "FM · Обрыв в цепи левого переднего контурного фонаря"
            "Код 6C1E" -> "FM · Обрыв в цепи левого переднего стояночного огня"
            "Код 711E" -> "FM · Обрыв в цепи правого переднего стояночного огня"
            else -> null
        }
        AddressedFaultProfile.ECU_91 -> when(raw){
            // Recorded MP3 pairs. Applicability and sources: PROJECT_MAP.md, #394.
            "Код 5134" -> "Замыкание на плюс цепи датчика износа тормозных накладок слева на первой задней оси"
            "Код 6522" -> "Неисправна одна или несколько ламп левого заднего габаритного огня"
            "Код 29C9" -> "Недостоверный сигнал слева при опускании ведущего моста"
            "Код 681E" -> "Обрыв в цепи левого заднего противотуманного фонаря"
            "Код 691E" -> "Обрыв в цепи левой подсветки номерного знака"
            "Код 6B1E" -> "Обрыв в цепи правого заднего габаритного огня"
            "Код 29C8" -> "Недостоверный сигнал слева при подъёме ведущего моста"
            "Код 2AC8" -> "Недостоверный сигнал справа при подъёме ведущего моста"
            "Код 6C1E" -> "Обрыв в цепи правого стоп-сигнала"
            "Код 651E" -> "Обрыв в цепи левого заднего габаритного огня"
            "Код 6622" -> "Неисправна одна или несколько ламп левого стоп-сигнала"
            else -> null
        }?.let{"Если блок HM · "+it}
        AddressedFaultProfile.ECU_32 -> when(raw){
            "Код E408" -> "В зеркальной памяти хранятся более новые данные внешних блоков"
            "Код E414" -> "Устарели данные виртуальных блоков в резервной копии"
            "Код E30B" -> "VIN одного из блоков отличается от VIN в GM"
            "Код E309" -> "Дата последней разблокировки одного из блоков отличается от записи ZDS"
            else -> null
        }?.let{"Если блок ZDS · "+it}
        else -> null
    }
    // B09925279G, MR/PLD pp. 129 and 142. Do not select a single CAN wire from 0204.
    if(this==AddressedFaultProfile.MR && raw=="Код 0204")
        return "Неисправность высокоскоростной шины CAN модуля SCR, Euro 4/5. Код не указывает конкретный провод."
    if(this==AddressedFaultProfile.MR && raw=="Код 8415")
        return "Цепь датчика давления AdBlue. По B09925279G указан обрыв. Сверьте версию MR."
    val family=when(this){
        AddressedFaultProfile.GS -> BulletinFamily.MB_LEGACY_GS
        AddressedFaultProfile.INS -> BulletinFamily.MB_LEGACY_INS
        AddressedFaultProfile.MR -> BulletinFamily.MB_LEGACY_MR
        AddressedFaultProfile.FR -> BulletinFamily.MB_LEGACY_FR
        AddressedFaultProfile.BS -> BulletinFamily.MB_LEGACY_BS
        else -> null
    }
    val code=Regex("Код ([0-9]{4})").matchEntire(raw.substringBefore('\n'))?.groupValues?.get(1) ?: return null
    if(family==null || raw.lines().drop(1).any{it.isNotBlank()})return null
    return MercedesLegacyReference.entries.singleOrNull{it.family==family && it.code==code}?.description
        ?: TruckBulletinCatalog.lookup(family,code)?.let{"Справочно · сверьте исполнение блока · "+it.description}
}
