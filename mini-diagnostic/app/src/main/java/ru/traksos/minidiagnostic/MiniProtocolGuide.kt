package ru.traksos.minidiagnostic

/** Display projections only. Transport, speed and identifiers come from typed plans. */
internal object MiniProtocolGuide {
    data class Link(val name:String,val rate:String,val pins:String,val help:String){
        val summary get()="$name · $rate"
    }
    private const val auto="подберёт адаптер"
    private const val preset="скорость задаёт профиль CDP+"
    private const val loom="контакты по схеме шасси"
    private const val uds="Блок отвечает на запрос по своему адресу. Mini проверяет ответ и запрашивает доступные записи ошибок. Наличие блока зависит от комплектации."
    private val legacy=Link("J1708 / J1587","9 600 бит/с","пара A/B по схеме кабеля",
        "J1708 задаёт способ связи. По J1587 Mini обращается к номеру блока MID, читает идентификацию PID 243 и ошибки PID 194.")
    private val scania=Link("Scania CAN","500 кбит/с",loom,
        "Фирменный обмен Scania S. Перед чтением ошибок Mini проверит ответ выбранного адреса. Для части блоков адрес запроса рассчитан по каталогу.")
    private val fh=Link("UDS","500 кбит/с","X43 · 6/14","Сначала проверяем ответ на F191. После идентификации читаем память ошибок сервисом 19.")
    fun info(s:MiniDriverStep):Link=when(s){
        is MiniDriverStep.Network -> {
            val discover=s.scope.startsWith(MiniDriverSockets.SEARCH_SCOPE)
            Link("J1939",if(discover)"250 / 500 кбит/с · поиск" else s.route.kbps.toString()+" кбит/с",
                "CDP+ · "+s.route.pins,if(discover)"После определения сети читаем активные ошибки DM1. Адаптер не сообщает найденную скорость."
                else "Общий опрос блоков грузовика. DM1 показывает активные ошибки, DM2 — сохранённые. Каждый ответ привязывается к источнику.")
        }
        is MiniDriverStep.Engine -> {
            val yamz=s.profile==MiniObdVehicle.YMZ_AUTO
            val rates=listOf(250,500).filter{r->listOf(11,29).any{s.profile.acceptsChannel("$it-$r")}}
            Link(if(yamz)"J1939 / OBD" else "OBD · ISO 15765-4",
                rates.joinToString(" / ")+" кбит/с"+if(rates.size>1)" · $auto" else "","6/14",
                (if(yamz)"При ответе J1939 читаем только активные ошибки DM1. " else "")+
                    "По OBD проверяем поддержку двигателя запросом 01 00. Режим 03 читает сохранённые ошибки, 07 — ожидающие. Скорость выбирает Autocom."+
                    if(s.profile==MiniObdVehicle.CA_PERMANENT)" Режим 0A отдельно проверяет постоянные ошибки." else "")
        }
        is MiniDriverStep.Man -> Link("KWP2000",preset,"X200 · контакт 3, провод 16202",
            "Адресный опрос по K-line. Проверяем идентификатор блока и запрашиваем его список ошибок. Только X200 на 16 контактов.")
        is MiniDriverStep.Uds -> when{
            s.target.traxon -> Link("UDS","500 кбит/с","КПП 17/19 → CDP+ 6/14",
                "Отдельный переходник AMT. Запрос 19 02 08 читает подтверждённые ошибки. Обычная колодка машины не подходит.")
            s.target.wwh -> Link("WWH-OBD","500 кбит/с","6/14","Проверка поддержки экологической диагностики двигателя. Запрашиваем только подтверждённые ошибки выбросов.")
            else -> Link("UDS","500 кбит/с","6/14",uds)
        }
        is MiniDriverStep.Volvo -> if(Routes15.get(s.key).legacy())legacy else fh
        is MiniDriverStep.Catalog500 -> scania
        is MiniDriverStep.Field -> when{
            MiniFh4Read.key(s.profile)!=null -> fh
            MiniConnectionCatalog.route(s.profile).diagnostic.list!=null -> scania
            else -> Link("CAN · CDP+ 667","500 кбит/с",loom,"Проверяем связь по записанному профилю Isuzu. Список ошибок этим шагом не читается.")
        }
        is MiniDriverStep.Address -> Link("K-line · Actros",preset,loom,
            "Для MP3 Mini сначала проверяет отклик выбранного адреса. Для части блоков есть только проверка связи.")
        MiniDriverStep.IsuzuTk4 -> Link("CDP+ 655",preset,"штатный кабель ABS TK4-24",
            "Прямой запрос к адресу 29. Отдельная скорость и номер контакта по записи адаптера не установлены.")
        MiniDriverStep.Scania -> Link("Scania CAN","250 кбит/с","6/14",
            "Сервисная сеть Scania P/G/R. Mini отдельно открывает канал для каждого адреса и проверяет идентификацию перед чтением.")
        is MiniDriverStep.Trailer -> Link("ISO 11992","125 кбит/с","ISO 7638 · 6/7",
            if(s.wabco)"Через передний разъём проверяем наличие связи с TEBS E. Ошибки пока не читаем."
            else "Через передний разъём прицепа читаем доступные ошибки Knorr TEBS.")
    }

    fun tag(step:MiniDriverStep,row:MiniScanBlock):MiniScanBlock{
        if(!row.responded || row.refused)return row
        val name=when{
            step !is MiniDriverStep.Engine -> info(step).name
            row.id=="OBD_ENGINE" -> "ISO 15765-4"
            step.profile==MiniObdVehicle.YMZ_AUTO && row.id.startsWith(CdpJ1939Eobd.RESULT_KEY+"/") -> "J1939"
            else -> return row
        }
        return row.copy(protocolLabel=name)
    }

    /** The two catalogue extensions share the already selected diagnostic line.
     * A second physical line is never inferred from a silent first one. */
    fun includeExtra(p:MiniDriverPlan,dual:Boolean=false):Boolean{
        if(p.extra.isEmpty() || p.requiresMaster || p.block!=null)return false
        val v=p.truck ?: return false
        return when{
            MiniFh4Read.offered(v) && p.extra==MiniFh4Read.more -> p.current()
            MiniScania500Route.offered(v) && p.extra==MiniScania500.entries.map{MiniDriverStep.Catalog500(it)} -> p.current()
            MiniChassisLinks.find(v)?.round==true -> dual && p.standaloneChassis()!=null
            else -> MiniProtocolSearch.paired(p)
        }
    }
    private val rate=Regex("""(?i)\b(?:125|250|500)(?:\s*[/и]\s*500)?\s*(?:кбит/с|kbit/s|kbps|кбод)""")
    private val technical=Regex("""(?i)\b(?:WWH-OBD|(?:HD-?|E)?OBD(?:-?II|13|2)?|UDS|(?:P-)?CAN[12]?|J(?:1939|1587|1708)(?:-\d+)?|K-line|KWP2000|ISO [0-9]{4,5}(?:-\d)?|SAE|DM[12])\b""")
    private val gap=Regex(" +")
    fun plain(text:String):String= text.replace("OBD-16","16 контактов").replace("OBD16","16 контактов")
        .replace("OBD13","16 контактов").replace("CAN2","вторая линия").replace("CAN1","первая линия")
        .replace("K-линии","однопроводной линии").replace("K-линию","однопроводную линию")
        .replace("K-line","однопроводная линия").replace("K-линией","отдельной линией")
        .replace("J1708","кабель A/B").replace("J1587","пара A/B")
        .replace("J1939","сеть блоков").replace("WWH-OBD","диагностика выбросов")
        .replace("EOBD","диагностика двигателя").replace("OBD II","диагностика двигателя")
        .replace("OBD","диагностика двигателя").replace("CAN","линия")
        .replace(rate,"").replace(technical,"").replace(gap," ").replace(" · · "," · ")
        .replace(" ,",",").replace(" .",".").trim(' ','·',',','/')
    fun title(p:MiniDriverPlan)=when{
        p.isManK3 -> "MAN TGX · X200 на 16 контактов · провод 16202"
        p.udsGroup!=null -> plain(p.udsGroup.title)
        p.socket?.mode==MiniDriverSockets.Mode.LEGACY -> p.truck?.label ?: plain(p.title)
        else -> plain(p.title)
    }
    fun brands(index:Collection<TruckCandidate>):List<TruckCandidate>{
        val all=MiniFieldKind.brands(index).toMutableList()
        for(group in MiniUdsAuto.groups){
            if(all.none{it.maker.equals(group.make,true) || it.maker=="Renault" && group.make=="Renault Trucks"})
                all.add(TruckCandidate(group.make,listOf(group.title)))
        }
        if(all.none{it.maker=="MAN"})all.add(TruckCandidate("MAN",listOf("TGX")))
        return all
    }
    fun additional(make:String,query:String):List<MiniDriverPlan>{
        val list=MiniUdsAuto.forBrand(make,query)
        if(make!="MAN")return list
        val man=MiniDriverPlan.manK3
        return if(title(man).contains(query.trim(),true))list+man else list
    }
    fun cable(p:MiniDriverPlan):String {
        val t=p.primary.first()
        val v=p.truck
        return when{
            p.isManK3 -> "Только X200 на 16 контактов. Сверьте контакт 3, провод 16202 и распределитель X2544. Старый 12-контактный разъём не подходит."
            t is MiniDriverStep.Uds && t.target.traxon -> "Только отдельный разъём коробки AMT с поддержкой 29-битной диагностики. На HTEA2 он у предохранителей, на HTEA1 у селектора или за решёткой. Нужен сервисный переходник с выводов 17 и 19 на 6 и 14. Штатная колодка автомобиля не подходит."
            t is MiniDriverStep.Trailer -> "Нужен совместимый 7-контактный адаптер для переднего разъёма ISO 7638. Боковая розетка не подходит."
            p.isVolvo && v!=null -> plain(MiniVolvoRead.wiring(v))+" Нужен кабель Volvo для CDP+ 3200/3201."
            v!=null && MiniFh4Read.offered(v) -> "Только FH четвёртого поколения с D13K или D16K. Прямой кабель на X43, контакты 6/14 по схеме XA."
            v!=null && MiniScania500Route.offered(v) -> "Только Scania S 2018 с DC16. Сверьте штатный диагностический разъём и кабель по схеме шасси."
            p.udsGroup!=null -> plain(p.udsGroup.connection.substringBefore(" Пробный запрос"))
            p.socket?.title=="Переходник Scania 16" -> "Только Евро-6 с электросистемой 9742A и поддержкой диагностики через переходник Scania 16 (5→6 и 9→14). Прямой кабель, C137, BWS, FMS и 9742B не подходят."
            else -> plain(p.requirement.substringBefore(" Mini определит протокол").substringBefore(" Autocom сам определит")
                .substringBefore(" Mini проверит стандартный").substringBefore(" После ответа опросим"))
        }
    }
}
