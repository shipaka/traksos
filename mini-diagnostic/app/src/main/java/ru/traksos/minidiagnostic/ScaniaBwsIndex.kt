package ru.traksos.minidiagnostic

import java.util.Locale

/**
 * Scania 11:90-01 issue 1 (2013), pp. 6–11, 23–24, 57, 129, 136.
 * Bodywork network only. Passive lookup of FROM-vehicle IDs, never a scan.
 * No payload is passed to the diagnostic DM1 parser or to a transport.
 */
internal object ScaniaBwsIndex {
    val sources = linkedMapOf(
        "00" to "EMS · двигатель", "03" to "GMS · коробка передач", "0B" to "BMS · тормоза",
        "10" to "RET · ретардер", "17" to "ICL · приборы", "1D" to "LAS · сигнализация",
        "1E" to "VIS · освещение", "27" to "COO · координатор", "2E" to "BWS · надстройка",
        "2F" to "SMS · подвеска", "30" to "APS · подготовка воздуха", "EE" to "TCO · тахограф"
    )
    private const val V0 = "с 21.01.2005"
    private const val V1 = "с 21.10.2005"
    private const val V2 = "с 28.02.2007"
    private const val LATE = "с 09.2008"
    const val warning = "Только внешний CAN надстройки BWS по 11:90-01. DM1 здесь сообщает о связи и лампах. " +
        "По нему нельзя определить наличие или отсутствие кодов неисправностей. Для BMS смотрите EBC1."
    data class Message(val id:String,val name:String,val since:String,val special:String?=null) {
        val sa get()=id.takeLast(2)
        val sender get()=special ?: sources.getValue(sa)
        val pgn:Int get() {
            val value = id.substring(0,6).toInt(16) and 0x3FFFF
            return if(((value ushr 8) and 255)<240) value and 0x3FF00 else value
        }
        val text get() = "$id · $sender\n$name · PGN $pgn · $since"
    }
    val messages = listOf(
        Message("18FEDA2E","Версия интерфейса BWS",V1),
        Message("0CF00400","EEC1 · двигатель",V0),
        Message("0CF00300","EEC2 · двигатель",V0),
        Message("18FEEE00","Температура двигателя",V0),
        Message("18FEE500","Моточасы и обороты",V0),
        Message("18FEE900","Суммарный расход топлива",V0),
        Message("18FEF200","Текущий расход топлива",V0),
        Message("18FEF100","Круиз-контроль и скорость",V0),
        Message("18FEF600","Впуск и выпуск",V0),
        Message("18ECFF00","Объявление многочастной передачи. Нужен вложенный PGN",V0),
        Message("18EBFF00","Фрагмент передачи. Содержание без сборки неизвестно",V0),
        Message("0CF00203","ETC1 · Opticruise или Allison",V0),
        Message("18F00503","ETC2 · трансмиссия",V0),
        Message("18FEF803","Жидкость КПП Allison",V0),
        Message("18F00010","ERC1 · ретардер или Allison",V0),
        Message("18F00627","EAC1-K · блокировки",V0),
        Message("18FEF527","Наружные условия",V0),
        Message("18FEFC27","Показания приборов",V0),
        Message("18FEEF27","Давления и уровни жидкостей двигателя",V0),
        Message("18FEAE30","Давление в пневмосистеме",V0),
        Message("18FEEA2F","Масса машины при наличии датчиков подвески",V0),
        Message("0CFE6CEE","Тахограф TCO1",V0),
        Message("18FEC1EE","Пробег с высоким разрешением",V0),
        Message("18D0FF17","Подсветка приборов",V0),
        Message("18FEE617","Время и дата",V0),
        Message("18F0010B","EBC1 · тормоза и состояние ламп",V0),
        Message("1CFEAC0B","EBC4 · остаток накладок при EBS",V0),
        Message("0CFF8100","DLN2 · сообщение двигателя",V1),
        Message("18FFA103","Трансмиссия · Opticruise или механическая КПП",V1),
        // 18FEFB10 is omitted: sender text and SA table conflict.
        Message("18FFA027","DLN5 · трансмиссия через координатор",V1),
        Message("0CFFB027","Общие сведения координатора 1",V1),
        Message("0CFFAF27","Общие сведения координатора 2",V1),
        Message("18FF9027","Сведения об отборе мощности при наличии КОМ",V1),
        Message("18FFB11E","Освещение · CUV",V1),
        Message("18FFB41D","Состояние охранной системы LAS",V1),
        Message("0CFFE82E","Состояние надстройки 1",V2),
        Message("18FE4A03","ETC7 · Allison",V2),
        Message("0CFE5A27","Пневмоподвеска через координатор",LATE),
        Message("18FF9617","Сведения о кабине",LATE),
        Message("18FFFD64","Событие столкновения",LATE,"CSS · только этот ID"),
        Message("18FF8800","DLN8 · двигатель",LATE),
        Message("0CFF190B","Скорости колёс",LATE),
        Message("18FDC40B","EBC5 · тормозная система",LATE),
        Message("0CF00243","ETC1-CV · гидротрансформатор ZF",LATE,"GMS · только этот ID"),
        Message("18FFA104","Сообщение полноприводной трансмиссии",LATE,"AWD · только этот ID"),
        Message("18FEEA17","Масса машины через приборную панель",LATE)
    )
    private val byId = messages.associateBy { it.id }.also { require(it.size==messages.size) }
    private val frame = Regex("([A-Fa-f0-9]{8})(?:#([A-Fa-f0-9]{16}))?")
    private fun lamp(bits:Int) = when(bits and 3) {
        0 -> "выключена"
        1 -> "включена"
        2 -> "резерв"
        else -> "нет сведений"
    }
    private fun version(data:String):String {
        // Count=1, one ASCII digit, delimiter at byte 3. Bytes 4..8 undefined.
        return when(data.take(6)) {
            "01312A" -> "Интерфейс BWS версии 1"
            "01322A" -> "Интерфейс BWS версии 2"
            else -> "Версия интерфейса не подтверждена"
        }
    }
    fun describe(raw:String):String? {
        val match = frame.matchEntire(raw.trim()) ?: return null
        val id = match.groupValues[1].uppercase(Locale.ROOT)
        val data = match.groupValues[2].uppercase(Locale.ROOT)
        val sa = id.takeLast(2)
        if(id.startsWith("18FECA")) {
            val name = sources[sa] ?: return null
            val base = "$id · $name\nDM1 BWS · PGN 65226 · коды по этому кадру не определяются"
            if(sa=="0B")return base + "\nДля ламп BMS нужен EBC1 · 18F0010B"
            if(data.isEmpty())return base
            val b = data.take(2).toInt(16)
            return base + "\nЖёлтая лампа · " + lamp(b ushr 2) + " · Красная · " + lamp(b ushr 4)
        }
        val entry = byId[id] ?: return null
        return entry.text + if(id=="18FEDA2E" && data.isNotEmpty()) "\n" + version(data) else ""
    }
    fun review(lines:String):List<String> = lines.lineSequence().filter { it.isNotBlank() }.take(64)
        .mapIndexed { i,line -> "№" + (i+1) + " · " + (describe(line)
            ?: "Нет соответствия. Проверьте сеть и формат ID или ID#данные.") }.toList()
}
