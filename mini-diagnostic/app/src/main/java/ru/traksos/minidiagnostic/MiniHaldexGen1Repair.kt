package ru.traksos.minidiagnostic

// Early EB+ only: 000 700 241 / 02.05, printed pages 9–14 and 19 visually
// reviewed. Editorial triage, not a complete OEM service procedure.
internal object MiniHaldexGen1Repair {
    private val source=HaldexEarlyReference.SOURCE
    private fun material(page:Int,title:String)=MiniRepairMaterial("000 700 241 / 02.05 · стр. "+page+" · "+title,source+"#page="+page)
    private val tests=material(19,"измерения")
    private val connectors=material(12,"разъёмы")
    private val diagram4s2m=material(13,"схема 4S/2M")
    private val diagram4s3m=material(14,"схема 4S/3M")
    private const val safe="При неисправности тормозной системы прекратить эксплуатацию до проверки специалистом. Зафиксировать прицеп, исключить опускание подвески. Электрические проверки сопротивления проводить только без питания; не подавать внешнее напряжение и не активировать клапаны."
    private const val scope="Haldex EB+ Gen1, руководство 000 700 241 / 02.05. Только подтверждённое исполнение; не Gen2/Gen3/EB+ 4.0."
    private const val supply="На ISO 7638 (7 контактов): 1 — постоянный плюс (красный), 2 — плюс зажигания (чёрный), 3 — масса зажигания (жёлтый), 4 — масса питания (коричневый). По схемам стр. 13–14; сверить номера на корпусе разъёма, не по положению на рисунке."
    private const val can="ISO 7638: контакт 6 — CAN-H (бело-зелёный), 7 — CAN-L (бело-коричневый); оба идут в POWER A. Цвета только по схемам этой редакции."
    private const val slave="Только схема 4S/3M, стр. 14: связь Master–Slave через POWER B. Красный — возврат ведомого клапана; бело-коричневый — подача; чёрный — сброс; бело-зелёный — сигнальная масса; жёлтый — удержание; белый — сигнал давления; коричневый — 5 В. Номера пинов не установлены; не подавать питание."
    private val wheelPattern=Regex("S(1A|1B|2A|2B) (CONT|SIGNAL|OUTPUT)")
    fun lookup(edition:DisplayReferenceEdition,code:String):MiniRepairReference? {
        if(edition!=DisplayReferenceEdition.HALDEX_GEN1_2005) return null
        val key=code.trim()
        val row=HaldexEarlyReference.lookup(key)?:return null
        val wheel=wheelPattern.matchEntire(key)
        if(wheel!=null){
            val channel=wheel.groupValues[1]
            val focus=when(wheel.groupValues[2]){
                "CONT"->"Отделить датчик от удлинителя и локализовать обрыв либо замыкание в цепи."
                "SIGNAL"->"Проверить крепление датчика и кольца, разъёмы, периодическое нарушение контакта и повреждение кабеля."
                else->"Проверить износ и положение датчика, импульсное кольцо и выходной сигнал."
            }
            return MiniRepairReference(scope,row.first,listOf(focus,
                "Найти канал S"+channel+" на блоке; фактическое колесо определить по схеме осей.",safe),
                listOf("Отключённый датчик, A–B: строго более 1,0 и менее 2,4 кОм.",
                    "A–B: минимум 0,2 В AC при одном обороте за 2 секунды, датчик отключён от ЭБУ; только на безопасном стенде."),
                "Датчик "+channel+" → разъём S"+channel+"; чёрная и коричневая жилы на схемах 4S/2M и 4S/3M. Разъём датчика A/B, рис. 17; номера контактов ЭБУ не указаны.",
                listOf(material(9,"DTC"),connectors,diagram4s2m,diagram4s3m,tests),true)
        }
        var values=emptyList<String>()
        var wiring:String?=null
        val refs=mutableListOf<MiniRepairMaterial>()
        val checks=when {
            key.startsWith("PWR ISO") || key=="PWR LO VOLT" || key=="PWR HI VOLT" -> {
                refs.addAll(listOf(material(11,"DTC питания"),diagram4s2m,diagram4s3m,tests))
                wiring=supply
                values=when(key){
                    "PWR LO VOLT"->listOf("Порог записи DTC: менее 19 В на ЭБУ при возбуждённом клапане подачи; не норма питания, не команда активировать клапан.")
                    "PWR HI VOLT"->listOf("Порог записи DTC: более 32 В на ЭБУ; не допустимый рабочий диапазон.")
                    else->emptyList()
                }
                listOf("Проверить питание тягача, штатные предохранители и соединение ISO 7638.",
                    "Специалисту измерить питание и падение напряжения на соответствующих линиях в штатном режиме; проверить контакт и массу.")
            }
            key.startsWith("TOWED CAN") -> {
                refs.addAll(listOf(material(11,"DTC ISO 11992"),diagram4s2m,diagram4s3m))
                wiring=can
                listOf("Подтвердить семиконтактное подключение и наличие CAN на тягаче.",
                    "Проверить повреждения кабеля, контакты 6/7 и питание обоих блоков; отдельно различать неисправность линии и данных.",
                    "Не переносить нормы CAN легкового автомобиля на эту сеть без документации.")
            }
            key.startsWith("SLAVE VALVE") || key=="SLAVE SUSP LOW" -> {
                refs.addAll(listOf(material(11,"DTC ведомого блока"),diagram4s3m))
                wiring=slave
                listOf("Подтвердить конфигурацию 4S/3M и наличие ведомого узла.",
                    "Проверить обозначенную кодом подсистему и соединение POWER B между блоками.",
                    "При коде замедленного восстановления колеса проверить механику тормоза, пневматические линии и соответствие каналов на стенде.")
            }
            key.startsWith("AUX") || key=="BRAKE PADS" -> {
                refs.addAll(listOf(material(11,"DTC вспомогательных цепей"),connectors,diagram4s2m,tests))
                wiring=if(key=="BRAKE PADS") "На стр. 12 AUX4 предусмотрен для системы контроля износа; подтвердить конфигурацию." else "Определить назначение "+key+" по конфигурации. На примере 4S/2M (стр. 13) AUX1 связан с COLAS, AUX2 — ILAS-E; не универсально."
                if(key in setOf("AUX1","AUX2","AUX3")) values=listOf("Только после подтверждения установленного COLAS или ILAS-E из рис. 19/20: на отключённой катушке между + и − строго более 79 и менее 96 Ом. Не норма для тормозных соленоидов EPRV.")
                listOf("Установить назначение цепи, осмотреть кабель и разъёмы.",
                    if(key=="BRAKE PADS") "Проверить фактическое состояние накладок и цепь контроля износа; не обходить предупреждение."
                    else "Проверить соответствующий компонент по его документации, не считать AUX универсальным выходом.")
            }
            key.startsWith("REV SWITCH") -> {
                refs.addAll(listOf(material(10,"DTC реле давления"),connectors,diagram4s2m,diagram4s3m))
                wiring="Опциональный выключатель давления REV → PSW: красный OPEN, чёрный B−, жёлтый CLOSED (стр. 13–14). Не перемыкать контакты."
                listOf("Подтвердить наличие опционального реле давления REV.",
                    "Различить электрическую неисправность и отсутствие переключения при штатном давлении; проверить соединения и пневматическую часть по заводской процедуре.")
            }
            key.endsWith("SLOW REC") -> {
                refs.add(material(10,"DTC восстановления колеса"))
                listOf("Уточнить колесо по конфигурации модулятора.",
                    "Специалисту проверить свободное отпускание тормоза, механическую часть, подшипник, возвратный механизм и отсутствие пережатых магистралей.",
                    "Проверить соответствие датчиков и пневматических каналов схеме; испытание только на безопасном стенде.")
            }
            key.startsWith("BRK APPLY") || Regex("EPRV (21|22) (HOLD|DUMP) .*").matches(key) -> {
                refs.add(material(if(key.startsWith("EPRV 22"))10 else 9,"DTC клапанов"))
                listOf("Определить клапан подачи, удержания или сброса по буквальному коду.",
                    when {
                        key.endsWith("SC DRIVE")->"Зафиксировать признак постоянного возбуждения; не подавать питание на катушку, передать блок специалисту."
                        key.endsWith(" SC")->"Проверить возможное замыкание в соответствующей цепи по сервисной схеме."
                        key.endsWith(" OC")->"Проверить соединения и возможный обрыв цепи."
                        else->"Проверить цепь управления и связанные коды; конкретный вид повреждения не установлен."
                    },"Норма катушки тормозного клапана в этой карточке не подтверждена.")
            }
            key.startsWith("DEMAND") || key.startsWith("RESR") || key.startsWith("SUSP") || key.contains(" DEL ") || key=="PNEUMATIC DEMAND LOSS" -> {
                refs.add(material(if(key=="PNEUMATIC DEMAND LOSS")11 else 10,"DTC давления"))
                listOf("Уточнить соответствующий канал давления и связанные ошибки.",
                    if(key.endsWith(" SC") || key.endsWith(" OC")) "Проверить цепь датчика по схеме, отдельно исключить повреждение кабеля."
                    else "Специалисту сопоставить штатные данные с контрольным измерением по процедуре изготовителя.",
                    "Не вскрывать пневматическую систему под давлением; код не доказывает неисправность датчика.")
            }
            key.startsWith("LAT ACC") -> {
                refs.add(material(11,"DTC бокового ускорения"))
                listOf("Подтвердить наличие соответствующего датчика и его исполнение.",
                    "Проверить крепление, соединения и связанный сигнал по документации; не менять настройки устойчивости.")
            }
            key.startsWith("ECU ") || key=="PWR UNSPEC" -> {
                refs.addAll(listOf(material(11,"DTC ЭБУ"),tests))
                values=listOf("Целостность массы между кронштейном ECU/EPRV и шасси: целевое 0 Ом, менее 5 Ом, без питания; рис. 18. Это не сопротивление цепи питания TCM/ECU.")
                listOf("Сохранить коды, маркировку, конфигурацию и историю питания.",
                    "Проверить питание и соединение кронштейна с шасси до вывода о внутреннем отказе; не программировать блок по одному коду.")
            }
            else -> return null
        }
        return MiniRepairReference(scope,row.first+" — "+row.second,
            listOf("Сохранить сообщение "+key+" и связанные ошибки.")+checks+safe,
            values,wiring,refs,true)
    }
}
