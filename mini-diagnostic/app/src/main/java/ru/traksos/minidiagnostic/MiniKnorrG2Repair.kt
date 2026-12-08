package ru.traksos.minidiagnostic

// Existing exact OEM display examples and separate non-public review candidates.
// Never promote a partial code association or infer wire-level decoding.
internal object MiniKnorrG2Repair {
    private const val system="https://8afjlxvy4piyx8zzzs6kqim.blob.core.windows.net/documents/JQMARmFSI0EBhB_Y136116-004-EN.pdf"
    private const val cables="https://n0c357rmy1njbuit2friqwu.blob.core.windows.net/documents/b5KARmFSI0EBhB_Y136137-004-EN_WEB.pdf"
    private const val safe="Зафиксировать прицеп. При неисправности тормозов не эксплуатировать до оценки специалистом. Электрические проверки целостности и сопротивления — без питания; не подавать внешнее напряжение, не имитировать скорость, не активировать клапаны и не менять параметры."
    private val wheel=MiniRepairMaterial("Y136116 EN004 · Wheel check, стр.2",system+"#page=2")
    private val rsp=MiniRepairMaterial("Y136116 EN004 · RSP и питание, стр.3",system+"#page=3")
    private val pressure=MiniRepairMaterial("Y136116 EN004 · сравнение давлений, стр.1",system+"#page=1")
    private val g20=MiniRepairMaterial("Y136137 EN004 · G2.0/G2.1, стр.12",cables+"#page=12")
    private val g22=MiniRepairMaterial("Y136137 EN004 · G2.2, стр.13",cables+"#page=13")
    private val wheelChecks=listOf("Сопоставить канал датчика с фактической осью и схемой установленного блока.",
        "Осмотреть датчик, импульсное кольцо, крепление кабеля и уплотнения; проверить целостность цепи на обесточенном жгуте.",
        "После ремонта для подтверждения динамической ошибки может потребоваться сигнал вращения; проверку выполняет специалист на оборудованном стенде.")
    private val wheelValues=listOf("В заводском примере Wheel check Y136116 стр.2 проверка air-gap speed недоступна при скорости колеса ниже 1,8 км/ч. Это условие теста, не допуск датчика и не скорость безопасного движения.",
        "Сопротивление датчика и фактический зазор в мм для конкретного исполнения не установлены.")
    private const val wheelWiring="По Y136137: у G2.0/G2.1 в 2S/2M неиспользуемые S-E/S-F защищают заглушками K022848; у G2.2 Premium в 2S/2M — Z005860. Проверить маркировку, тип фиксатора, герметичность и разгрузку жгута; не взаимозаменять заглушки или разъёмы. Контакты не установлены."
    fun lookup(edition:DisplayReferenceEdition,code:String):MiniRepairReference? {
        if(edition!=DisplayReferenceEdition.KNORR_G2_EXAMPLE)return null
        val key=code.trim()
        val row=KnorrG2ExampleReference.lookup(key)?.takeIf{it.exactPair}?:return null
        val focus=when(key){
            "001200"->"Локализовать замыкание S-C на массу; отдельно проверить удлинитель, разъёмы и датчик, особенно повреждения изоляции и влагу."
            "000D00"->"Различить обрыв и замыкание S-C на питание. Проверить соединения, изолированный жгут и датчик; не считать один код доказательством отказа датчика."
            else->return null
        }
        return MiniRepairReference("Knorr TEBS G2, заводской пример ECUtalk/TIM G2. Подтвердить версию модуля; не TEBS4.",
            row.component.orEmpty()+" — "+row.condition.orEmpty(),
            listOf("Сохранить код "+key+", статус, число повторений и историю до очистки.",focus)+wheelChecks+safe,
            wheelValues,wheelWiring,MiniRepairOrientation.links(row.source)+listOf(wheel,g20,g22),true)
    }

    // Review-only entry point: never called by MiniFullRepairCatalog, downloaded
    // repair keys, or public export. Both editions deliberately remain partial.
    fun provisionalReview(edition:DisplayReferenceEdition,code:String):MiniRepairReference? {
        val key=code.trim()
        val row=when(edition){
            DisplayReferenceEdition.KNORR_G2_TD2077->KnorrG2Td2077Reference.lookup(key)
            DisplayReferenceEdition.KNORR_G22_PRESSURE->KnorrG22PressureReference.lookup(key)
            else->null
        }?.takeIf{!it.exactPair}?:return null
        val component=row.component.orEmpty()
        val condition=row.condition.orEmpty()
        val refs=MiniRepairOrientation.links(row.source).toMutableList()
        var values=emptyList<String>()
        var wiring:String?=null
        val steps=when {
            edition==DisplayReferenceEdition.KNORR_G22_PRESSURE -> {
                refs.add(pressure)
                values=listOf("Y338736 EN000 (май 2019): бюллетень относится к G2.2 с ПО до 730.58 включительно и группе 00ED00/00F300/00F500. Это граница применимости бюллетеня, не текущая рекомендуемая версия.")
                listOf("Сохранить код, идентификатор и версию ПО. Сверить применимость бюллетеня у специалиста.",
                    "Проверить давление и герметичность соответствующего контура по документации; не заменять датчик по одному сообщению.",
                    "Привязка P1/P21/P22 пока основана на текстовой копии TD-2077; бюллетень подтверждает только группу кодов. Обновление выполняется в профильной мастерской.")
            }
            component.contains("колес",true)||component.contains("колёс",true)||component.contains("скорост",true) -> {
                refs.addAll(listOf(wheel,g20,g22))
                // No exact per-code sensor/side mapping or numeric values on provisional rows.
                wheelChecks+listOf("Если речь о размере шины и роторе, сверить детали и расчёт конфигурации, не менять кодирование.")
            }
            component.contains("питан",true)&&!component.contains("давлен",true)&&!component.contains("пневмо",true)||component.contains("Масса",true) -> {
                refs.add(rsp)
                listOf("Проверить состояние питающей сети, предохранителей, разъёмов и соответствующих линий массы по подтверждённой схеме.",
                    "Сопоставить сохранённые значения напряжения и ошибки других блоков. Не выполнять активный тест потребления средствами Mini.",
                    "В Y136116 стр.3 падение более 6 В относится к штатному специальному тесту с циклированием клапанов, а не универсальному порогу DTC.")
            }
            component.contains("ускорен",true)||component.contains("монтаж",true)||component.contains("установка",true)||component=="Стабилизация RSP" -> {
                refs.add(rsp)
                listOf("Установить вариант модуля и наличие встроенного акселерометра; осмотреть крепление.",
                    "Для соответствующего RSP в примере Y136116 проверка выполняется на горизонтальной площадке; показанный предел отклонения от вертикали ±5° не является универсальным монтажным допуском.",
                    "Не выполнять калибровку и не изменять параметры по предварительной расшифровке.")
            }
            component.contains("давлен",true)||component.contains("пневмо",true)||component.contains("тормоз",true)||component.contains("модулятор",true) -> {
                refs.add(pressure)
                listOf("Уточнить контур по схеме и оригинальной документации; при конфликте источников не назначать конкретный клапан.",
                    "Специалисту сопоставить показания с контрольным измерением и проверить состояние магистралей и герметичность.",
                    "Не разъединять линии под давлением и не считать код доказательством поломки датчика или модулятора.")
            }
            component.contains("CAN",true)||component.contains("тягач",true)||component.contains("предупреждения",true) ->
                listOf("Сохранить коды тягача и прицепа, проверить совместимость систем и питание обоих блоков.",
                    "Уточнить линию связи или предупреждения по схеме; не объединять различные электрические цепи.")
            component.contains("AUX",true)||component.contains("оборудование",true)||component.contains("ось",true) ->
                listOf("Установить назначение входа/выхода или пневматического канала по фактической комплектации.",
                    "Проверить подключённое устройство и соединения, не активировать выход и не обходить блокировки.")
            component in setOf("ЭБУ","Конфигурация","Ввод в эксплуатацию","Регулирование по нагрузке") ->
                listOf("Сохранить маркировку, версию ПО, параметры и связанные ошибки.",
                    "Проверить штатное питание и конфигурацию, не менять программу или расчёт тормозной системы по предварительному коду.")
            else->listOf("Сопоставить точное сообщение и состояние системы с оригиналом TD-2077.",
                "Проверить связанные сигналы, питание и фактическую комплектацию; не назначать деталь к замене по предварительной записи.")
        }
        return MiniRepairReference("ТОЛЬКО РЕЦЕНЗИРОВАНИЕ: "+edition.title+". Привязка кода не подтверждена оригинальной таблицей; не публиковать как точную расшифровку.",
            component+" — "+condition,listOf("Сохранить исходное сообщение "+key+"; подтвердить версию блока и оригинальную таблицу.")+steps+safe,
            values,wiring,refs.distinct(),false)
    }
}
