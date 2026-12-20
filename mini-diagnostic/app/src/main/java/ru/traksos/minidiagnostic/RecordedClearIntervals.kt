package ru.traksos.minidiagnostic

/** Passive capture annotations only. Never replay requests from a recording. */
internal class RecordedClearIntervals {
    private data class Key(val device:String,val ecu:String)
    private data class Read(val frame:Int,val rx:Int,val snapshot:RecordedDtcListComparison.Snapshot)
    private class Event(val key:Key,val frame:Int,val before:Read?,val opened:Boolean) {
        var result="ответ не подтверждён"
        var positiveRx:Int?=null
        var after:Read?=null
    }
    private val active=mutableMapOf<String,String>()
    private val last=mutableMapOf<Key,Read>()
    private val pending=mutableMapOf<Key,Event>()
    private val events=mutableListOf<Event>()
    private var dropped=0
    private val clear=Regex("""\*608_(?:87_([A-F0-9]{2})_F2_14(?:_FF){6}|83_([A-F0-9]{2})_F2_14_FF_FF|80_([A-F0-9]{2})_F2_03_14_FF_FF)""")
    private val list=Regex("""\*60(?:8_84_([A-F0-9]{2})_F2_18_02_FF_FF|8_80_([A-F0-9]{2})_F2_04_18_02_FF_FF|9_(114|115)_3_87_([A-F0-9]{2})_F2_A1(?:_FF){6})""")

    fun reset(device:String) {
        active.remove(device)
        last.keys.removeAll { it.device==device }
        pending.keys.removeAll { it.device==device }
    }
    /** Only *2 paired to a recorded legacy opening may establish context. */
    fun opened(device:String,ecu:String) {
        reset(device)
        if(Regex("[A-F0-9]{2}").matches(ecu) && active.size<256)active[device]=ecu
    }
    fun observeTarget(device:String,ecu:String) {
        if(active[device]?.let { it!=ecu }==true)reset(device)
    }
    fun sent(device:String,cmd:String,frame:Int):Boolean {
        val m=clear.matchEntire(cmd) ?: return false
        val key=Key(device,m.groupValues.drop(1).first { it.isNotEmpty() })
        observeTarget(device,key.ecu)
        pending.remove(key)
        val opened=active[device]==key.ecu
        val before=last.remove(key)?.takeIf { opened && it.rx<frame }
        if(events.size>=256){ dropped++;return true }
        val event=Event(key,frame,before,opened)
        events.add(event)
        pending[key]=event
        return true
    }
    fun received(device:String,cmd:String,reply:String,tx:Int,rx:Int) {
        val c=clear.matchEntire(cmd)
        if(c!=null){
            val key=Key(device,c.groupValues.drop(1).first { it.isNotEmpty() })
            val event=pending[key] ?: return
            if(event.frame!=tx || rx<=tx || event.positiveRx!=null)return
            val expected="*84"+" 255".repeat(if(c.groupValues[1].isEmpty())2 else 6)
            event.result=when(reply){
                expected -> {event.positiveRx=rx;"RX $rx · положительный ответ 54"}
                "*!" -> "RX $rx · отказ адаптера"
                else -> "RX $rx · ответ не подтверждён"
            }
            if(event.positiveRx==null)pending.remove(key)
            return
        }
        val m=list.matchEntire(cmd) ?: return
        val key=Key(device,m.groupValues[1]+m.groupValues[2]+m.groupValues[4])
        observeTarget(device,key.ecu)
        val event=pending.remove(key)
        last.remove(key)
        if(rx<=tx || active[device]!=key.ecu)return
        val mode=m.groupValues[3].ifEmpty { "18" }
        val snapshot=RecordedDtcListComparison.parse(mode,reply) ?: return
        val read=Read(tx,rx,snapshot)
        if(last.size<256)last[key]=read
        if(event!=null && event.opened && event.positiveRx?.let { it<tx }==true &&
            event.before?.snapshot?.mode==mode)event.after=read
    }
    private fun compare(a:Read,b:Read):String {
        val diff=RecordedDtcListComparison.compare(a.snapshot,b.snapshot) ?: return ""
        return buildString {
            append("\n"+(if(a.snapshot.mode=="18")"18/58 · HEX-коды" else "A1/E1 · наблюдаемые десятичные идентификаторы"))
            fun row(label:String,ids:List<String>) {
                append("\n$label · ${ids.size}")
                if(ids.isNotEmpty())append(": "+ids.joinToString())
            }
            row("Повторились",diff.retained)
            row("Отсутствуют в следующем списке",diff.absent)
            row("Появились в следующем списке",diff.added)
            row("Изменились дополнительные байты",diff.changed)
            if(a.snapshot.mode=="18")for(mask in listOf(64,0)){
                val subset=a.snapshot.records.filterValues { (it[0] and 64)==mask }
                if(subset.isEmpty())continue
                val repeated=subset.keys.count { it in b.snapshot.records }
                append("\n18/58 · бит 0x40 " + (if(mask==64)"установлен" else "сброшен") +
                    " · повторились $repeated из ${subset.size}")
            }
            if(a.snapshot.mode!="18")append("\nДополнительные байты A1 не интерпретируются как активность DTC.")
        }
    }
    fun rows()=buildList {
        for(e in events){
            val a=e.before
            val b=e.after
            val interval=if(a!=null && b!=null && a.rx<e.frame)
                "\nСписки до и после · ${a.snapshot.count()} → ${b.snapshot.count()} · TX ${a.frame} → ${b.frame}" + compare(a,b)
                else "\nНет сопоставимой пары списков в одном подтверждённом открытии"
            add("${e.key.device} · ЭБУ ${e.key.ecu} · запрос очистки 14 · TX ${e.frame} · ${e.result}"+
                (if(!e.opened)"\nОткрытие ЭБУ в этой записи не подтверждено" else "")+
                interval+"\nИсчезновение кода не подтверждает ремонт.")
        }
        if(dropped>0)add("Запросы очистки сверх лимита · $dropped")
    }
}
