package ru.traksos.minidiagnostic

// DIAG++ display reference, not an on-wire decoder. Values are confined
// to the actual example and confirmed hardware; no cross-generation inference.
internal object MiniHaldexEb4Repair {
    private const val guide="https://www.haldex.com/globalassets/europe/61.-documents/ebs-system/006300056_en.pdf"
    private const val scope="Haldex EB+ 4.0, DIAG++ 2025, руководство 006300056 EN. Ручная справка по отображаемому коду; точную комплектацию подтвердить."
    private const val safe="Зафиксировать прицеп и исключить движение/опускание подвески. При неисправности тормозов не эксплуатировать до проверки специалистом. Не активировать клапаны, не изменять конфигурацию и не подавать внешнее питание на неизвестные контакты."
    private fun material(page:Int,title:String)=MiniRepairMaterial("DIAG++ 2025 · стр. "+page+" · "+title,guide+"#page="+page)
    private val continuity=setOf("0x01","0x09","0x11","0x19","0x21","0x29","0x31","0x39")
    private val integrity=setOf("0x03","0x0B","0x13","0x1B","0x23","0x2B","0x33")
    private val output=setOf("0x04","0x0C","0x14","0x1C","0x24","0x2C","0x34")
    private val valveNames=setOf("BRK apply master electric failure","EPRV 21 master hold electric failure",
        "EPRV 21 master dump electric failure","EPRV 22 master hold electric failure","EPRV 22 master dump electric failure")
    fun lookup(edition:DisplayReferenceEdition,code:String):MiniRepairReference? {
        if(edition!=DisplayReferenceEdition.HALDEX_EB4_DIAG_EXAMPLE) return null
        val key=code.trim()
        val row=HaldexEb4DiagReference.lookup(key)?.takeIf{it.exactPair}?:return null
        // Every alias must resolve to the same existing display observation.
        val wheel=(continuity+integrity+output).firstOrNull{HaldexEb4DiagReference.lookup(it)==row}
        var measurements=emptyList<String>()
        var wiring:String?=null
        val refs=mutableListOf<MiniRepairMaterial>()
        val checks=when {
            wheel!=null -> {
                refs.add(material(29,"колёсные датчики и пример 0x01"))
                val focus=when(wheel){
                    in continuity -> "Локализовать нарушение целостности между датчиком, удлинителем и соответствующим входом блока."
                    in integrity -> "Проверить крепление датчика и импульсного кольца, повреждение кабеля и периодическую потерю контакта."
                    else -> "Проверить состояние датчика и кольца, оценить выходной сигнал по методике для установленного датчика."
                }
                if(wheel=="0x01"){
                    measurements=listOf("Для примера S1A continuity на стр. 29: сопротивление датчика строго больше 1,0 и меньше 2,4 кОм.",
                        "Выходной сигнал датчика в том же примере: не менее 0,2 В AC. Скорость вращения на этой странице не указана; измерять только по подтверждённой методике на безопасном стенде.")
                    wiring="Датчик 1A → удлинитель → вход S1A; сверить принадлежность канала по конфигурации. Номера пинов и цвета не приведены."
                } else {
                    wiring="Канал из буквального сообщения: "+row.component+". Точный порт, датчик и ведомый блок определить по схеме исполнения. Нормы примера 0x01 не назначены автоматически."
                }
                listOf(focus,"Проверить соответствие количества датчиков и подключённых каналов штатной конфигурации, не меняя её.",
                    "Проверки цепи выполнить без питания; после устранения неисправности требуется квалифицированная проверка EOLT.")
            }
            key in valveNames -> {
                refs.add(material(26,"именные сообщения модулятора"))
                listOf("Установить конкретный клапан основного модулятора по точному сообщению.",
                    "Проверить сопутствующие ошибки, питание, видимые повреждения кабелей и разъёмов.",
                    "Тип электрического повреждения, сопротивление катушки и контакты этой страницей не установлены; не подменять код универсальной распиновкой.")
            }
            key=="AUX 4 OC" || key=="AUX 4 SC" -> {
                refs.addAll(listOf(material(59,"контроль износа"),material(61,"цепь LWI")))
                measurements=listOf("Только жгут Haldex Spider 844 361 xxx, со всеми исправными датчиками износа и отключённым AUX4: внутреннее сопротивление 4,7 кОм.",
                    "Оставшийся контакт относительно двух используемых должен быть электрически изолирован (бесконечное сопротивление). Допуск для 4,7 кОм на странице не задан.")
                wiring="Только указанный Spider: красная жила 5 В и жёлтая сигнальная — пара для измерения сопротивления при отключённом жгуте. Не подавать 5 В извне. Номера контактов не подтверждены."
                listOf("Подтвердить, что AUX4 настроен для контроля износа и установлен именно этот жгут.",
                    if(key.endsWith("OC")) "Проверить фактический износ накладок и разрыв цепи; не заменять жгут до проверки датчиков."
                    else "Проверить повреждение жгута и нарушение изоляции; сообщение не доказывает умышленного вмешательства.",
                    "Не обходить контроль износа; подтверждение ремонта и сброс — только после фактического устранения причины специалистом.")
            }
            key=="External TPMS" -> {
                refs.add(material(41,"TPMS 1.0"))
                listOf("Уточнить наличие и поколение TPMS. Для примера 1.0 различить отсутствие RCU и активное пороговое предупреждение.",
                    "Проверить фактическое давление и состояние шин, температуру и связь с приёмником; нормативы — по конкретным шинам и настройке.",
                    "Не считать это сообщение доказательством отказа RCU и не применять автоматически к TPMS 2.0.")
            }
            key=="Soft Docking" -> {
                refs.add(material(135,"общий DTC Soft Docking"))
                listOf("Подтвердить наличие Soft Docking и соответствие штатной конфигурации.",
                    "Осмотреть датчики приближения, их крепления и видимые повреждения соединений; не проводить проверку движением к препятствию.",
                    "В редакции 2025 общий DTC не определяет конкретный неисправный элемент; использовать отдельное руководство для дальнейшей диагностики.")
            }
            else -> return null
        }
        // Keep alias cards identical: no key-specific label in the body.
        return MiniRepairReference(scope,row.component.orEmpty()+" — "+row.condition.orEmpty(),
            listOf("Сохранить полный отчёт, активные и сохранённые сообщения до любых действий.")+checks+safe,
            measurements,wiring,refs,true)
    }
}
