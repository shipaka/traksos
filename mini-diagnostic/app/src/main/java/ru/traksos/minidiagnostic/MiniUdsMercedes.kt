package ru.traksos.minidiagnostic

/** Body and chassis families stay separate, even at the change of generation in 2019.
 * ECU keys identify catalogue variants, not the list of units in the vehicle.
 * Actros 963: https://www.truckspares365.co.uk/hub/wp-content/uploads/2022/08/Mercedes-Benz-Actros-electronic-systems-Model-963.pdf
 * PPC A56: G0T, Daimler 1511-9624-04-02-F-102 and GF00.19-W-9994F.
 * STCU / ICM: Daimler, New Unimog Generation 405 pp. 38, 64, 87.
 * https://www.truckspares365.co.uk/hub/wp-content/uploads/2022/08/Mercedes-Benz-Unimog-Series-405-Service-Manual.pdf
 */
internal object MiniUdsMercedes {
    private val priority=listOf("01","00","03","0B","3D","25","17","30","2F","0F","EE")
    private val labels=mapOf(
        "01" to "Двигатель","00" to "Силовой агрегат","03" to "Коробка передач","0B" to "Тормоза",
        "3D" to "Нейтрализация выхлопа","25" to "Шлюз","17" to "Приборная панель",
        "30" to "Подготовка воздуха","2F" to "Подвеска","0F" to "Ретардер","EE" to "Тахограф",
        "11" to "Прогнозирующий круиз-контроль","33" to "Давление в шинах","13" to "Угол руля",
        "19" to "Климат","EC" to "Дверь водителя","ED" to "Дверь пассажира","53" to "Система удержания",
        "38" to "Подруливающая ось","3A" to "Дополнительный отопитель","47" to "Интерфейс шасси",
        "34" to "Замок зажигания","98" to "Обслуживание","31" to "Переключатели","E6" to "Модуль надстройки"
    )
    private const val cable="Нужна диагностическая CAN 500 кбит/с на 6/14 прямого разъёма OBD-16. Сверьте схему шасси. Не подключайтесь к FMS."
    private fun family(id:Int,name:String):MiniUdsGroup {
        val paths=MercedesCanCatalog.paths.filter{
            id in it.profiles || (it.address=="11" && id in setOf(60,61,63,65))
        }.sortedBy{priority.indexOf(it.address).takeIf{n->n>=0} ?: priority.size}
        val condition=MiniAddressMercedes.condition("MB_"+id)+
            if(id in setOf(60,61,63,64,65))" Для 1846 и 2546 только OM 470 Евро VI." else ""
        return MiniUdsGroup("MB_"+id,"Mercedes-Benz · "+name,listOf(condition,cable).filter{it.isNotBlank()}.joinToString(" "),paths.map{p->
            val label=labels[p.address]?.let{it+" · "+p.role} ?: p.role
            MiniUdsTarget(p.address,label,"F1")
        })
    }
    // 405 pp. 63–64, X100 (CAN10) and A2. Same functional labels as the
    // corresponding truck keys. A103 is MUX3 here, not MUX1 in the Econic.
    private fun unimog():MiniUdsGroup {
        val standard=listOf("01","00","03","0B","3D","25","17","EE","19","31","97","98","E5","E6","FC")
            .map{address->
                val p=MercedesCanCatalog.paths.single{it.address==address}
                MiniUdsTarget(address,labels[address]?.let{it+" · "+p.role} ?: p.role,"F1")
            }
        return MiniUdsGroup("MB_405","Mercedes-Benz · Unimog 405 · UGE",
            cable+" Только новое поколение 405 со STCU A305, X100 и CAN10. ICM — функция STCU. Адреса основных систем сопоставлены по назначению.",
            standard+listOf(MiniUdsTarget("D0","Управление спецтехникой STCU","F1"),
                MiniUdsTarget("2E","Гидростатический привод ICM","F1"),
                MiniUdsTarget("8C","Мультиплексор MUX3","F1")))
    }
    val groups by lazy {
        listOf(
            family(60,"Actros MP4 · 2012–2019"),
            family(61,"Actros MP5 · 2019–2023"),
            family(63,"Antos · 2014–2019"),
            family(64,"Arocs 4 · 2013–2019"),
            family(65,"Arocs 5 · 2019–2024"),
            family(67,"Atego 3 · 2013–2021"),
            family(68,"Atego 3 · 2021–2024"),
            family(92,"Econic · 2014–2020"),
            family(93,"Econic · 2020–2024"),
            unimog()
        )
    }
}
