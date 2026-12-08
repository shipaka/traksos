package ru.traksos.minidiagnostic

// Separate auxiliary modules, not the TEBS modulator itself. Exact existing
// display pairs only; never infer a raw DTC or promote partial fields.
internal object MiniWabcoAuxRepair {
    private const val routerSource="https://www.wabco-customercentre.com/catalog/docs/8150101763.pdf"
    private const val safe="Зафиксировать прицеп и исключить движение/опускание подвески. При неисправности тормозов не эксплуатировать до оценки специалистом. Проверять сопротивление без питания; не подавать внешнее напряжение, не активировать клапаны и не отключать защитные функции."
    private fun routerPage(n:Int,title:String)=MiniRepairMaterial("8150101763 / 05.2010 · стр. "+n+" · "+title,routerSource+"#page="+n)
    private val routerRefs=listOf(routerPage(9,"варианты и подключения"),routerPage(10,"контакты"),routerPage(21,"сообщения"))
    private const val din="DIN-байонет Z / X1 / X2 по таблице 3.3: 1 CAN-L, 2 CAN-H, 3 WALA (предупреждение), 4 масса клеммы 15, 5 масса, 6 клемма 15, 7 клемма 30. Номера DIN не равны номерам внешней ISO 7638. Проверить маркировку, тип разъёма и рисунок оригинала."
    private const val variants="Router 4461220500/0520/0540 имеет X2; Repeater 4461220510/0530 — только X1. Вход Y предусмотрен у Router 0540 и Repeater 0510/0530. Не подключать отсутствующие порты."
    fun lookup(edition:DisplayReferenceEdition,code:String):MiniRepairReference? {
        val key=code.trim()
        return when(edition){
            DisplayReferenceEdition.WABCO_CAN_ROUTER -> router(key)
            DisplayReferenceEdition.WABCO_ELEX -> elex(key)
            else -> null
        }
    }
    private fun router(key:String):MiniRepairReference? {
        val row=WabcoRouterReference.lookup(key)?.takeIf{it.exactPair}?:return null
        val refs=routerRefs.toMutableList()
        var values=emptyList<String>()
        var wiring:String?=null
        val steps=when(key){
            "25103","25104","18103","18104","18203","18204" -> {
                val port=when(key.take(3)){"251"->"Z / POWER_IN";"181"->"X1 / POWER_OUT1";else->"X2 / POWER_OUT2 (только Router)"}
                wiring=port+". "+din
                if(key=="25104")values=listOf("Условие сообщения 25104: питание от тягача ниже 8 В либо разрыв цепи контакта 1/2 внешнего ISO 7638. Это порог сообщения, не штатный диапазон.")
                val fuse=when(key){"18104"->"Проверить внутренние F1 и F4 по наклейке корпуса.";"18204"->"Проверить внутренние F2 и F3 по наклейке корпуса.";else->"Проверить питающую цепь и массу по схеме."}
                refs.addAll(listOf(routerPage(15,"предохранители"),routerPage(16,"наклейка корпуса")))
                listOf("Проверить наличие соответствующего порта и источник питания тягача.",
                    "Сопоставить напряжение на входе и указанном выходе в штатном режиме; проверить контакты, жгут и соединения массы.",
                    fuse,"На рисунке наклейки приведены два 5 А и два 15 А; конкретный номинал сверять по наклейке установленного устройства. Не перемыкать предохранитель и не увеличивать номинал.")
            }
            "22005","18305","18312","18405","18413" -> {
                val port=when(key){"22005"->"Z / POWER_IN";"18305","18312"->"X1 / POWER_OUT1";else->"X2 / POWER_OUT2 (только Router)"}
                wiring=port+". "+din+" На внешнем ISO 7638 CAN-H/L находятся на контактах 6/7; не путать с DIN."
                if(key=="18413")values=listOf("Документ 05.2010: максимум пять транспортных средств с Trailer EBS в данной конфигурации; сообщение связано с обнаружением шестого. Не универсальный предел для других систем.")
                listOf("Сохранить отчёты тягача, маршрутизатора и подключённых модуляторов.",
                    if(key=="18413") "Проверить фактическую конфигурацию автопоезда и соответствие проекту; не отключать тормозные блоки для обхода предупреждения."
                    else if(key=="18312") "Проверить, действительно ли модулятор подключён к X1 и не перепутаны вход/выходы."
                    else "Проверить соответствующий участок CAN и соединения, целостность обеих жил и питание участников.",
                    "Не переносить нормы сопротивления другой CAN-сети без проверки топологии.")
            }
            "7803","7804","7805","7813" -> {
                wiring="Y: 1 питание датчика, 2 масса, 3 сигнал. Датчик 4410441010/1020; для TEBS E1 при наличии соответствующего Y. У TEBS D датчик подключается к IN/OUT 2 модулятора, не к Y. Сверить схему и версию."
                listOf("Подтвердить наличие внешнего датчика заданного давления и вариант блока.",
                    if(key=="7813") "Специалисту сопоставить показания с контрольным измерением и проверить пневматическое подключение управляющей линии." else "Проверить жгут датчика, разъёмы и питание по схеме; конкретный электрический дефект сообщением не установлен.",
                    "Не разъединять линии под давлением; напряжение питания датчика не указано в этой таблице.")
            }
            else -> return null
        }
        return MiniRepairReference("WABCO CAN Router/Repeater, 8150101763, 05.2010. "+variants,row.component.orEmpty()+" — "+row.condition.orEmpty(),
            listOf("Сохранить точное сообщение "+key+" и связанные ошибки.")+steps+safe,values,wiring,refs.distinct(),true)
    }
    private fun elex(key:String):MiniRepairReference? {
        val row=WabcoElexReference.lookup(key)?.takeIf{it.exactPair}?:return null
        val component=row.component.orEmpty()
        val condition=row.condition.orEmpty()
        val canonical=Regex("[0-9]{4}-[0-9]{2}").find(row.source.orEmpty())?.value.orEmpty()
        var values=emptyList<String>()
        var wiring:String?=null
        val steps=when {
            canonical in setOf("4016-03","4016-04","4017-03","4017-04") -> {
                values=when(canonical){
                    "4016-03"->listOf("Порог записи DTC: выше 30 В.")
                    "4016-04"->listOf("Порог записи DTC: ниже 9 В.")
                    "4017-04"->listOf("Порог отключения контроля заднего хода: ниже 19 В.")
                    else->emptyList()
                }
                listOf("Проверить входное питание ELEX, предохранители, массы и соединения в штатном режиме.",
                    "Различать порог сообщения и рабочий диапазон; при отключении контроля заднего хода не полагаться на эту функцию.")
            }
            canonical=="2514-12" -> {
                wiring="По руководству 12.2018 стр.40: проверяемая пара GIO13/1 и GIO13/3, цепи тормозного сигнала и подтверждения; не перемыкать."
                listOf("Проверить изоляцию между указанными цепями и соединения по схеме установленного ELEX.","Не подавать имитированные запросы торможения.")
            }
            canonical=="4064-12" -> {
                values=listOf("В описанном многовольтном режиме ELEX — не более трёх 12-вольтовых компонентов; не универсальный предел для всех модификаций.")
                listOf("Проверить установленное оборудование и сохранённую конфигурацию.","Согласовать исправление с изготовителем; не отключать защиту для обхода ограничения.")
            }
            component.contains("CAN",true)||component.contains("LIN",true)||component.contains("Связь",true)||component.contains("Пульт",true) -> {
                if(canonical=="2945-09")wiring="По стр.40: CAN к тягачу через кабель питания ELEX, контакты 2/3 (бело-зелёная и бело-коричневая жилы). Полярность пары в этой строке не установлена. Сверить порт производителя кузова."
                listOf("Установить конкретную сеть и отсутствующий участник, сохранить ошибки обоих блоков.",
                    "Проверить питание участников, разъёмы и соответствующую линию связи; CAN и LIN не взаимозаменяемы.")
            }
            component.contains("ультразвук",true)||component.contains("расстояни",true)||component.contains("Датчики GIO",true) ->
                listOf("Подтвердить вариант датчика и фактическое место по маркировке и конфигурации; при противоречии в источнике сторону не назначать.",
                    "Проверить загрязнение, крепление, кабель и питание соответствующей цепи; не испытывать движением к препятствию.")
            component.contains("давлен",true)||component.contains("пневмо",true)||component.contains("клапан",true) ->
                listOf("Установить конкретный датчик или исполнительный контур и проверить связанные ошибки.",
                    "При электрическом отклонении проверить жгут; при отклонении давления специалисту сопоставить штатные данные с контрольным измерением. Не вскрывать линии под давлением.")
            component.contains("TailGUARD",true)||component.contains("торможен",true)||component.contains("скорост",true)||component.contains("заднего хода",true) ->
                listOf("Проверить наличие функции и согласованность сохранённых сигналов тягача, ELEX и TEBS.",
                    "Проверить питание, разъёмы и установку относящегося оборудования; не имитировать сигналы торможения, скорость или препятствия.")
            component.contains("Параметры",true)||condition.contains("настройк",true)||condition.contains("конфигурац",true) ->
                listOf("Сохранить параметры, идентификатор модуля и комплектацию.",
                    "Сопоставить предусмотренные и фактически подключённые устройства; не менять настройки по одному коду.")
            else -> listOf("По схеме и маркировке определить указанный вход, выход, датчик или лампу; проверить соединение и соответствующий компонент.",
                "Не переносить назначения контактов других GIO и не подавать питание на входы.")
        }
        val electrical=when{
            condition.contains("КЗ на массу",true)->"Локализовать возможное замыкание на массу на изолированном жгуте."
            condition.contains("КЗ на питание",true)||condition.contains("КЗ на 24",true)->"Проверить возможную связь цепи с питающими жилами."
            condition.contains("обрыв",true)||condition.contains("не подключ",true)||condition.contains("нет подключ",true)->"Проверить непрерывность и правильность соединения цепи по схеме."
            else->"Не считать условие регистрации кода доказательством отказа детали."
        }
        return MiniRepairReference("WABCO ELEX, SmartBoard 8150101383, 12.2018; отдельный модуль расширения. Редакционная ориентировочная диагностика по существующим парам; подтвердить исполнение.",
            component+" — "+condition,listOf("Сохранить исходное сообщение и сопутствующие ошибки.",electrical)+steps+safe,values,wiring,
            MiniRepairOrientation.links(row.source),false)
    }
}
