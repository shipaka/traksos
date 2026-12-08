package ru.traksos.minidiagnostic

// Supplier display codes: not Mercedes ZHE DTCs and not a live W-bus/EDiTH mapping.
// OEM workshop PDF pages visually reviewed; applicability by heater label, not truck VIN alone.
internal object MercedesHeaterWorkshopReference {
    const val STC="AIR_TOP_2000_STC_D_FXX_WORKSHOP"
    const val AIR="AIRTRONIC_D2_D4_25.2115.95.1901_2019"
    private const val WEB="https://www.butlertechnik.com/downloads/cms/7339/webasto-air-top-2000-stc-heater-workshop-repair-manual.pdf"
    private const val EBER="https://www.butlertechnik.com/downloads/cms/7295/eberspacher-espar-airtronic-d2-workshop-repair-manual.pdf"
    private const val ZHE="https://autogeriko.com/actros-930_934----------zhe.html"
    data class Entry(val code:String,val group:String,val page:Int,val gate:String,val meaning:String)
    private fun rows(raw:String)=raw.trim().lines().map{val (code,group,page,gate,meaning)=it.split("|",limit=5);Entry(code,group,page.toInt(),gate,meaning)}
    val webasto=rows("""
F00|ecu|27|all|Сбой ЭБУ или заводского программирования
F01|start|27|all|Не удалось разжечь пламя
F02|start|27|all|Пламя погасло, повторный запуск безуспешен
F03|power|27|all|Длительное превышение напряжения питания
F04|flame|27|all|Пламя обнаружено до начала горения
F05|flame|27|all|Обрыв или замыкание на плюс цепи контроля пламени
F06|temp|27|all|Обрыв или замыкание на плюс датчика температуры
F07|pump|27|all|Обрыв или замыкание на плюс цепи дозирующего насоса
F08|fan|27|all|Перегрузка, замыкание на массу или блокировка вентилятора
F09|glow|27|all|Обрыв или замыкание на плюс цепи накаливания
F10|overheat|27|all|Защита от перегрева сработала
F11|overheatSensor|27|all|Обрыв или замыкание на плюс датчика перегрева
F12|lock|28|all|Отопитель заблокирован
F14|overheatSensor|28|all|Недостаточный рост температуры при запуске; проверить установку датчика
F15|setpoint|28|all|Обрыв или замыкание на плюс потенциометра задания
""")
    val airtronic=rows("""
004|output|23|all|Замыкание выхода управления приточным вентилятором
005|output|23|all|Замыкание выхода автомобильной сигнализации
006|altitude|23|hkit|Недостоверная информация о высоте
009|adr|23|all|Останов по условию ADR
010|power|23|all|Отключение из-за повышенного напряжения
011|power|23|all|Отключение из-за пониженного напряжения
012|overheat|23|all|Перегрев по защитному датчику
013|overheat|23|all|Перегрев по датчику пламени
014|overheat|23|all|Избыточное расхождение температур двух датчиков
015|lock|24|all|Блокировка после аппаратного перегрева
017|overheat|24|all|Превышен аппаратный порог перегрева
018|glow|24|hkit|Недостаточная энергия свечи при старте
019|glow|24|all|Недостаточная энергия розжига
020|glow|24|all|Обрыв цепи свечи
021|glow|24|all|Замыкание или перегрузка цепи свечи
022|glow|24|new|Положительный выход свечи замкнут на напряжение АКБ
025|diagnostic|24|new|Диагностический провод замкнут на плюс АКБ
031|fan|24|all|Обрыв цепи вентилятора
032|fan|24|all|Замыкание двигателя вентилятора на массу
033|fan|24|all|Вентилятор не вращается или замкнут на массу
034|fan|25|new|Положительный выход вентилятора замкнут на плюс АКБ
047|pump|25|all|Замыкание или перегрузка дозирующего насоса
048|pump|25|all|Обрыв дозирующего насоса
049|pump|25|new|Положительный выход насоса замкнут на плюс АКБ
050|lock|25|all|Блокировка после множества неудачных стартов
051|flame|25|all|Признак пламени при включении
052|start|25|all|Истекло безопасное время розжига
053|start|25|all|Срыв горения на максимальной ступени
054|start|25|all|Срыв горения на высокой ступени
055|start|25|all|Срыв горения на средней ступени
056|start|25|all|Срыв горения на низкой ступени
057|start|25|hkit|Срыв горения в фазе запуска
060|temp|25|all|Обрыв наружного датчика температуры
061|temp|26|all|Замыкание наружного датчика температуры
062|setpoint|26|all|Обрыв цепи органа управления
063|setpoint|26|all|Замыкание цепи органа управления
064|flame|26|all|Обрыв датчика пламени
065|flame|26|all|Замыкание датчика пламени
071|overheatSensor|26|all|Обрыв датчика перегрева
072|overheatSensor|26|all|Замыкание датчика перегрева
074|ecu|26|new|ЭБУ не распознаёт защитный порог перегрева
090|ecu|26|all|Внутренний отказ ЭБУ
091|power|26|all|Внешние помехи по напряжению
092|ecu|26|all|Ошибка ROM
093|ecu|26|new|Неисправность ЭБУ
094|ecu|27|all|Ошибка EEPROM
095|ecu|27|new|Неисправность ЭБУ
096|temp|27|all|Неисправность внутреннего датчика температуры
097|ecu|27|all|Неисправность ЭБУ
098|ecu|27|new|Неисправность ЭБУ
099|power|27|new|Многократные сбросы либо отказ транзистора ЭБУ
""")
    data class Scope(val edition:String,val model:String,val voltage:Int,val newControl:Boolean=false,val hKit:Boolean=false)
    fun valid(s:Scope):Boolean=s.voltage in setOf(12,24)&&when(s.edition){
        STC->s.model=="Air Top 2000 STC D"
        AIR->s.model in setOf("Airtronic D2","Airtronic D4")
        else->false
    }
    fun entries(s:Scope):List<Entry>{
        if(!valid(s))return emptyList()
        return (if(s.edition==STC)webasto else airtronic).filter{it.gate=="all"||(it.gate=="new"&&s.newControl)||(it.gate=="hkit"&&s.hKit)}
    }
    data class Point(val temperature:Int,val min:Double,val max:Double)
    // Resistance bands, no interpolation or extrapolation; original tables pp12 and 32.
    val roomSensor=listOf(Point(0,1600.0,1660.0),Point(5,1670.0,1730.0),Point(10,1745.0,1800.0),Point(15,1820.0,1870.0),Point(20,1895.0,1950.0),Point(25,1970.0,2030.0),Point(30,2050.0,2110.0),Point(35,2130.0,2190.0),Point(40,2210.0,2280.0),Point(45,2295.0,2370.0))
    val overheatSensor=listOf(Point(-40,1597.0,1913.0),Point(-20,458.8,533.4),Point(0,154.7,175.5),Point(20,59.30,65.84),Point(40,25.02,28.04),Point(60,11.56,13.16),Point(80,5.782,6.678),Point(100,3.095,3.623),Point(120,1.757,2.081),Point(140,1.050,1.256),Point(160,0.6554,0.792),Point(180,0.4253,0.5187),Point(200,0.2857,0.3513))
    // Printed -20°C minimum is inconsistent with nominal/tolerance; withhold that row.
    val flameSensor=listOf(Point(-40,825.9,859.6),Point(0,980.0,1020.0),Point(20,1056.4,1099.5),Point(40,1132.3,1178.5),Point(60,1207.8,1257.1),Point(80,1282.8,1335.1),Point(100,1357.4,1412.8),Point(120,1431.5,1489.9),Point(140,1505.1,1566.6),Point(160,1578.3,1642.8))
    fun sensorPoint(s:Scope,sensor:String,part:String?,temperature:Int):Point? {
        if(!valid(s)||s.edition!=AIR)return null
        return when(sensor){
            "room"->if(part=="251774890300")roomSensor else emptyList()
            "overheat"->if(part=="MANUAL_COMBINATION_SENSOR_CONFIRMED")overheatSensor else emptyList()
            "flame"->if(part=="MANUAL_COMBINATION_SENSOR_CONFIRMED")flameSensor else emptyList()
            else->emptyList()
        }.singleOrNull{it.temperature==temperature}
    }
    data class Norm(val component:String,val condition:String,val value:String,val page:Int)
    fun norms(s:Scope):List<Norm>{
        if(!valid(s))return emptyList()
        if(s.edition==STC)return listOf(
            Norm("glow","25 °C, измерительный ток менее 5 мА, прибор для малых сопротивлений",if(s.voltage==24)"1,125–1,375 Ом" else "0,263–0,323 Ом",37),
            Norm("glowScreen","Грубый отбор по блок-схеме, не точная норма",if(s.voltage==24)"1,1–1,6 Ом" else "0,2–0,4 Ом",38)
        )
        return listOf(
            Norm("glow","20 °C, отсоединённая свеча",if(s.voltage==24)"1,2–2,0 Ом" else "0,42–0,70 Ом",12),
            Norm("pump","20 °C, дозирующий насос",if(s.voltage==24)"36,0 ±1,8 Ом" else "9,5 ±0,50 Ом",12),
            Norm("fan","Только стендовая проверка с заводской оснасткой",if(s.model=="Airtronic D2")"5000 об/мин ±25% при "+(if(s.voltage==24)"18,0 В" else "10,0 В") else "4400 об/мин ±25% при "+(if(s.voltage==24)"18,5 В" else "10,0 В"),12),
            Norm("fuel","Штатный мерный цикл; питание блока "+(if(s.voltage==24)"22–26 В" else "11–13 В"),if(s.model=="Airtronic D2")"3,5–4,3 мл за 90 с" else "5,0–6,0 мл за 105 с",36),
            Norm("power","Порог повышенного напряжения, минимум 20 с",if(s.voltage==24)"более 32 В" else "более 16 В",23)
        )
    }
    private fun material(s:Scope,page:Int)=MiniRepairMaterial((if(s.edition==STC)"Webasto STC" else "Eberspächer 01/2019")+" · PDF "+page,(if(s.edition==STC)WEB else EBER)+"#page="+page)
    private val safe="При запахе выхлопа или топлива прекратить использование; обеспечить свежий воздух. Не запускать в закрытом помещении. Дождаться штатного выбега и охлаждения перед отключением питания. Не обходить защиту и не подавать бортовое напряжение напрямую на свечу, насос или мотор."
    fun card(s:Scope,code:String):MiniRepairReference?{
        val e=entries(s).singleOrNull{it.code==code}?:return null
        val checks=mutableListOf(safe)
        val values=mutableListOf<String>()
        val links=mutableListOf(material(s,e.page))
        fun add(vararg groups:String){norms(s).filter{it.component in groups}.forEach{values+=it.condition+": "+it.value;links+=material(s,it.page)}}
        when(e.group){
            "start"->{checks+="Осмотреть герметичность подачи топлива, воздухозабор, выпуск и состояние горелки. Сравнить фазу розжига, питание и сигнал пламени. Мерный тест топлива только на оборудованном посту, исключив источники зажигания.";add("fuel","glow")}
            "power"->{checks+="Измерить напряжение на отопителе и АКБ под штатной нагрузкой, проверить массу, предохранитель и контакты. Сохранить кратковременные провалы.";if(s.edition==AIR)checks+="На отключённой колодке B1 питание проверяется между 1 и 10 (см. стр. 23); подтвердить исполнение жгута.";add("power")}
            "glow"->{checks+="Проверить холодную отсоединённую свечу и проводку, компенсировать сопротивление щупов. Сверить маркировку напряжения. Не проверять накал прямой подачей питания.";add("glow","glowScreen")}
            "pump"->{checks+="Проверить топливопровод, разъёмы и дозирующий насос. Непрерывное питание не имитирует импульсное управление.";if(s.edition==AIR)checks+="Для штатного B1 цепь насоса проверяется между 5 и 10 по инструкции, с отсоединённым ЭБУ.";add("pump","fuel")}
            "fan"->{checks+="После охлаждения проверить свободный ход крыльчатки, воздуховоды, проводку и загрязнение. Стендовые проверки только с подходящим источником и ограничением по модели.";add("fan")}
            "flame","overheatSensor","overheat","temp"->{checks+="Проверить фактическую температуру, установку датчика, воздуховоды, теплообменник и проводку. Не отключать датчик защиты при работе.";if(s.edition==AIR){checks+="Датчик помещения 25 1774 89 03 00 — отдельная характеристика, не путать с датчиком пламени и перегрева. Комбинированный датчик проверять только после сверки детали.";links+=material(s,12);links+=material(s,32);values+="При 20 °C: внешний датчик 1895–1950 Ом; подтверждённый комбинированный датчик — пламя 1056,4–1099,5 Ом, перегрев 59,30–65,84 кОм."}else checks+="В STC D нет отдельного датчика пламени бензинового STC B; проверить фактическую конфигурацию и диагностику, не применять норму бензинового датчика."}
            "lock"->checks+="Сначала сохранить ошибки и устранить причину блокировки. 015 после 017 в Airtronic — аппаратная защитная блокировка, не обычное удаление кодов. Разблокировка только по процедуре изготовителя."
            "adr"->checks+="Проверить штатные условия ADR, сигналы D+ и HA+ по схеме исполнения. Не обходить обязательное отключение."
            "output","diagnostic","setpoint"->{checks+="Определить фактическую цепь, отсоединить питание и ЭБУ по руководству, проверить жгут, разъёмы и орган управления. Не перемыкать выходы."}
            else->checks+="Проверить питание, маркировку отопителя, версию блока и связанные коды; не менять блок по одному сообщению."
        }
        return MiniRepairReference(s.model+" · "+s.voltage+" В · "+s.edition+"; подтверждение таблички и версии ЭБУ обязательно.",e.meaning,checks,values,"Не универсальная распиновка автомобиля. Контакты только для подтверждённого жгута из руководства.",links.distinctBy{it.url},false)
    }
    fun supplement(row:TruckBulletinCode,card:MiniRepairReference):MiniRepairReference{
        if(row.family!=BulletinFamily.MB_LEGACY_HZR&&row.family!=BulletinFamily.MB_LEGACY_ZHE)return card
        val checks=mutableListOf<String>()
        val links=mutableListOf<MiniRepairMaterial>()
        if(row.family==BulletinFamily.MB_LEGACY_HZR){
            checks+="Не путать датчик температуры кабины HZR и датчик автономного отопителя ZHE. Сверить номер A12a1, VIN и конфигурацию климатической установки. Сопротивления Airtronic к HZR не относятся."
            if(row.code.startsWith("04"))checks+="Проверить команду клапана отопления и изменение температуры входа/выхода после штатного прогрева; не перемыкать выход."
            if(row.code.startsWith("05")||row.code.startsWith("06"))checks+="Сравнить запрос охлаждения и разрешение компрессора, температуру испарителя и состояние защиты от обмерзания; давление хладагента только по конкретной системе."
        }else{
            checks+="Определить воздушный или жидкостный отопитель по табличке. Старый AT2000, AT3500 и T90s не считать STC D. Коды Fxx Webasto и трёхзначные Airtronic — отдельные форматы, не преобразовывать код ZHE арифметически."
            links+=MiniRepairMaterial("Actros 930–934 · примеры ZHE AT2000/3500 и T90s",ZHE)
            if(row.code in setOf("0100","0200","0400"))checks+="Для описанного Actros A21: проверить горелку, воздух и выхлоп, топливопровод, A21m1 и штифт накаливания по точному отопителю; не делать повторные попытки при утечке."
            if(row.code=="0302")checks+="В приведённой вторичной схеме Actros участвуют A7 GM, A21 ZHE, A12a1 HZR, X145 и X6. Проверить падение питания и контакты по VIN; номера выводов не подтверждены."
            if(row.code.startsWith("11")||row.code.startsWith("14")||row.code.startsWith("17"))checks+="Циркуляцию ОЖ проверять только у жидкостного отопителя; не переносить диагностику воздушного STC или Airtronic."
            links+=MiniRepairMaterial("Webasto STC D · отдельный справочник поставщика",WEB+"#page=27")
            links+=MiniRepairMaterial("Airtronic D2/D4 · отдельный справочник поставщика",EBER+"#page=23")
        }
        return card.copy(checks=card.checks+checks,materials=(card.materials+links).distinctBy{it.url})
    }
}
