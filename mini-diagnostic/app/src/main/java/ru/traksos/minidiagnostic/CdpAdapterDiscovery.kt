package ru.traksos.minidiagnostic

import java.util.Locale

// Advertised names are user-facing hints, never authenticated hardware identity
// or authority to send commands. Unknown paired devices remain selectable.
internal enum class CdpFamilyHint(val title:String) {
    AUTOCOM("Autocom / CDP+"), DELPHI("Delphi / DS150E"),
    SNOOPER("WOW / Snooper"), OBDIICAT("OBDIICAT"),
    UNKNOWN("Модель не определена")
}
internal object CdpAdapterDiscovery {
    fun hint(name:String?):CdpFamilyHint {
        val n=name.orEmpty().take(128).uppercase(Locale.ROOT)
        return when {
            Regex("(?<![A-Z0-9])OBD(?:II|2)?[ _-]*CAT(?![A-Z0-9])").containsMatchIn(n)->CdpFamilyHint.OBDIICAT
            Regex("(?<![A-Z0-9])(?:SNOOPER|WOW)(?![A-Z0-9])").containsMatchIn(n)->CdpFamilyHint.SNOOPER
            Regex("(?<![A-Z0-9])(?:DELPHI|DS[ _-]*150E)(?![A-Z0-9])").containsMatchIn(n)->CdpFamilyHint.DELPHI
            Regex("(?<![A-Z0-9])(?:AUTOCOM|CDP)(?![A-Z0-9])").containsMatchIn(n)->CdpFamilyHint.AUTOCOM
            else->CdpFamilyHint.UNKNOWN
        }
    }
    // Name is only a discovery hint. Do not select arbitrary SPP devices or
    // resolve ambiguity by ordering; never grant a diagnostic command here.
    fun automaticIndex(names:List<String?>):Int? =
        names.indices.filter{hint(names[it])!=CdpFamilyHint.UNKNOWN}.singleOrNull()
    // A manually picked paired device may run the normal CDP+ identity check.
    // The address is never taken from the advertisement or written into the journal.
    fun eligible(name:String?, address:String?, manualAddress:String?, bonded:Boolean):Boolean {
        if(!bonded)return false
        if(hint(name)!=CdpFamilyHint.UNKNOWN)return true
        return !address.isNullOrBlank() && address!="02:00:00:00:00:00" &&
            address!="00:00:00:00:00:00" && address==manualAddress &&
            address.matches(Regex("[0-9A-Fa-f]{2}(:[0-9A-Fa-f]{2}){5}"))
    }
    fun priority(name:String?)=if(hint(name)==CdpFamilyHint.UNKNOWN)1 else 0
    fun label(name:String?,sppAdvertised:Boolean?):String {
        val family=hint(name)
        val service=when(sppAdvertised){
            true->"SPP указан в кэше Android"
            false->"SPP не найден в кэше; проверка возможна"
            null->"SPP ещё не определён"
        }
        return family.title+" · "+service
    }
}
