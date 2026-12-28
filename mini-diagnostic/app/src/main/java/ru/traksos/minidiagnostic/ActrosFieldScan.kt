package ru.traksos.minidiagnostic

// Keep the first line stable for history, detail matching and export.
internal fun AddressedFaultProfile.describeActros(rows:List<String>):List<String> {
    val family=when(this){
        AddressedFaultProfile.MR -> BulletinFamily.MB_LEGACY_MR
        AddressedFaultProfile.FR -> BulletinFamily.MB_LEGACY_FR
        AddressedFaultProfile.BS -> BulletinFamily.MB_LEGACY_BS
        else -> null
    }
    return rows.map { raw ->
        val first=raw.substringBefore('\n')
        val code=first.removePrefix("Код ")
        val info=family?.let { f -> MercedesLegacyReference.entries.singleOrNull{it.family==f && it.code==code} }
        val text=if(info!=null)"Справочно · $name · "+info.description
            else "Нет подтверждённого описания для $label"
        first+"\n"+text+"\nАктивность не установлена"+raw.removePrefix(first)
    }
}
