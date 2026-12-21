package ru.traksos.minidiagnostic

/** UI thread only. Created by a year tap, never by restoration or discovery. */
internal class MiniManualChoice(private val chosen:MiniSelectedRead) {
    private var pending=true

    fun consume(current:MiniSelectedRead?,ready:Boolean):Boolean {
        if(!pending)return false
        pending=false
        return ready && current==chosen && chosen.system==null
    }
}
