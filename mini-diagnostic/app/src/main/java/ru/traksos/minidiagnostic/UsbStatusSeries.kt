package ru.traksos.minidiagnostic

/** Passive interpretation of adjacent messages on one USB device. No adapter I/O. */
internal class UsbStatusSeries {
    private data class Event(val usb:String,val tx:Int,val rx:Int,val us:Long,val flag:Int,
        val cv:Int,val channel:String?,val afterPair:Boolean) {
        var group:String?=null
        var first=0
        var requests=0
        var gap=0L
    }
    private class State {
        var pending=""
        var tx=0
        var time=0L
        var waiting=0
        var channel:String?=null
        var adjacent:Event?=null
        var series:Event?=null
        var lastRequest=""
        var marker=false
        var pair=false
    }
    private val devices=mutableMapOf<String,State>()
    private val events=mutableListOf<Event>()
    private var omitted=0
    private var invalid=0
    private val opening=Regex("""\*64[4B]_07_(?:80|81|87)_([A-F0-9]{2})_F2_(?:0[12]_)?3E(?:_01|(?:_FF)*)""")
    private val words=Regex("""\*608_(83|87|80)_([A-F0-9]{2})_F2_(03_)?22_1D_([A-F0-9]{2})((?:_FF)*)""")
    private fun group(text:String):String? {
        val (mode,ecu,size,id,pad)=words.matchEntire(text)?.destructured ?: return null
        if ((mode=="80")!=size.isNotEmpty()) return null
        if (pad!=if (mode=="87") "_FF_FF_FF_FF" else "") return null
        return "$ecu · 22 1D$id"
    }
    fun boundary(usb:String) { devices.remove(usb) }
    fun line(usb:String,tx:Boolean,text:String,frame:Int,us:Long) {
        val s=devices.getOrPut(usb) { State() }
        if (tx) {
            val previous=s.adjacent
            s.adjacent=null
            s.marker=false
            if (s.waiting>0) {
                s.waiting++
                s.series=null
                s.channel=null
                s.pending=""
                s.pair=false
                return
            }
            val key=group(text)
            if (previous!=null && key!=null && frame>previous.rx && us>=previous.us) {
                previous.group=key
                previous.gap=us-previous.us
                previous.first=frame
                s.series=previous
            } else if (key==null || s.lastRequest!=text) s.series=null
            s.series?.let { it.requests++ }
            s.lastRequest=if (key!=null) text else ""
            val address=opening.matchEntire(text)?.groupValues?.get(1)
            val route=CdpJ1939Route.entries.firstOrNull { it.initCommand==text }
            val cmd=when {
                text=="*203" -> "status"
                address!=null -> address
                route!=null -> "J1939 "+route.routeCode+" "+route.kbps
                text=="*607" || text.startsWith("*607_") -> "close"
                text=="*608_08_80_40_F2_03_17_03_0D" -> "detail"
                else -> ""
            }
            if (cmd!="status") s.pair=false
            if (text.startsWith("*64") || text.startsWith("*65") || cmd=="close") s.channel=null
            s.pending=cmd
            s.waiting=1
            s.tx=frame
            s.time=us
            return
        }
        if (s.waiting==0) {
            s.pair=s.marker && text=="*!"
            s.marker=false
            s.adjacent=null
            s.series=null
            return
        }
        s.waiting--
        if (s.waiting>0) return
        if (us<s.time || frame<=s.tx) {
            s.channel=null
            s.series=null
            s.pair=false
            return
        }
        when (s.pending) {
            "status" -> {
                val value=AutocomBenchCapture.parseObservation(BenchMetaKey.VOLTAGE,text)
                if (value==null || value.prefix==null) invalid++
                else if (events.size>=2048) omitted++
                else {
                    val event=Event(usb,s.tx,frame,us,value.prefix,value.value.toInt(),s.channel,s.pair)
                    events.add(event)
                    s.adjacent=event
                }
                s.pair=false
            }
            "detail" -> s.marker=text=="*255"
            "","close" -> Unit
            else -> if (text=="*2") s.channel=s.pending
        }
    }
    private fun volts(cv:Int)=(cv/100).toString()+","+(cv%100).toString().padStart(2,'0')+" В"
    fun rows():List<String> = buildList {
        if (invalid+omitted>0) add("Не распознано ответов *203 · $invalid · сверх лимита · $omitted")
        for ((usb,entries) in events.groupBy { it.usb }) {
            val starts=entries.filter { it.group!=null }
            val active=entries.filter { it.channel!=null }
            add("USB $usb · *203 · "+entries.size+" ответов · "+volts(entries.minOf { it.cv })+
                " – "+volts(entries.maxOf { it.cv })+"\nПосле *2 до команды закрытия · "+active.size+
                " · из них с флагом 0 · "+active.count { it.flag==0 }+
                "\nСерий 1D сразу после *203 · "+starts.size+" · запросов "+starts.sumOf { it.requests })
            for (e in entries) add(buildString {
                append("USB $usb · *203 · TX "+e.tx+" → RX "+e.rx)
                append("\n"+volts(e.cv)+" · флаг "+e.flag+if (e.flag==0) " (свободен)" else " (занят)")
                append("\n"+(e.channel?.let { "Последнее открытие *2 · $it" } ?: "Нет подтверждённого открытия в этом фрагменте"))
                if (e.afterPair) append("\nСразу после *255 → *!")
                if (e.group!=null) append("\nСерия "+e.group+" · TX "+e.first+" · запросов "+e.requests+
                    "\nОт RX до TX · "+(e.gap/1000)+","+(e.gap%1000).toString().padStart(3,'0')+" мс")
            })
        }
    }
}
