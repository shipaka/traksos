package ru.traksos.minidiagnostic

// Secondary code table, independent from OEM training source for component guidance.
// No inference of hardware revision, physical contacts or live diagnostic commands.
internal object MercedesAgsGe1Reference {
    const val EDITION="ATEGO_2_AGS_SECONDARY_UNKNOWN_REVISION"
    private const val LIST="https://errors-codes.jimdofree.com/mercedes-benz/atego-actros/atego-2-list-of-control-codes-nr/"
    private const val PDF="https://manuals.plus/m/91e23294b9a0d44e16f1234ece712c4e2a64a135250576f486ed99ad112af694.pdf"
    data class Entry(val code:String,val group:String,val meaning:String)
    val entries="""
0160|net|CAN отключена
0161|net|Связь с FR нарушена
0167|net|Нет обмена с ретардером RS
0168|net|Нет обмена с ABS
0169|net|Нет обмена с INS
0171|net|Связь с AG нарушена
0172|net|Передача данных CAN автомобиля нарушена
0173|net|CAN КПП: однопроводный режим
0174|net|CAN КПП: отсутствуют данные
0176|net|Нет сообщения о задании регулировки выжимного узла
0177|net|Нет сообщения о правдоподобии состояния трансмиссии
0361|net|Сбой резервной функции движения
0901|power|KL30-2: напряжение выше допустимого
0902|power|KL30-2: напряжение ниже допустимого
0920|power|KL30-2: пониженное напряжение
1001|sensorPower|Питание датчиков хода выше нормы
1002|sensorPower|Питание датчиков хода ниже нормы
1010|config|Внутренний отказ блока
1011|config|Ошибка контрольной суммы EEPROM
1012|config|Ошибка контрольной суммы EEPROM
1015|config|Ошибка контрольной суммы EEPROM
1016|config|Ошибка контрольной суммы EEPROM
1097|config|Тестовое ПО блока
1098|config|Тестовое исполнение блока
1099|config|Стендовый режим
1101|power|KL30-1: напряжение выше допустимого
1102|power|KL30-1: напряжение ниже допустимого
1120|power|KL30-1: пониженное напряжение
1220|valve|Обрыв общей массы клапанов
1301|power|KL15: напряжение выше допустимого
1302|power|KL15: напряжение ниже допустимого
1420|sensorPower|Питание датчика оборотов: обрыв
1421|sensorPower|Питание датчика оборотов: КЗ на массу
1422|sensorPower|Питание датчика оборотов: КЗ на плюс
1520|pressure|Цепь датчика давления: обрыв
1521|pressure|Цепь датчика давления: КЗ на массу
1522|pressure|Цепь датчика давления: КЗ на плюс
1720|pump|Датчик температуры выходного каскада насоса: обрыв или КЗ на плюс
1721|pump|Датчик температуры выходного каскада насоса: КЗ на массу
1723|pump|Перегрев выходного каскада насоса
1820|relay|Не удаётся включить питание реле клапанов 1
1821|relay|Не удаётся отключить питание реле клапанов 1
1920|relay|Сбой переключения реле клапанов 2; направление уточнить
1921|relay|Не удаётся отключить питание реле клапанов 2
2020|power|Обрыв силовой цепи питания; конкретный вывод уточнить
3020|gate|A92y1: обрыв или КЗ на плюс
3021|gate|A92y1: КЗ на массу
3120|gate|A92y2: обрыв или КЗ на плюс
3121|gate|A92y2: КЗ на массу
3220|gear|A92y3: обрыв или КЗ на плюс
3221|gear|A92y3: КЗ на массу
3320|gear|A92y4: обрыв или КЗ на плюс
3321|gear|A92y4: КЗ на массу
3420|pressure|A92y5: обрыв или КЗ на плюс
3421|pressure|A92y5: КЗ на массу
3520|clutch|A92y6: обрыв или КЗ на плюс
3521|clutch|A92y6: КЗ на массу
3620|clutch|A92y7: обрыв или КЗ на плюс
3621|clutch|A92y7: КЗ на массу
3720|clutch|A92y8: обрыв или КЗ на плюс
3721|clutch|A92y8: КЗ на массу
3820|clutch|A92y9: обрыв или КЗ на плюс
3821|clutch|A92y9: КЗ на массу
4120|gear|SGG, датчик передачи: обрыв
4121|gear|SGG, датчик передачи: КЗ на массу
4122|gear|SGG, датчик передачи: КЗ на плюс
4143|gear|SGG: функциональный сбой
4144|gear|SGG: вне диапазона
4220|gate|SGE, датчик ряда: обрыв
4221|gate|SGE, датчик ряда: КЗ на массу
4222|gate|SGE, датчик ряда: КЗ на плюс
4243|gate|SGE: функциональный сбой
4244|gate|SGE: вне диапазона
4420|clutch|SKU, датчик сцепления: обрыв
4421|clutch|SKU, датчик сцепления: КЗ на массу
4422|clutch|SKU, датчик сцепления: КЗ на плюс
4443|clutch|SKU: функциональный сбой
4444|clutch|SKU: вне диапазона
5020|speed|Нет сигнала B113
5096|speed|Недостоверный сигнал B113
5120|speed|Нет сигнала оборотов
5121|speed|Датчик промежуточного вала: КЗ на массу
5122|speed|Датчик промежуточного вала: обрыв или КЗ на плюс
5196|speed|Сбой сигнала оборотов
5220|speed|Нет сигнала скорости автомобиля
5296|speed|Недостоверный сигнал скорости
5320|speed|Нет сигнала B113.1
5396|speed|Сбой сигнала B113.1
6020|pump|Выход насоса: обрыв
6021|pump|Выход насоса: КЗ на массу
8090|speed|Неправдоподобное передаточное отношение раздаточной коробки
8091|speed|Нет выходных оборотов КПП
8093|config|Тип КПП не соответствует параметрам
8094|speed|Недостоверное направление движения
8095|pressure|Медленное нарастание давления при запуске системы
8110|clutch|Недостоверное заданное значение регулировки выжимного узла
8117|clutch|Недостоверное минимальное адаптированное значение сцепления
8185|clutch|Сбой регулировки положения сцепления
8186|clutch|Неправдоподобное выключение сцепления
8187|clutch|Неправдоподобное включение сцепления
8189|clutch|Недостоверное заданное значение хода сцепления
""".trim().lines().map{val (code,group,meaning)=it.split("|",limit=3);Entry(code,group,meaning)}
    fun select(edition:String?,options:Set<String>,code:String):Entry? =
        if(edition==EDITION&&"GE1" in options&&"GE2" !in options&&"GE3" !in options)entries.singleOrNull{it.code==code}else null

    data class Component(val id:String,val role:String,val page:Int)
    val components=listOf(
        Component("A92a1","Электроника управления AGS",82),
        Component("A92b1","Датчик давления и температуры гидравлики",91),
        Component("A92m1","Электрический насос гидравлики",83),
        Component("A92y1","Выбор нижнего ряда",91),
        Component("A92y2","Выбор верхнего ряда",91),
        Component("A92y3","Чётная передача",91),
        Component("A92y4","Нечётная передача",91),
        Component("A92y5","Регулирование давления",91),
        Component("A92y6","Выключение сцепления, клапан 1",91),
        Component("A92y7","Выключение сцепления, клапан 2",91),
        Component("A92y8","Включение сцепления, клапан 1",91),
        Component("A92y9","Включение сцепления, клапан 2",91),
        Component("A92y10","Клапан ограничения давления",91),
        Component("B2","Индуктивный датчик хода центрального выжимного узла",105),
        Component("B3","Индуктивный датчик оборотов промежуточного вала",86),
        Component("B113","Индуктивный датчик выходного вала",86),
        Component("B113.1","Дополнительный датчик выходного вала полноприводной версии",86),
        Component("B17","Датчик скорости; позиция зависит от привода",86),
        Component("B60","Датчик включения передачи",84),
        Component("B61","Датчик выбора ряда",84),
        Component("16","Бачок рабочей жидкости, сзади слева КПП",87),
        Component("18","Газонаполненный аккумулятор давления (стр.76; легенда стр.83 ошибочно называет его насосом)",83)
    )
    data class Limit(val id:String,val condition:String,val value:String,val page:Int)
    val limits=listOf(
        Limit("cutIn","Включение насоса, учебное GE1","ниже 60 бар",83),
        Limit("cutOff","Отключение насоса, учебное GE1","выше 85 бар",83),
        Limit("start","Контроль начального роста давления при зажигании","8 с; отсутствие роста вызывает запись ошибки",83),
        Limit("reserve","Проектный запас аккумулятора при отказе насоса","не менее 4 переключений; не выполнять дорожный эксперимент",83),
        Limit("learnVoltage","Условия обучения по учебному заданию","выше 24 В",103),
        Limit("learnPressure","Условия обучения по учебному заданию","выше 60 бар",103),
        Limit("drag","Ориентировочная зона начала передачи момента","30–50% хода; не процент износа",108)
    )
    data class Learn(val message:String,val meaning:String,val check:String,val page:Int)
    val learning=listOf(
        Learn("AGS 24","Не подтверждён стояночный тормоз","Проверить реальное включение тормоза и достоверность его статуса в блоках; не обходить блокировку.",104),
        Learn("AGS 28","Не запущен двигатель на требуемом этапе","Уточнить этап большого обучения по DAS, проверить разрешение запуска и подтверждение нейтрали; не запускать при неподтверждённой безопасности.",104)
    )
    fun learn(edition:String?,options:Set<String>,message:String):Learn?=
        if(edition==EDITION&&"GE1" in options&&"GE2" !in options&&"GE3" !in options)learning.singleOrNull{it.message==message}else null
    private fun material(page:Int)=MiniRepairMaterial("Mercedes training 10/03 · PDF стр."+page,PDF+"#page="+page)
    private val scope="Atego AGS GE1. Код из вторичной таблицы, редакция ЭБУ не установлена. Нужна ручная сверка по VIN, номеру КПП, ЭБУ и DAS. Не применять GS7/GE2, PowerShift или один только префикс GS."
    private val safety="Высокое гидравлическое давление. Зафиксировать автомобиль, исключить движение и запуск насоса; разгерметизация только после подтверждённого сброса давления по WIS. Не измерять внутренние контакты AGS и не подавать питание на клапаны напрямую."
    fun card(edition:String?,options:Set<String>,code:String):MiniRepairReference? {
        val e=select(edition,options,code)?:return null
        val checks=mutableListOf(safety)
        val values=mutableListOf<String>()
        val links=mutableListOf(MiniRepairMaterial("Atego 2 AGS · вторичная таблица",LIST),material(110))
        fun norms(vararg ids:String){limits.filter{it.id in ids}.forEach{values+=it.condition+": "+it.value;links+=material(it.page)}}
        when(e.group){
            "net"->{checks+="Сопоставить ошибки AGS, FR и блока-источника. По WIS GE1 сообщения о положении КПП идут от A92 в FR по CAN5; не смешивать CAN двигателя и КПП. Проверить питание и топологию по VIN.";links+=MiniRepairMaterial("WIS GF07.15-W-0002-03MA","https://emdi.app/en/documents/gf0715w000203ma")}
            "power"->{checks+="Проверить батареи, обе цепи KL30, KL15 и массы под штатной нагрузкой; не определять контакт по таблице FR или GS.";norms("learnVoltage")}
            "sensorPower"->{checks+="При одновременных ошибках датчиков сначала проверить общую питающую цепь по схеме и тип датчика. Номинальное напряжение и пины не установлены."}
            "config"->{checks+="Сохранить номера ПО, блока и КПП, уточнить режим диагностики и сопутствующие коды питания. Не перепрограммировать по одному коду."}
            "pump","pressure","relay"->{checks+="Сравнить давление A92b1 при штатном наборе с командой A92m1, состоянием питания и частотой повторных пусков. Проверить наружные утечки, уровень жидкости по WIS, сохранение давления, состояние аккумулятора и регулятора A92y5. Не считать частые пуски доказательством отказа насоса.";norms("cutIn","cutOff","start","reserve");links+=material(87)}
            "valve"->{checks+="При нескольких отказах проверить общую цепь клапанов и питание. Внутренние выводы не прозванивать; электрические параметры по номеру блока.";links+=material(91)}
            "gear","gate"->{checks+="SGG B60 и SGE B61 встроены в гидравлический исполнитель. Сопоставить заданное и реальное положение, время переключения и счётчик срывов; проверить утечки, заедание и наружный жгут. Клапаны A92y1–4 относятся к выбору ряда и передачи.";norms("cutIn","cutOff");links+=material(91);links+=material(107)}
            "clutch"->{checks+="B2 регистрирует ход гидравлического выжимного узла. Сравнить сохранённые и текущие значения в counts, плавность хода, износ диска и утечки; клапаны A92y6–9 относятся к сцеплению. Разность нулевых положений характеризует износ, не готовый процент. После ремонта определить необходимость обучения и отдельно характеристики FR по DAS.";norms("drag");links+=material(105);links+=material(109)}
            "speed"->{checks+="B3 и B113 индуктивные; B113.1 относится к варианту полного привода. Проверить посадку, жгут, задающий элемент и сопоставить обороты валов; сопротивление и зазор зависят от детали.";links+=material(86)}
        }
        if(e.code=="1920")checks+="В двух вторичных таблицах неодинаковое описание направления переключения; сверить оригинал DAS."
        if(e.code=="8095")checks+="Не путать с GS II 8095 (положение сцепления): в AGS вторичная таблица связывает этот номер с ростом давления."
        return MiniRepairReference(scope,e.meaning,checks,values,"Физические пины и номиналы обмоток не подтверждены. Только штатная электрическая схема для выбранного ЭБУ.",links.distinctBy{it.url},false)
    }
    fun learningCard(edition:String?,options:Set<String>,message:String):MiniRepairReference?{
        val e=learn(edition,options,message)?:return null
        return MiniRepairReference("AGS GE1 · сообщение обучения, не сохранённый DTC",e.meaning,listOf(safety,e.check,"Малое обучение не обновляет сохранённое значение сцепления; после ремонта сцепления или гидравлики уточнить большой цикл по DAS. Не запускать процедуру автоматически."),limits.filter{it.id in setOf("learnVoltage","learnPressure")}.map{it.condition+": "+it.value},"Контакты только по VIN.",listOf(material(e.page),material(101),material(102),material(103),material(110)),false)
    }
}
