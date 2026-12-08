package ru.traksos.minidiagnostic

// Text of Voith 53.2693.10 00-07 and WSK AD00.19-N-9031GA G/09/11.
// Original connector faces and WSK page image not reviewed; do not infer pins or live code bytes.
internal object MercedesRetarderWskReference {
    const val VOITH_EDITION="VOITH_R115H_ACTROS_53.2693.10_00-07"
    const val WSK_EDITION="AD00.19-N-9031GA_BM930_932_933_934"
    private const val VOITH="https://pdfcoffee.com/voith-retarder-115-actors-after-sales-service-manual-pdf-free.html"
    private const val WSK="https://ru.scribd.com/document/665922347/torque-converter-clutch-WSK-control-unit"
    data class Entry(val code:String,val group:String,val page:Int,val meaning:String)
    val voithEntries="""
0 02 11|net|22|Недостоверный сигнал ABS/BS
0 02 12|net|22|Нет сообщения ABS/BS
0 03 11|net|22|Недостоверный сигнал FR
0 03 12|net|22|Нет сообщения FR
0 04 12|net|22|Нет сообщения FR
0 05 11|net|22|Недостоверный сигнал GS/FR
0 05 12|net|22|Нет сообщения GS/FR
0 06 12|net|22|Нет сообщения FR
0 07 11|net|22|Недостоверный сигнал INS
0 07 12|net|22|Нет сообщения INS
0 11 05|lever|23|Цепь рычага: КЗ на плюс
0 11 40|lever|23|Рычаг: механическая неисправность, обрыв или КЗ на массу
0 15 07|coolant|23|Цепь датчика температуры ОЖ: КЗ на массу
0 15 41|coolant|23|Цепь датчика температуры ОЖ: КЗ на плюс или обрыв
0 16 07|oil|23|Цепь датчика температуры масла: КЗ на массу
0 16 41|oil|23|Цепь датчика температуры масла: КЗ на плюс или обрыв
1 01 10|net|24|Нарушение обмена CAN ретардера
1 01 13|net|24|Обрыв связи между RS и узлом распределения CAN
1 02 11|net|24|Недостоверный сигнал ABS/BS
1 02 12|net|24|Нет сообщения ABS/BS
1 03 11|net|24|Недостоверный сигнал FR
1 03 12|net|24|Нет сообщения FR
1 08 20|ecu|24|Внутренний сбой ЭБУ ретардера
1 09 02|power|24|Клемма 30: низкое напряжение или обрыв
1 10 01|power|25|Клемма 15: повышенное напряжение
1 10 02|power|25|Клемма 15: низкое напряжение или обрыв
1 13 30|valve|25|Выходы пропорционального клапана: КЗ на плюс или между выходами
1 13 31|valve|25|Выходы пропорционального клапана: обрыв или КЗ на массу
1 13 32|ecu|25|Неисправность выходного каскада пропорционального клапана
1 15 07|coolant|26|Цепь датчика температуры ОЖ: КЗ на массу
1 15 41|coolant|26|Цепь датчика температуры ОЖ: КЗ на плюс или обрыв
""".trim().lines().map{val (code,group,page,meaning)=it.split("|",limit=4);Entry(code,group,page.toInt(),meaning)}
    val wskEntries="""
0202|lever|Рычаг моторного тормоза/ретардера: несогласованное состояние
0303|retarder|Неисправность ретардера
0404|charge|Выход клапана наполнения аккумулятора: КЗ на массу
0405|charge|Выход клапана наполнения аккумулятора: КЗ на плюс
0406|charge|Выход клапана наполнения аккумулятора: обрыв
0504|clutch|Клапан блокировки гидротрансформатора: КЗ на массу
0505|clutch|Клапан блокировки гидротрансформатора: КЗ на плюс
0506|clutch|Клапан блокировки гидротрансформатора: обрыв
0604|valve|Выход пропорционального клапана ретардера: КЗ на массу
0605|valve|Выход пропорционального клапана ретардера: КЗ на плюс
0606|valve|Выход пропорционального клапана ретардера: обрыв
0607|valve|Недопустимое сопротивление цепи пропорционального клапана ретардера
0701|ecu|Внутренний сбой ЭБУ
0804|lever|Питание рычага ретардера: КЗ на массу
0805|lever|Питание рычага ретардера: КЗ на плюс
0806|ecu|Внутренний сбой ЭБУ
0904|valve|Обратная цепь пропорционального клапана: КЗ на массу
0905|valve|Обратная цепь пропорционального клапана: КЗ на плюс
1004|clutch|Обратная цепь клапана блокировки гидротрансформатора: КЗ на массу
1005|clutch|Обратная цепь клапана блокировки гидротрансформатора: КЗ на плюс
1101|ecu|Внутренний сбой ЭБУ
1106|oil|Датчик температуры масла ретардера: обрыв
1109|oil|Датчик температуры масла ретардера: КЗ
1201|ecu|Внутренний сбой ЭБУ
1208|power|Клемма 15: повышенное напряжение
1212|power|Клемма 15: низкое напряжение
1410|net|Нет достоверного сообщения ABS/BS
1510|net|Нет сообщения GS
1610|net|Нет сообщения GS
1710|net|Нет сообщения FR
1810|net|Нет сообщения INS
1911|net|Не удаётся отправить сообщение WSK
2011|net|Не удаётся отправить сообщение ретардера
2100|net|Полный отказ CAN
2201|ecu|Внутренний сбой ЭБУ
2301|ecu|Внутренний сбой ЭБУ
2401|ecu|Внутренний сбой ЭБУ
2501|ecu|Внутренний сбой ЭБУ
2612|power|Клемма 30: низкое напряжение или отсутствие питания
""".trim().lines().map{val (code,group,meaning)=it.split("|",limit=3);Entry(code,group,1,meaning)}
    fun select(edition:String?,series:Int?,hardware:String?,code:String):Entry?=when{
        edition==VOITH_EDITION&&hardware=="R115H"->voithEntries.singleOrNull{it.code==code}
        edition==WSK_EDITION&&hardware=="WSK"&&series in setOf(930,932,933,934)->wskEntries.singleOrNull{it.code==code}
        else->null
    }

    data class Terminal(val socket:String,val pin:Int,val role:String,val page:Int,val variant:String)
    private fun pins(socket:String,start:Int,page:Int,variant:String,raw:String)=
        raw.trim().split("|").mapIndexed{i,role->Terminal(socket,start+i,role,page,variant)}
    val terminals=
        pins("ECU X1",1,13,"common","CAN-L|CAN-GND|CAN-H|Рычаг ступень 3|Рычаг ступень 2|Рычаг ступень 1|KL15|Рычаг ступень 5|Рычаг ступень 4|Питание рычага|Не используется|Не используется|KL30|Не используется|KL31|Не используется|Рычаг ступень 0, защитный контакт|Не используется")+
        pins("ECU X2",1,14,"common","Не используется|Клапан −|Клапан +|Датчик ОЖ −|Датчик ОЖ +|Не используется|Не используется|Датчик масла −|Датчик масла +")+
        pins("Lever",1,14,"common","Питание рычага|Ступень 0|Ступень 1|Ступень 2|Ступень 3|Ступень 4|Ступень 5")+
        pins("Cabin X2/3",9,15,"common","Клапан +|Клапан −|Датчик ОЖ +|Датчик ОЖ −|Датчик масла +|Датчик масла −")+
        pins("X40",1,16,"common","Клапан +|Клапан −|Датчик ОЖ +|Датчик ОЖ −|Датчик масла +|Датчик масла −")+
        pins("Valve",1,16,"common","Клапан +|Клапан −|Не используется|Не используется")+
        pins("Central B",1,17,"B","Клапан +|Клапан −|Датчик ОЖ +|Датчик ОЖ −|Датчик масла +|Датчик масла −")+
        pins("Central A",1,17,"A","Клапан +|Клапан −|Датчик ОЖ +|Датчик ОЖ −")+
        pins("Oil A",1,18,"A","Датчик масла +|Датчик масла −")
    fun contacts(edition:String?,hardware:String?,connectorVariant:String?):List<Terminal>{
        if(edition!=VOITH_EDITION||hardware!="R115H"||connectorVariant !in setOf("A","B"))return emptyList()
        return terminals.filter{it.variant=="common"||it.variant==connectorVariant}
    }
    data class Parameter(val name:String,val label:String,val units:String)
    val parameters=listOf(
        Parameter("MW01","Температура ОЖ","°C"),
        Parameter("MW02","Температура масла ретардера","°C"),
        Parameter("MW03","Ступень рычага","0–5"),
        Parameter("MW04","Отношение оборотов выхода КПП к скорости","индикация /100"),
        Parameter("MW05","Доступный тормозной момент","Н·м"),
        Parameter("MW06","Запрошенный тормозной момент","Н·м"),
        Parameter("MW07","Фактический тормозной момент","Н·м"),
        Parameter("MW08","Ток пропорционального клапана","мА"),
        Parameter("MW09","Обороты выхода КПП","об/мин"),
        Parameter("MW10","Обороты двигателя","об/мин"),
        Parameter("MW11","Скорость автомобиля","км/ч"),
        Parameter("MW12","Напряжение KL15","индикация /10; пример 240 = 24 В")
    )
    fun displayParameters(edition:String?,hardware:String?)=if(edition==VOITH_EDITION&&hardware=="R115H")parameters else emptyList()
    data class Limit(val id:String,val condition:String,val value:String,val page:Int)
    val limits=listOf(
        Limit("supply","Предварительные условия стендовой проверки","22,5–29,5 В",40),
        Limit("air","Предварительные условия проверки насоса","6–11 бар",50),
        Limit("low","Порог низкого питания KL30/KL15","ниже 17,5 В",32),
        Limit("high","Порог высокого питания KL15","выше 33 В",32),
        Limit("coilMin","Критерий проверки цепи клапана X2/3–X2/2","не менее 18 Ом",33),
        Limit("coilMax","Критерий проверки цепи клапана X2/3–X2/2","не более 25 Ом",33),
        Limit("isolation","Критерий изоляции выходов клапана к KL31 по процедуре","более 2 кОм",33),
        Limit("tempResistance","Проверка цепи датчика ОЖ/масла, отсоединённой от ЭБУ; не температурная характеристика","менее 2 кОм",34),
        Limit("tempVoltage","Проверка постороннего напряжения в отключённой от ЭБУ цепи датчика","0 В",34),
        Limit("water105","Имитация 105 °C ОЖ штатным симулятором","падение управляющего воздуха примерно 1 бар около 5 с",45),
        Limit("water125","Имитация 125 °C ОЖ штатным симулятором","управляющее давление отсутствует",45),
        Limit("oil185","Имитация 185 °C масла штатным симулятором","падение управляющего давления примерно 0,5 бар",45),
        Limit("oil225","Имитация 225 °C масла штатным симулятором","управляющее давление отсутствует",45)
    )
    private val voithNote="Только Voith R115H Actros, 53.2693.10 (00-07), после подтверждения установленного агрегата и редакции ЭБУ. RS и прежняя надпись RET (до версии 1.4) не доказывают совместимость иных ретардеров."
    private val wskNote="WSK, AD00.19-N-9031GA (11.08, G/09/11), BM930/932/933/934. Копия таблицы доступна как индексированный текст; оригинал и электрическая схема требуют сверки. Не применять нормы R115H к WSK."
    private val safety="Закрепить автомобиль, исключить движение и неожиданное торможение. Не подавать питание на выходы ЭБУ. При перегреве остановить эксплуатацию ретардера; масло и ОЖ проверять после охлаждения и сброса давления. Испытания торможения и активные проверки только квалифицированным специалистом на оборудованном посту."
    fun repair(edition:String?,series:Int?,hardware:String?,code:String):MiniRepairReference?{
        val e=select(edition,series,hardware,code)?:return null
        val isVoith=edition==VOITH_EDITION
        val checks=mutableListOf(safety)
        val values=mutableListOf<String>()
        val links=mutableListOf(MiniRepairMaterial(if(isVoith)"Voith 53.2693.10 · стр. 4/"+e.page else "WSK AD00.19-N-9031GA · стр. 1",if(isVoith)VOITH else WSK))
        fun norms(vararg ids:String){if(isVoith)limits.filter{it.id in ids}.forEach{values+=it.condition+": "+it.value+" (4/"+it.page+")"}}
        fun mw(vararg ids:String){if(isVoith)parameters.filter{it.name in ids}.forEach{values+=it.name+" — "+it.label+" ("+it.units+")"}}
        when(e.group){
            "net"->{checks+="Проверить питание RS/WSK и исходного блока, сравнить доступность и сопутствующие ошибки ABS/BS, FR, GS, INS. Не заменять ретардер по одному коду связи.";if(isVoith)checks+="Для подтверждённого R115H CAN: X1/1 L, /2 GND, /3 H. Сверить топологию по VIN; номера контактов не относятся к WSK."}
            "lever"->{checks+="Сопоставить физические положения рычага и статусы блока. Проверить питание и жгут, не замыкать защитный контакт.";if(isVoith)checks+="X1/10 — питание рычага, /17 — защитный контакт ступени 0, /6,5,4,9,8 — ступени 1–5.";mw("MW03")}
            "power"->{checks+="Проверить АКБ, заряд, предохранитель, питание и падение напряжения на массе под штатной нагрузкой.";if(isVoith)checks+="X1/13 KL30, /7 KL15, /15 KL31.";norms("low","high","supply");mw("MW12")}
            "valve"->{checks+="После обесточивания и отсоединения проверить жгут и цепь пропорционального клапана по схеме выбранного агрегата; не имитировать управляющий ток прямым питанием.";if(isVoith)checks+="X2/2 обратная цепь, /3 выход. В руководстве проверка сопротивления и изоляции проводится отдельными шагами; до измерения сверить состояние разъёмов по оригиналу.";norms("coilMin","coilMax","isolation");mw("MW08")}
            "coolant","oil"->{checks+="Сравнить показание с реальной температурой, проверить охлаждение, уровень соответствующей жидкости и наружные утечки. Не считать норму проверки цепи кривой сопротивления датчика.";if(isVoith)checks+=if(e.group=="coolant")"Датчик ОЖ: X2/4,5." else "Датчик масла: X2/8,9. Отдельный разъём масла у варианта A.";norms("tempResistance","tempVoltage");if(isVoith)mw(if(e.group=="oil")"MW02" else "MW01")}
            "charge","clutch"->{checks+="Проверить цепь указанного клапана и фактическое состояние гидротрансформатора. Проверки давления, сцепления и сопротивления только по точному номеру WSK и заводской схеме."}
            "retarder"->{checks+="Считать память блока ретардера отдельно, сопоставить запрос торможения и его выполнение, проверить охлаждение и питание."}
            else->{checks+="Сверить питание, идентификатор ЭБУ, ПО и внешние цепи перед выводом о внутренней неисправности."}
        }
        return MiniRepairReference(if(isVoith)voithNote else wskNote,e.meaning,checks,values,"Назначения из текста только для указанной редакции; вид разъёма и монтажный маршрут не подтверждены. WSK распиновка не установлена.",links,false)
    }
    fun thermalCard(edition:String?,hardware:String?):MiniRepairReference?{
        if(edition!=VOITH_EDITION||hardware!="R115H")return null
        return MiniRepairReference(voithNote,"Ограничение тормозного момента по температуре",listOf(safety,"Сравнить MW01/MW02, доступный, заданный и фактический момент MW05–07. Проверить теплообменник и контур охлаждения. Числа ниже относятся только к штатной имитации температуры, не к допустимому реальному нагреву; не нагревать агрегат до этих значений."),
            limits.filter{it.id in setOf("water105","water125","oil185","oil225","supply","air")}.map{it.condition+": "+it.value+" (4/"+it.page+")"},
            "Разъём A — отдельная цепь масла, B — общий разъём. Не заменять штатный симулятор перемычками.",listOf(MiniRepairMaterial("Voith 53.2693.10 · 4/42–48, 4/50",VOITH)),false)
    }
}
