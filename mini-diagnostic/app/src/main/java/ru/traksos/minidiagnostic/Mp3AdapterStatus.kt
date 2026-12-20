package ru.traksos.minidiagnostic

// Only parse a complete *203 reply. Busy is a VCI flag, not ignition or ECU status.
internal data class Mp3AdapterStatus(val busy:Boolean,val centivolts:Int){
    fun display()="Питание CDP+ · "+java.lang.String.format(java.util.Locale.ROOT,"%.2f",centivolts/100.0)+" В · адаптер "+if(busy)"занят" else "свободен"
    companion object {
        private val form=Regex("""\*([01]) ([0-9]{1,4})\r""")
        fun parse(raw:String):Mp3AdapterStatus?{
            val m=form.matchEntire(raw)?:return null
            val v=m.groupValues[2].toInt()
            if(v !in 0..6000)return null
            return Mp3AdapterStatus(m.groupValues[1]=="1",v)
        }
    }
}