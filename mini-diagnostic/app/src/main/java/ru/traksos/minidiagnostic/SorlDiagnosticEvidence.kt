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
// ISO/DIS 14230-3 tables 8.2.2.1/2, https://files.s4wiki.com/docs/ISO-14230-3.pdf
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
        val q=a.payload
        val r=b.payload
        if(q.size!=4 || q[0]!=0x18 || q[1] !in 0..4)return "Формат запроса не поддерживается."
        val address="Адрес ЭБУ в записи · "+MiniKwpServices.hex(a.target!!)
        if(r.size==3 && r[0]==0x7F && r[1]==0x18)
            return address+"\n"+if(r[2]==0x78)"Ожидание ответа. Итогового списка нет."
                else "Отрицательный ответ · "+MiniKwpServices.hex(r[2])
        if(r.size<2 || r[0]!=0x58 || r.size!=2+3*r[1])return "Список не подтверждён. Проверьте формат и длину."
        if(r[1]==0)return address+"\nВ ответе по выбранному фильтру нет записей."
        val rows=r.drop(2).chunked(3)
        if(rows.distinctBy{it.take(2)}.size!=rows.size)return "Повтор кода. Проверьте формат ответа."
        return address+"\nВозможные записи KWP · "+rows.size+"\n"+rows.joinToString("\n"){
            MiniKwpServices.hex(it[0])+MiniKwpServices.hex(it[1])+" · статус "+MiniKwpServices.hex(it[2])
        }
    }
}
