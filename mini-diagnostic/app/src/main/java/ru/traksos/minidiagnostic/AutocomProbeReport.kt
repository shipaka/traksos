package ru.traksos.minidiagnostic

// Safe to copy from the isolated bench: never include raw reply, MAC,
// serial number or any unexpected device data. Timing includes polling.
object AutocomProbeReport {
    fun line(key:BenchMetaKey,snapshot:ExchangeSnapshot,received:Int,elapsedMs:Long):String {
        val prefix = key.name+" · RX "+received.coerceIn(0,65)+" байт · "+elapsedMs.coerceAtLeast(0)+" мс"
        val o=snapshot.observation
        if(snapshot.state!=ExchangeState.COMPLETE||o==null||o.key!=key)
            return prefix+" · "+(snapshot.failure?.name?:snapshot.state.name)
        val label=when(key){
            BenchMetaKey.DEVICE -> if(o.value=="CDP+")"CDP+" else "модель не подтверждена"
            BenchMetaKey.SERIAL -> "серийный номер получен (скрыт)"
            BenchMetaKey.FIRMWARE -> if(o.value.matches(Regex("[0-9]{1,12}")))"кандидат версии "+o.value else "формат версии не подтверждён"
            BenchMetaKey.VOLTAGE -> {
                val cv=o.value.toIntOrNull()?.takeIf{it in 0..6000}
                if(cv!=null&&(o.prefix==0||o.prefix==1))
                    "кандидат напряжения "+(cv/100)+"."+(cv%100).toString().padStart(2,'0')+" В"
                else "формат напряжения не подтверждён"
            }
        }
        return prefix+" · "+label
    }
}
