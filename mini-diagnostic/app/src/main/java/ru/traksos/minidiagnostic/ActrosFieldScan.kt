package ru.traksos.minidiagnostic

// Keep the first line stable for history, detail matching and export.
internal fun AddressedFaultProfile.actrosText(raw:String):String? {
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
