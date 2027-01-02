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
        is MiniDriverStep.Address -> Link("K-line · Actros",preset,"X13 · 7 · штатный кабель",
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
    private val rate=Regex("""(?i)\b(?:125|250|500)(?:\s*(?:/|и|или)\s*500)?\s*(?:кбит/с|kbit/s|kbps|кбод)""")
    private val inlineRate=Regex("""\b(J1939|UDS|CAN|США) (?:250|500)\b""")
    private val bus=Regex("""\bCAN(\d+)\b""")
    private val standard=Regex("""(?i)\b(?:SAE\s+)?(?:J\d{4}(?:-\d+)?|ISO[- ](?:TP|[0-9]{4,5})(?:-\d+)?)\b""")
    private val gap=Regex(" +")
    fun plain(text:String):String=text.replace(rate,"").replace(inlineRate,"$1")
        .replace("Кабель Volvo J1708","Переходник Volvo")
        .replace(" · J1708"," · кабель Volvo").replace(" · 18DA","")
        .replace("Это не выбор CAN.","").replace("относятся к J1587","используются для диагностики")
        .replace("диагностическую CAN","диагностическую линию").replace("диагностическая CAN","диагностическая линия")
        .replace("калифорнийская сертификация OBD II","сертификация штата Калифорния")
        .replace("калифорнийская OBD II","отметка о сертификации штата Калифорния")
        .replace("HD OBD","тяжёлые исполнения").replace("HD-OBD","разъём")
        .replace("стандартный OBD CAN","диагностика двигателя").replace("OBD CAN","диагностика двигателя")
        .replace("OBD-16","16 контактов").replace("OBD16","16 контактов").replace("OBD13","16 контактов")
        .replace("K-линии","однопроводной линии").replace("K-линию","однопроводную линию")
        .replace("K-line","однопроводная линия").replace("K-линией","отдельной линией")
        .replace("KWP2000","однопроводную диагностику").replace("KWP","однопроводная диагностика")
        .replace("ISO CAN","другая сеть").replace("J1708","кабель A/B").replace("J1587","пара A/B")
        .replace("SAE J1939","J1939").replace("J1939-73","J1939")
        .replace("с J1939","с диагностической сетью").replace("диагностику J1939","диагностику")
        .replace("J1939","сеть блоков").replace("WWH-OBD","диагностика выбросов")
        .replace("EOBD","диагностика двигателя").replace("OBD II","диагностика двигателя")
        .replace("OBD","диагностика двигателя").replace("D-CAN","линия диагностики").replace("P-CAN","силовая линия")
        .replace(bus,"линия $1").replace("CAN","линия").replace("UDS","заводская диагностика")
        .replace("DM1/DM2","списков ошибок").replace("DM1","активные ошибки").replace("DM2","сохранённые ошибки")
        .replace(standard,"диагностика").replace(gap," ").replace(" · · "," · ")
        .replace(" ,",",").replace(",.",".").replace(" .",".").replace(" ·.",".").trim(' ','·',',','/')
    fun title(p:MiniDriverPlan)=when{
        p.isManK3 -> "MAN TGX · X200 на 16 контактов · провод 16202"
        p.udsGroup?.key=="VOLVO_1F40" -> "Volvo · отдельное исполнение EMS / ACM"
        p.udsGroup!=null -> plain(p.udsGroup.title)
        p.socket?.mode==MiniDriverSockets.Mode.LEGACY -> p.truck?.label ?: plain(p.title)
        else -> plain(p.title)
    }
    fun extraFamilies(make:String?,families:List<DriverFamily>)=families.filter{family->
        family.group.id.startsWith("socket/") ||
            make!=null && family.group.exactModels.any{MiniObdApplications.hasModel(make,it)}
    }
    fun label(row:MiniDriverRanges.Row):String{
        val names=plain(row.label)
        if(row.plans.all{it.isVolvo})return row.series.title.substringBefore(" · J1708")+
            (if(row.series.title.startsWith("FE "))" · X43" else " · Volvo 8 контактов")+" · "+MiniConnectionYears.label(row.years)
        if(row.plans.any{it.socket?.mode==MiniDriverSockets.Mode.ENGINE &&
                (it.primary.singleOrNull() as? MiniDriverStep.Engine)?.profile==MiniObdVehicle.DIAGRAM_500})
            return names+" · по отдельной схеме"
        return names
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
    /** Explicit families only. A free-form suffix is never a diagnostic address. */
    fun matches(v:MiniGarageVehicle,p:MiniDriverPlan):Boolean{
        val key=MiniAddressApplications.key(p) ?: return false
        if(key=="SINOTRUK_TRAXON" && miniMakeKey(v.brand)=="sitrak")
            return MiniChassisExpansion.traxon(v.model,v.year)
        if(key=="SINOTRUK_TRAXON" && MiniChassisExpansion.traxon(v.model,null))return false
        if(miniMakeKey(v.brand)!=miniMakeKey(p.udsGroup?.make ?: "MAN"))return false
        return MiniAddressApplications.matches(key,v.model,v.year)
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
            v!=null && t is MiniDriverStep.Address && MiniChassisApplications.isMp3(v) ->
                MiniChassisApplications.mp3Check(v)+" Нужен прямой кабель на 16 контактов."
            v!=null && t is MiniDriverStep.Engine && MiniChassisApplications.find(v)!=null ->
                plain(MiniChassisApplications.find(v)!!.check)+" Используйте прямой кабель на 16 контактов, выводы 6 и 14."
            t is MiniDriverStep.Network && t.scope.startsWith("TYPE1_AU_") ->
                p.requirement.substringBefore(" Штатная чёрная")+
                    " Нужна чёрная круглая колодка грузовика на 9 контактов, тип I. Переходник соединяет C с 6, D с 14. Зелёная колодка и разъём двигателя не подходят."
            t is MiniDriverStep.Engine && v?.make=="Hino" && v.model=="300" ->
                p.requirement.substringBefore(" Сверьте основной")+
                    " Нужны штатная диагностика двигателя и прямой кабель на 16 контактов (6 и 14). Гибриды 155h и 195h не подходят."
            t is MiniDriverStep.Engine && v!=null && MiniDiagnosticPorts.engine(v)!=null ->
                plain(requireNotNull(MiniDiagnosticPorts.engine(v)).note)+" Прямой кабель на 16 контактов, выводы 6 и 14. Сверьте поддержку обычной диагностики двигателя."
            t is MiniDriverStep.Engine && v?.make=="Isuzu" && "Только индекс "+v.model+"34" in p.requirement && "FU23" in p.requirement ->
                "Только "+v.model+"34 с двигателем 6HK1 Евро-4. Нужны обычная диагностика двигателя и прямой кабель к FU23 на 16 контактов (6 и 14). Вариант с индексом 90 и отдельная колодка двигателя не подходят."
            p.isManK3 -> "Только X200 на 16 контактов. Сверьте контакт 3, провод 16202 и распределитель X2544. Старый 12-контактный разъём не подходит."
            t is MiniDriverStep.Uds && t.target.traxon -> "Сверьте ZF TraXon и HTEA1 или HTEA2. Для C7H только MC13.48-50 с этой коробкой. Только отдельный разъём коробки AMT с поддержкой 29-битной диагностики. На HTEA2 он у предохранителей, на HTEA1 у селектора или за решёткой. Нужен сервисный переходник с выводов 17 и 19 на 6 и 14. Штатная колодка автомобиля не подходит."
            t is MiniDriverStep.Trailer -> "Нужен совместимый 7-контактный адаптер для переднего разъёма ISO 7638. Боковая розетка не подходит."
            p.isVolvo && v!=null -> plain(MiniVolvoRead.wiring(v))+" Нужен кабель Volvo для CDP+ 3200/3201."
            v!=null && MiniFh4Read.offered(v) -> "Только FH четвёртого поколения с D13K или D16K. Прямой кабель на X43, контакты 6/14 по схеме XA."
            t==MiniDriverStep.Scania && v!=null -> listOf(
                ScaniaS6.equipment(v.model,v.year),
                "Только P/G/R старого поколения с прямым кабелем на контактах 6/14 штатного разъёма. Переходник 5/9 и круглая колодка не подходят."
            ).filter{it.isNotBlank()}.joinToString(" ")
            v!=null && MiniScania500Route.offered(v) -> "Только Scania S 2018 с DC16. Сверьте штатный диагностический разъём и кабель по схеме шасси."
            p.udsGroup?.key==MiniUdsRenault.DTI8 -> plain(p.udsGroup.connection)
            p.udsGroup?.key==MiniUdsRenault.D_ACM ->
                "Дизель Евро VI. D с обычной кабиной и DTi 5/8 (2017 или 2019) либо D Wide с DTi 8 (2018). "+
                "D18 только 18 т с DTi 8. Индекс 320 только D Wide, не Premium или Midlum. "+
                "Нужен прямой кабель к диагностической колодке X43 с подтверждённой парой 6/14. Не подключайтесь к X26, X53 или X943."
            p.udsGroup?.key=="IVECO_DAILY_70C21" -> "Только Daily 70C21 2021 года с 3.0 F1C. Нужен прямой кабель на 16 контактов, пара 6/14. Проверьте зажигание."
            p.udsGroup?.key=="VOLVO_1F40" -> "Только для исполнения, для которого в документации указана адресация 1F41 / 1F40. Сверьте прямой кабель и контакты 6/14. Если схема неизвестна, выберите свою модель."
            p.udsGroup?.wwh==true -> "Только газовый CA6SM4 с диагностикой выбросов на контактах 6/14 первой линии. Для JH6 требуется Econtrols. Исключены дизель, Weichai и вторая линия."
            p.udsGroup!=null -> plain(p.udsGroup.connection.substringBefore(" Пробный запрос"))
            t is MiniDriverStep.Network && t.scope=="EOBD_VARIANT" &&
                p.requirement.startsWith("Только проверенный разъём диагностики двигателя") ->
                "Нужна штатная колодка диагностики двигателя с H на 6 и L на 14 и прямой кабель CDP+. Сверьте двигатель, год и назначение контактов. Для других схем и переходника A/B выберите другое исполнение."
            t is MiniDriverStep.Engine && p.fieldKind!=null ->
                "Нужен прямой 16-контактный кабель. Сверьте питание и выводы 6/14 для диагностики двигателя."
            t is MiniDriverStep.Engine && v!=null && MiniObdApplications.find(v)!=null ->
                plain(requireNotNull(MiniObdApplications.find(v)).equipment.substringBefore(" Проверим связь с двигателем")
                    .replace("Только SAE J1979, CAN 11 бит, 500 кбит/с.",""))+
                    " Нужен прямой кабель на 16 контактов, пара 6/14."
            p.discoversNetwork && p.requirement.contains(" Сверьте по схеме моторную диагностику") ->
                plain(p.requirement.substringBefore(" Сверьте по схеме моторную диагностику"))+
                    " Сверьте штатную колодку двигателя на 16 контактов и прямой кабель. Нужны выводы 6 и 14. Не подключайтесь к тормозам или телематике."
            p.socket?.title=="Переходник Scania 16" -> plain(p.requirement.substringBefore("Только Scania Евро-6"))+
                " Только Евро-6 с электросистемой 9742A и поддержкой диагностики через переходник Scania 16 (5→6 и 9→14). Прямой кабель, C137, BWS, FMS и 9742B не подходят. "+MiniDriverSockets.SCANIA_ADAPTER_CHECK
            else -> plain(p.requirement.substringBefore(" Mini определит протокол").substringBefore(" Autocom сам определит")
                .substringBefore(" Mini проверит стандартный").substringBefore(" После ответа опросим").substringBefore(" Подключение · ").substringBefore(" Пилот:"))
        }
    }
}
