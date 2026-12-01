package ru.traksos.minidiagnostic

// Raw trace is explicitly opened separately from the shareable support report.
// Bounded in memory; no persistence or automatic clipboard/network action.
class AutocomPrivateBenchTrace(private val startMs:Long){
    private val rows=mutableListOf<String>()
    private var truncated=false
    private var lastMs=startMs
    fun record(atMs:Long,direction:String,bytes:ByteArray){
        if(truncated)return
        if(rows.size>=128||atMs<lastMs||atMs-startMs>120000||
            direction !in listOf("TX","RX")||bytes.size !in 1..65){
            truncated=true
            return
        }
        lastMs=atMs
        val hex=bytes.joinToString(" "){(it.toInt() and 255).toString(16).padStart(2,'0').uppercase(java.util.Locale.ROOT)}
        rows.add("${atMs-startMs} $direction $hex")
    }
    fun render():String=if(rows.isEmpty())"" else
        AutocomTimedTrace.PROBE_HEADER+"\n"+rows.joinToString("\n")+
            (if(truncated)"\nЗапись ограничена: не все фрагменты включены." else "")+
            "\n"+AutocomTimedTrace.PROBE_FOOTER
}
