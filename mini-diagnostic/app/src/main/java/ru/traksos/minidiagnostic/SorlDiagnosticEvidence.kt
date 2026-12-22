package ru.traksos.minidiagnostic

// Scope is explicitly the documented trailer ABS system, not all SORL units.
// No request bytes, session entry, address, pin mapping or tested compatibility.
object SorlDiagnosticEvidence {
    const val TRAILER_MANUAL="https://sorl.ru/manuals/rukovodstvo-po-ekspluatatsii-abs-sorl.pdf?v0=#page=8"
    const val TOOL_MANUAL="https://sorl.ru/manuals/rukovodstvo-dlya-diagnosticheskogo-oborudovaniya-sorl.pdf#page=2"
    const val TRUCK_CAN_MANUAL="https://sorl.ru/manuals/rukovodstvo-dlya-diagnosticheskogo-oborudovaniya-sorl.pdf#page=6"
    fun notes(targetId:String?):List<String> = if(targetId=="sorl-trailer-abs")listOf(
        "Руководство SORL для ABS прицепа указывает ISO 14230 по K-line.",
        "Заводской тестер 36302900020 документирован для работы с памятью ошибок. Формат электронных DTC, адреса и команды TrakSOS не установлены.",
        "Источник: "+TRAILER_MANUAL
    ) else emptyList()
    fun truckNotes(part:EcuPartReference):List<String>{
        if(part.vehicle!=VehicleKind.TRUCK||part.maker!="SORL")return emptyList()
        return when(part.family){
            "ABS / ASR CM4XL"->listOf("В документации SORL для грузового ABS описан K-line адаптер CM-0505200; конкретный профиль CM4XL не подтверждён.",TOOL_MANUAL)
            "EBS"->listOf("В документации SORL для грузового EBS описано CAN-оборудование 40002206081; конкретный профиль данного блока не подтверждён.",TRUCK_CAN_MANUAL)
            else->emptyList()
        }
    }
}

// Interpret only a supplied physical ISO 14230 pair, never create a request.
// ISO/DIS 14230-3 sections 8.1–8.3, https://files.s4wiki.com/docs/ISO-14230-3.pdf
internal object SorlTrailerReview {
    fun review(tx:String,rx:String):String {
        fun frame(raw:String):KwpFrameResult.Frame? {
            if(raw.length>1024)return null
            val text=raw.trim()
            val parts=if(text.any{it.isWhitespace()})text.split(Regex("\\s+")) else text.chunked(2)
            if(parts.size !in 5..260 || parts.any{!it.matches(Regex("[0-9a-fA-F]{2}"))})return null
            return (KwpFrameDecoder.decode(ByteArray(parts.size){parts[it].toInt(16).toByte()})
                as? KwpFrameResult.Frame)?.takeIf{it.mode==KwpAddressMode.PHYSICAL}
        }
        val a=frame(tx) ?: return "Проверьте длину, заголовок и контрольную сумму запроса."
        val b=frame(rx) ?: return "Проверьте длину, заголовок и контрольную сумму ответа."
        if(a.source==a.target || a.source!=b.target || a.target!=b.source)return "Адреса запроса и ответа не согласованы."
        return decode(a.payload,b.payload,"Адрес ЭБУ в записи · "+MiniKwpServices.hex(a.target!!))
    }

    private fun decode(q:List<Int>,r:List<Int>,address:String):String {
        val sid=q.firstOrNull() ?: return "Нет запроса."
        val valid=when(sid){
            0x13 -> q.size==1 || q.size==3
            0x17 -> q.size==3
            0x18 -> q.size==4 && q[1] in 0..4
            else -> false
        }
        if(!valid)return "Формат запроса не поддерживается."
        val prefix=address+" · сервис "+MiniKwpServices.hex(sid)+"\n"
        if(r.size==3 && r[0]==0x7F && r[1]==sid)
            return prefix+if(r[2]==0x78)"Ожидание ответа. Итогового списка нет."
                else "Отрицательный ответ · "+MiniKwpServices.hex(r[2])
        if(r.size<2 || r[0]!=sid+0x40)return prefix+"Список не подтверждён. Ответ не соответствует запросу."
        val width=if(sid==0x13)2 else 3
        val count=r[1]
        val size=r.size-2
        if(size!=width*count){
            val detail=if(sid==0x17 && count>0 && size%count==0 && size/count in 9..10)
                "Возможное расширение · ${size/count} байт на запись." else "Проверьте формат и длину."
            return prefix+"Список не подтверждён. "+detail
        }
        if(count==0)return prefix+"В ответе по выбранному фильтру нет записей."
        val rows=r.drop(2).chunked(width)
        if(rows.distinctBy{it.take(2)}.size!=rows.size)return prefix+"Повтор кода. Проверьте формат ответа."
        return prefix+"Возможные записи KWP · "+rows.size+"\n"+rows.joinToString("\n"){
            MiniKwpServices.hex(it[0])+MiniKwpServices.hex(it[1])+
                if(width==3)" · статус "+MiniKwpServices.hex(it[2]) else ""
        }
    }

    // Adapter strips the response header. Attribute only the request target.
    private val request=Regex("""\*608_(?:(8[0-9A-F])_([0-9A-F]{2})_([0-9A-F]{2})_)?((?:13|17|18)(?:_[0-9A-F]{2}){0,3})""")
    private val explicit=Regex("""\*608_80_([0-9A-F]{2})_([0-9A-F]{2})_(0[1-4])_((?:13|17|18)(?:_[0-9A-F]{2}){0,3})""")
    fun transcript(text:String):String {
        if(text.length>32768)return "Запись слишком длинная."
        val lines=text.trim().lines()
        if(lines.size>512)return "Максимум 512 строк."
        val results=mutableListOf<String>()
        for(i in 0 until lines.lastIndex){
            val tx=lines[i].trim()
            val rx=lines[i+1].trim()
            if(!tx.startsWith("TX ") || !rx.startsWith("RX "))continue
            val cmd=tx.drop(3)
            val long=explicit.matchEntire(cmd)
            val fields=(long ?: request.matchEntire(cmd) ?: continue).groupValues
            val q=fields[4].split('_').map{it.toInt(16)}
            val target=if(long!=null)fields[1] else fields[2]
            if(long!=null){
                if(fields[3].toInt(16)!=q.size || target==fields[2])continue
            }else if(target.isNotEmpty() && (fields[1].toInt(16)!=0x80+q.size || target==fields[3]))continue
            val raw=ScaniaS6.payload(rx.drop(3),"*") ?: continue
            val label=if(target.isEmpty())"без адреса" else "адрес запроса "+target
            results.add(decode(q,raw.map{it.toInt() and 255},"Строка "+(i+1)+" · "+label))
        }
        return if(results.isEmpty())"Подходящих пар нет. Состояние памяти неизвестно."
            else results.joinToString("\n\n")
    }
}
