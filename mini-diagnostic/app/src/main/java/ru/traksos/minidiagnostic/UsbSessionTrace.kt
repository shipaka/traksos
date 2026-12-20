package ru.traksos.minidiagnostic

/** Passive USB timeline. Keep transport stages separate; never retain response text. */
internal class UsbSessionTrace {
    val faults=UsbFaultHistory()
    private data class Tx(val label:String,val frame:Int,val us:Long,val opening:Boolean,val faultRequest:String?=null,val route:CdpJ1939Route?=null,val legacyTarget:String?=null)
    private class RouteStats {
        var sent=0
        var opened=0
        var refused=0
        var shortest=Long.MAX_VALUE
        var longest=0L
        fun reply(text:String,us:Long) {
            if (text=="*2") opened++
            if (text=="*!") {
                refused++
                shortest=minOf(shortest,us)
                longest=maxOf(longest,us)
            }
        }
        fun summary(route:CdpJ1939Route)=buildString {
            append("65B · "+route.routeCode+" · "+route.kbps+" кбит/с · попыток $sent")
            append("\nОткрыто *2 · $opened · отказ *! · $refused · без однозначного результата "+(sent-opened-refused))
            if (refused>0) append("\nДо *! · "+(shortest/1000.0)+"–"+(longest/1000.0)+" мс")
        }
    }
    private val routes=linkedMapOf<CdpJ1939Route,RouteStats>()
    private class State {
        val precheck=Mp3PrecheckTrace()
        var pending:Tx?=null
        var waiting=0
        var pending255:Tx?=null
        var frame255=0
        var channel:String?=null
    }
    private val devices=mutableMapOf<String,State>()
    private val prechecks=mutableListOf<String>()
    private val events=mutableListOf<String>()
    private val legacy=Regex("""\*(644|64B)_07_(?:80|81|87)_([0-9A-F]{2})_F2_(?:0[12]_)?3E(?:_[0-9A-F]{2})*""")
    private val addressed=Regex("""\*(608|609)_(?:[0-9]+_[0-9]+_)?(8[0-7])_([0-9A-F]{2})_F2_([0-9A-F]{2}(?:_[0-9A-F]{2})*)""")
    private var attempts=0
    private var accepted=0
    private var initRefusals=0
    private var laterRefusals=0
    private var delayed=0
    private var overlap=0
    private var omitted=0
    private fun add(message:String) {
        if (events.size<512) events.add(message) else omitted++
    }
    private fun describe(text:String,frame:Int,us:Long):Tx? {
        val old=legacy.matchEntire(text)
        if (old!=null) return Tx("*"+old.groupValues[1]+" · ЭБУ "+old.groupValues[2],frame,us,true,legacyTarget=old.groupValues[2])
        val route=CdpJ1939Route.entries.firstOrNull { it.initCommand==text }
        if (route!=null) return Tx("J1939 "+route.routeCode+" · "+route.kbps+" кбит/с",frame,us,true,route=route)
        val m=addressed.matchEntire(text) ?: return null
        val (_,mode,ecu,tail)=m.destructured
        val fields=tail.split('_').drop(if(mode=="80") 1 else 0)
        val width=when(fields.firstOrNull()) { "21" -> 2; "22" -> 3; else -> 1 }
        return Tx("ЭБУ $ecu · "+fields.take(width).joinToString(" "),frame,us,false)
    }
    fun boundary(usb:String) {
        faults.intervals.reset(usb)
        devices.remove(usb)
        faults.boundary(usb)
    }
    fun line(usb:String,tx:Boolean,text:String,frame:Int,us:Long) {
        val state=devices.getOrPut(usb) { State() }
        state.precheck.line(tx,text,frame,us)?.let {
            if(prechecks.size<128)prechecks.add("USB $usb · $it") else omitted++
        }
        val prior=state.pending255
        state.pending255=null
        if (!tx && prior!=null && text=="*!" && frame>state.frame255 && us>=prior.us) {
            delayed++
            val dt=us-prior.us
            add("USB $usb · TX "+prior.frame+" → RX "+state.frame255+" → RX $frame\n"+
                prior.label+" · последовательность *255 → *! · "+(dt/1000)+","+
                (dt%1000).toString().padStart(3,'0')+" мс · назначение *255 не установлено")
            return
        }
        if (tx) {
            if (state.waiting>0) {
                faults.intervals.reset(usb)
                faults.intervals.sent(usb,text,frame)
                faults.intervals.reset(usb)
                faults.boundary(usb)
                if (state.pending!=null) overlap++
                state.pending=null
                state.channel=null
                state.waiting++
                return
            }
            if (text in setOf("*200","*201","*20A","*607") || text.startsWith("*607_") || text.startsWith("*64") || text.startsWith("*65")) {
                state.channel=null
                faults.intervals.reset(usb)
                faults.boundary(usb)
            }
            val target=addressed.matchEntire(text)?.groupValues?.get(3)
                ?: if(text=="*608_08_80_40_F2_03_17_03_0D") "40" else null
            if(target!=null)faults.intervals.observeTarget(usb,target)
            else if(text.startsWith("*608_") || text.startsWith("*609_"))faults.intervals.reset(usb)
            val clearing=faults.intervals.sent(usb,text,frame)
            if(clearing) faults.boundary(usb)
            val q=if (text=="*608_08_80_40_F2_03_17_03_0D")
                Tx("ЭБУ 40 · 17 030D",frame,us,false)
            else describe(text,frame,us) ?: return
            if (q.opening) attempts++
            q.route?.let { routes.getOrPut(it) { RouteStats() }.sent++ }
            state.pending=if (faults.relevant(text) || clearing) q.copy(faultRequest=text) else q
            state.waiting=1
            return
        }
        if (state.waiting==0) return
        state.waiting--
        val q=state.pending ?: return
        state.pending=null
        val dt=us-q.us
        val prefix="USB $usb · TX "+q.frame+" → RX $frame"
        if (frame<=q.frame || dt<0) {
            faults.intervals.reset(usb)
            faults.boundary(usb)
            add("$prefix · порядок не подтверждён")
            state.channel=null
            return
        }
        q.faultRequest?.let { faults.intervals.received(usb,it,text,q.frame,frame); faults.pair(usb,it,text,q.frame) }
        val timing=(dt/1000).toString()+","+(dt%1000).toString().padStart(3,'0')+" мс"
        if (q.opening) {
            q.route?.let { routes.getValue(it).reply(text,dt) }
            val result=when(text) {
                "*2" -> { accepted++; state.channel=q.label; q.legacyTarget?.let { faults.intervals.opened(usb,it) }; "подтверждение *2" }
                "*!" -> { initRefusals++; "отказ *!" }
                else -> "неизвестный ответ"
            }
            add("$prefix\nОткрытие · "+q.label+" · $result · $timing")
        } else if (text=="*255" && q.label=="ЭБУ 40 · 17 030D") {
            state.pending255=q
            state.frame255=frame
        } else if (text=="!") {
            add("$prefix\nНеполный формат ответа · "+q.label)
        } else if (text=="*!") {
            laterRefusals++
            val context=state.channel?.let { "Последнее открытие *2 · $it" } ?: "Нет подтверждённого открытия в этом фрагменте"
            add("$prefix\nОтказ *! на запрос · "+q.label+" · $timing\n$context")
        }
    }
    fun rows():List<String> {
        if (attempts==0 && events.isEmpty() && overlap==0) return emptyList()
        val out=mutableListOf("Открытий · $attempts · подтверждено *2 · $accepted\nОтказ *! при открытии · $initRefusals · на запросе 608/609 · $laterRefusals\nОтдельно *255 → *! · $delayed\nБез подтверждения или явного отказа · "+(attempts-accepted-initRefusals)+" · перекрытий · $overlap")
        val refused=routes.values.sumOf { it.refused }
        if(refused>0) out[0]+="\nОтказы 65B · $refused. Они не показывают результат адресного опроса блоков."
        out.addAll(events)
        for ((usb,state) in devices) state.pending?.takeIf { it.opening }?.let {
            out.add("USB $usb · TX "+it.frame+" · "+it.label+" · запись закончилась без ответа")
        }
        out.addAll(prechecks)
        if (omitted>0) out.add("Событий сверх лимита списка · $omitted")
        routes.forEach { (route,stats) -> out.add(stats.summary(route)) }
        return out
    }
}
