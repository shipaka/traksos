package ru.traksos.minidiagnostic

import java.util.Locale

private val pilotUpdateLocale=Locale.forLanguageTag("ru")

// Only the time of the manifest check, never the download or package installer.
internal fun miniPilotCheckDuration(elapsedMs:Long):String =
    if(elapsedMs<1000L) "Проверка версии: меньше секунды."
    else "Проверка версии: "+String.format(pilotUpdateLocale,"%.1f с.",elapsedMs/1000.0)

internal fun miniPilotDownloadSize(bytes:Long):String =
    if(bytes<1_000_000L) "меньше 1 МБ"
    else String.format(pilotUpdateLocale,"%.1f МБ",bytes/1_000_000.0)
