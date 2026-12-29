package ru.traksos.minidiagnostic

/** Display only. DTNA SS 1033423 p.2 and Allison 6th Gen Datalink 2022 p.40.
 * Never use suggested roles as a target, a make, or a DTC dictionary key. */
internal object MiniJ1939SourceGuide {
    private val roles=mapOf(
        0 to "Двигатель 1",
        1 to "Двигатель 2",
        3 to "КПП 1",
        4 to "КПП 2",
        5 to "Основной селектор КПП",
        6 to "Дополнительный селектор КПП",
        7 to "Отбор мощности",
        11 to "Тормоза / ABS",
        15 to "Моторный тормоз",
        16 to "Замедлитель трансмиссии",
        17 to "Круиз-контроль",
        18 to "Топливная система",
        19 to "Рулевое управление",
        23 to "Приборная панель",
        24 to "Регистратор поездки",
        25 to "Климат 1",
        33 to "Кузовная электроника",
        37 to "Внешний шлюз",
        39 to "Управляющий компьютер 1",
        40 to "Дисплей кабины 1",
        41 to "Выпускной тормоз",
        42 to "Контроль дистанции",
        43 to "Встроенная диагностика",
        45 to "Система длительного торможения",
        47 to "Подвеска",
        49 to "Управление кабиной 1",
        50 to "Управление кабиной 2",
        51 to "Контроль давления в шинах",
        58 to "Климат 2",
        61 to "Очистка выхлопа",
        69 to "Дополнительный отопитель",
        71 to "Электроника шасси",
        74 to "Сотовая связь",
        83 to "Система удержания / подушки безопасности",
        90 to "Силовой агрегат",
        127 to "Многофункциональная камера",
        128 to "Расширение переключателей 1",
        160 to "Дисплей OnGuard по DTNA",
        184 to "Сетевой мост прицепа 3",
        192 to "Сетевой мост прицепа 2",
        200 to "Сетевой мост прицепа 1",
        209 to "Камера Bendix по DTNA",
        232 to "Обработка изображения дороги",
        236 to "Дверь 1",
        237 to "Дверь 2",
        238 to "Тахограф",
        247 to "Вспомогательная силовая установка",
        249 to "Внешний диагностический прибор 1",
        250 to "Внешний диагностический прибор 2",
        251 to "Бортовой регистратор"
    )
    private fun commands()=buildList {
        add("Справка CDP+ · возможные запросы, не журнал отправки")
        for(dm in listOf(CdpEmissionRead.DM1,CdpEmissionRead.DM2)){
            val kind=if(dm==CdpEmissionRead.DM1)"активные" else "ранее активные"
            add("$dm · $kind · PGN ${dm.pgn} · "+CdpJ1939Envelope.request(dm))
        }
        val names=mapOf(65231 to "DM6",65236 to "DM12",64949 to "DM23",64898 to "DM27",64896 to "DM28",
            64965 to "ЭБУ",65259 to "Компонент",65242 to "ПО")
        for(group in listOf(ExtraSnapshot.OBD_FAULTS,ExtraSnapshot.IDENTITY)){
            for(pgn in group.keys){
                val name=names[pgn] ?: continue
                add("$name · PGN $pgn · "+group.request(pgn))
            }
        }
    }.joinToString("\n")

    fun details(plan:MiniDriverPlan,rows:List<MiniScanBlock>):String? {
        val routes=plan.steps(true).filterIsInstance<MiniDriverStep.Network>().map{it.route}.distinct()
        if(routes.isEmpty() || !plan.current())return null
        // Model-specific views retain priority even for ambiguous or unknown SA.
        val generic=plan.international==null && plan.truck?.make !in setOf("Volvo","Freightliner")
        val lines=routes.mapNotNull{route->
            val prefix=route.name+"/"
            val seen=rows.asSequence().filter{it.responded && !it.refused && it.id.startsWith(prefix)}
                .mapNotNull{row->row.id.removePrefix(prefix).toIntOrNull()?.takeIf{
                    it in 0..253 && row.id==prefix+it}}
                .distinct().sorted().toList()
            if(seen.isEmpty())return@mapNotNull null
            route.label+"\n"+seen.joinToString("\n"){sa->
                val role=if(generic)roles[sa] else null
                "SA $sa (0x"+sa.toString(16).uppercase().padStart(2,'0')+")"+
                    (role?.let{" · возможно, "+it} ?: "")
            }
        }
        if(lines.isEmpty())return null
        return lines.joinToString("\n")+"\nНазначения ориентировочные. Адрес не подтверждает модель ЭБУ или полноту списка ошибок.\n"+commands()
    }
}
