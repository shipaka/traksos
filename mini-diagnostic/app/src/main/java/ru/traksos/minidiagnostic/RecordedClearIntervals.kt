package ru.traksos.minidiagnostic

/** Passive capture annotations only. Never replay requests from a recording. */
internal class RecordedClearIntervals {
    private data class Key(val device:String,val ecu:String)
    private data class Read(val mode:String,val frame:Int,val count:Int)
    private class Event(val key:Key,val frame:Int,val before:Read?) {
        var result="ответ не подтверждён"
        var after:Read?=null
    }
    private val last=mutableMapOf<Key,Read>()
    private val pending=mutableMapOf<Key,Event>()
    private val events=mutableListOf<Event>()
    private var dropped=0
    private val clear=Regex("""\*608_(?:87_([A-F0-9]{2})_F2_14(?:_FF){6}|83_([A-F0-9]{2})_F2_14_FF_FF|80_([A-F0-9]{2})_F2_03_14_FF_FF)""")
    private val list=Regex("""\*60(?:8_84_([A-F0-9]{2})_F2_18_02_FF_FF|8_80_([A-F0-9]{2})_F2_04_18_02_FF_FF|9_(114|115)_3_87_([A-F0-9]{2})_F2_A1(?:_FF){6})""")

    fun reset(device:String) {
        last.keys.removeAll { it.device==device }
        pending.keys.removeAll { it.device==device }
    }
    fun sent(device:String,cmd:String,frame:Int):Boolean {
        val m=clear.matchEntire(cmd) ?: return false
        val key=Key(device,m.groupValues.drop(1).first { it.isNotEmpty() })
        pending.remove(key)
        val before=last.remove(key)
        if(events.size>=256){ dropped++;return true }
        val event=Event(key,frame,before)
        events.add(event)
        pending[key]=event
        return true
    }
    fun received(device:String,cmd:String,reply:String,tx:Int,rx:Int) {
        val c=clear.matchEntire(cmd)
        if(c!=null){
            val key=Key(device,c.groupValues.drop(1).first { it.isNotEmpty() })
            val event=pending[key] ?: return
            if(event.frame!=tx)return
            val expected="*84"+" 255".repeat(if(c.groupValues[1].isEmpty())2 else 6)
            event.result=when(reply){
                expected -> "RX $rx · положительный ответ 54"
                "*!" -> "RX $rx · отказ адаптера"
                else -> "RX $rx · ответ не подтверждён"
            }
            return
        }
        val m=list.matchEntire(cmd) ?: return
        val key=Key(device,m.groupValues[1]+m.groupValues[2]+m.groupValues[4])
        val event=pending.remove(key)
        last.remove(key)
        if(reply.length>800 || !reply.startsWith("*"))return
        val b=reply.drop(1).split(' ').map {
            if(it.length !in 1..3 || it.any { ch -> ch !in '0'..'9' })return
            it.toInt().takeIf { n -> n<=255 } ?: return
        }
        if(b.size<2)return
        val mode=m.groupValues[3].ifEmpty { "18" }
        val width=if(mode=="114")4 else 5
        val count=if(mode=="18"){
            if(b[0]!=88 || b[1]>64 || b.size!=2+3*b[1])return
            b[1]
        }else{
            if(b[0]!=b.size || b[1]!=225 || (b.size-2)%width!=0)return
            (b.size-2)/width
        }
        val read=Read(mode,tx,count)
        if(last.size<256)last[key]=read
        if(event!=null && tx>event.frame && event.before?.mode==mode)event.after=read
    }
    fun rows()=buildList {
        for(e in events){
            val a=e.before
            val b=e.after
            val interval=if(a!=null && b!=null && a.frame<e.frame)
                "\nСписки до и после · ${a.count} → ${b.count} · TX ${a.frame} → ${b.frame}"
                else "\nНет сопоставимой пары списков"
            add("${e.key.device} · ЭБУ ${e.key.ecu} · запрос очистки 14 · TX ${e.frame} · ${e.result}"+
                interval+"\nИсчезновение кода не подтверждает ремонт.")
        }
        if(dropped>0)add("Запросы очистки сверх лимита · $dropped")
    }
}
