package ru.traksos.minidiagnostic

// Keep the first line stable for history, detail matching and export.
internal fun AddressedFaultProfile.actrosText(raw:String):String? {
    // Mercedes-Benz B09925280B, GM pp. 59–65. Never match these against GS or BS.
    if(this==AddressedFaultProfile.GM){
        val lines=raw.lines()
        if(lines.drop(1).any{!it.startsWith("GM · запись HEX ")})return null
        return when(lines.first()){
            "Код 4044" -> "Обрыв цепи левого переднего габаритного фонаря"
            "Код 4144" -> "Обрыв цепи правого переднего габаритного фонаря"
            "Код 9714" -> "Цепь разблокировки кабины — обрыв или замыкание на плюс. Проверьте фиксацию кабины до движения."
            "Код 9712" -> "Неисправность выключателей разблокировки кабины S20/S21"
            "Код 1540" -> "Не отключается реле K5 клеммы 15R"
            else -> null
        }
    }
    val family=when(this){
        AddressedFaultProfile.MR -> BulletinFamily.MB_LEGACY_MR
        AddressedFaultProfile.FR -> BulletinFamily.MB_LEGACY_FR
        AddressedFaultProfile.BS -> BulletinFamily.MB_LEGACY_BS
        else -> null
    }
    val code=Regex("Код ([0-9]{4})").matchEntire(raw.substringBefore('\n'))?.groupValues?.get(1) ?: return null
    if(family==null || raw.lines().drop(1).any{it.isNotBlank()})return null
    return MercedesLegacyReference.entries.singleOrNull{it.family==family && it.code==code}?.description
}
