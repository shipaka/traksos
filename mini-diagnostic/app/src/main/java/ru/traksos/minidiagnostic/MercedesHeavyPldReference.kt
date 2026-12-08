package ru.traksos.minidiagnostic

// Source-specific diagram coordinates, not physical pin assignments or universal fitment.
internal object MercedesHeavyPldReference {
    private const val WIS="https://emdi.app/en/documents/"
    data class Component(val id:String,val name:String,val coordinate:String)
    data class Diagram(val legend:String?,val sheets:List<String>,val scope:String,val components:List<Component>) {
        val materials get()=(listOfNotNull(legend)+sheets).map{MiniRepairMaterial("WIS "+it+" · "+scope,WIS+it)}
    }
    private fun rows(raw:String)=raw.trim().lines().map{val (id,name,coordinate)=it.split("|");Component(id,name,coordinate)}
    val actrosEuro3=Diagram("pe0715w200260f",listOf("pe0715w2002f"),"Actros BM930/932/933/934, OM541/542, MS3",rows("""
A3|FR|3L
A4|FLA|6L
A6|MR|9A 19A 34A 47A 60A 72A
A7|GM|15L
A64|FM|10L
A65|HM|9L
B10|Температура топлива|61L
B11|Температура масла|58L
B12|Давление масла|43L
B14|Уровень масла|41L
B15|Коленвал|63L
B16|Распредвал|65L
B65|Температура ОЖ|57L
B92|Электростатический маслоотделитель|38L
B104|Обороты турбины|53L
B111|Температура и давление наддува|50L
F21-A7|Предохранитель клеммы 15 MR/генератора|14K
F51|Предохранитель клеммы 30 FM|11G
F52|Предохранитель клеммы 30 HM|12G
G2|Генератор|18H
K3-A7|Реле клеммы 15|15K
M1|Стартер|24H
S10|Кнопка пуска|27L
S11|Кнопка остановки|29L
S166|Выключатель давления масла|45L
X2.2|Разъём кабина–шасси|1F 22F
X13|Диагностическая розетка|22L
X128|Распределитель клеммы 30|11H
Y6|PLD цилиндра 1|67H 67L
Y7|PLD цилиндра 2|68L 75H
Y8|PLD цилиндра 3|70L 71H
Y9|PLD цилиндра 4|73L 76H
Y10|PLD цилиндра 5|73H 75L
Y11|PLD цилиндра 6|76L 78H
Y12|PLD цилиндра 7, V8|68H
Y13|PLD цилиндра 8, V8|70H
Y49|Клапан постоянного дросселя|30L
Y70|Клапан ступени вентилятора 1|35L
Y71|Клапан ступени вентилятора 2|36L
Y87|Электропневматический преобразователь|32L
CAN 4|CAN двигателя|2J
"""))
    val axorEuro3=Diagram("pe0715w200260ha",listOf("pe0715w2002ha"),"Axor BM940/942/943/944, OM457.9, BODY 944.890, MS3",rows("""
A3|FR|11L
A4|FLA|7L
A6|MR|10A 23A 34A 46A 59A 72A
A7|GM|23L
A42|Электроника штатной авторизации|14L
B10|Температура топлива|61L
B11|Температура масла|60L
B12|Давление масла|44L 47L
B14|Уровень масла|49L
B15|Коленвал|63L
B16|Распредвал|64L
B65|Температура ОЖ|58L
B104|Обороты турбины|56L
B110|Давление и температура масла|51L
B111|Температура и давление наддува|54L
F30-A7|Предохранитель клеммы 15 MR|23K
K5-A37|Реле клеммы 15 при GGVS|26L
M1|Стартер|17K
R21|Нагреватель впуска|36L
S10|Кнопка пуска|30L 33L
S11|Кнопка остановки|32L
X2.2|Разъём кабина–шасси|9F 21F
X13|Диагностическая розетка|22L
Y6|PLD цилиндра 1|67L
Y7|PLD цилиндра 2|69L
Y8|PLD цилиндра 3|70L
Y9|PLD цилиндра 4|72L
Y10|PLD цилиндра 5|74L
Y11|PLD цилиндра 6|75L
Y49|Клапан постоянного дросселя|39L
Y70|Клапан ступени вентилятора 1|41L
Y71|Клапан ступени вентилятора 2|42L
Y87|Электропневматический преобразователь|38L
CAN 4|CAN двигателя|7G 11G
"""))
    val actrosBlueTec=Diagram(null,listOf("pe0715w200297fa","pe0715w200297g","pe0715w2002fa","pe0715w2002g"),"Actros OM541/542, MS4/MS5, без MS3",emptyList())
    val axorBlueTec=Diagram(null,listOf("pe0715w2002hb","pe0715w2002j"),"Axor BM940/942/943/944, OM457.9, BODY 944.890, MS4/MS5",emptyList())
    val diagrams=listOf(actrosEuro3,axorEuro3,actrosBlueTec,axorBlueTec)
    fun select(series:Int?,engine:Int?,body:String?,codes:Set<String>):Diagram? {
        val euro=codes.filter{it in setOf("MS3","MS4","MS5")}.singleOrNull()?:return null
        if(series in setOf(930,932,933,934)&&engine in setOf(541,542)){
            if(euro=="MS3")return actrosEuro3
            if(series==933&&engine==542)return null
            return actrosBlueTec
        }
        if(series in setOf(940,942,943,944)&&engine==457&&body=="944.890")
            return if(euro=="MS3")axorEuro3 else axorBlueTec
        return null
    }
    // Industrial model 000.001 only: do not infer truck test values from engine family.
    data class Limit(val test:String,val condition:String,val value:String,val document:String)
    val industrialLimits=listOf(
        Limit("Давление после фильтра","560 об/мин, перепускной клапан 2,0 бар","1,8–2,8 бар","ad0715g700101a"),
        Limit("Давление после фильтра","560 об/мин, перепускной клапан 2,65 бар","2,2–3,2 бар","ad0715g700101a"),
        Limit("Давление после фильтра","2080 об/мин, максимальные регулируемые обороты","4,5–5,5 бар","ad0715g700101a"),
        Limit("Обратный поток к баку","560 об/мин, измерение более 60 с","0,6–1,0 л/мин","ad0715g700104a"),
        Limit("Обратный поток к баку","2080 об/мин, измерение более 30 с","1,0–1,6 л/мин","ad0715g700104a"),
        Limit("Герметичность низкого давления","5,5 бар, 5 мин, штатная оснастка","без падения давления","ad0715g700108a")
    )
    fun limits(model:String?,engine:String?):List<Limit> =
        if(model=="000.001"&&engine?.matches(Regex("(541|542|941|942)\\.9[0-9]{2}"))==true)industrialLimits else emptyList()
    fun supplement(row:TruckBulletinCode,card:MiniRepairReference):MiniRepairReference {
        if(row.family!=BulletinFamily.MB_LEGACY_MR)return card
        val checks=mutableListOf<String>()
        val links=mutableListOf<MiniRepairMaterial>()
        val d=row.description
        fun has(vararg w:String)=w.any{d.contains(it,true)}
        if(has("коленвал","распредвал","синхронизац","давления масла","температур","наддув","вентилятор","насосная секция","насосных секций","насосный элемент","цилиндр","клемма","стартер","CAN","уровень масла")){
            checks+="Для OM457.9/541/542 сначала подтвердить BM, кузов, экологический код MS3/MS4/MS5 и точное исполнение двигателя. На Euro 3 обозначения B15/B16 — датчики положения; CAN 4 — сеть двигателя. Координаты в легенде WIS не являются контактами. Для BlueTec использовать отдельные листы, не переносить Euro 3 распиновку."
            checks+="В Euro 3 Actros указан F21-A7 и K3-A7 цепи клеммы 15, в Axor — F30-A7, а K5-A37 только для GGVS. Проверить вариант по VIN, не заменять предохранители на больший номинал."
            links+=diagrams.flatMap{it.materials}
        }
        if(has("коленвал","распредвал","синхронизац")){
            checks+="OM541.9/542.9, BM930/932/934 (BM933 только 541.9): B15 на правой стороне картера привода ГРМ; B16 сверху слева рядом с компрессором, за цилиндром 6 (V6) или 8 (V8). Оба датчика индуктивные."
            checks+="OM457.9 в Axor BODY 944.890: B15 и B16 на картере привода ГРМ за маслоотделителем. B15 индуктивный; описание B16 в английском WIS неоднозначно, электрический тип сверить по артикулу."
            checks+="Сравнить сигналы при прокрутке штатным осциллографом; сопротивление, зазор и контакты не установлены этими документами."
            links+=listOf("gf0704w5045mp","gf0704w5046mp","gf0704w5045mb","gf0704w5046mb").map{MiniRepairMaterial("WIS "+it+" · расположение датчика",WIS+it)}
        }
        if(has("CAN","клемма","внутренний","стартер","питание")){
            checks+="A6 MR: на OM541/542 — правая сторона блока цилиндров; на OM457.9 — левая сторона. Сверить применимость документа до поиска разъёма."
            links+=listOf("gf0715w5000mp","gf0715w5000mb").map{MiniRepairMaterial("WIS "+it+" · расположение MR",WIS+it)}
        }
        if(has("стартер","запуск","пуск","остановк")){
            checks+="Условные варианты сервисных кнопок: OM541.9/542.9 до конечного №394441 раздельные пуск/стоп, от №394442 объединённая; OM457.9 до №065486 раздельные, от №065487 объединённая. Проверить полный номер двигателя и комплектацию, не перемыкать входы."
            links+=listOf("gf0715w9998mp","gf0715w9998mb").map{MiniRepairMaterial("WIS "+it+" · перечень вариантов компонентов",WIS+it)}
        }
        if(row.code in setOf("0631","6770")){
            checks+="SI07.15-W-0023A (28.10.2008) для BM930/932/933/934 относится к полным кодам 1 06 31 и 1 67 70. Сверить исходный формат и ПО MR; исторический бюллетень предусматривает MR download 1.30. Не считать четырёхзначное совпадение доказательством и не запускать обновление самостоятельно."
            links+=MiniRepairMaterial("WIS · SI07.15-W-0023A",WIS+"si0715w0023a")
        }
        if(has("давления топлива","насосная секция","насосных секций","насосный элемент","коррекц","цилиндр")){
            checks+="Для OM457/500 не применять контрольные значения OM904/906. Проверять давление до/после фильтра, подсос воздуха и обратный поток по руководству точного двигателя. Нормы WIS AD07.15-G-7001 для MODEL 000.001 не являются допусками грузового Actros или Axor."
            links+=MiniRepairMaterial("WIS · OM457.9, индекс по BM934/958 и исполнению","https://emdi.app/en/series/934/topics/1/7/15")
            links+=MiniRepairMaterial("WIS · промышленная гидравлика, ограничения MODEL 000.001",WIS+"ad0715g700101a")
        }
        if(checks.isEmpty())return card
        return card.copy(checks=card.checks+checks,materials=(card.materials+links).distinctBy{it.url})
    }
}
