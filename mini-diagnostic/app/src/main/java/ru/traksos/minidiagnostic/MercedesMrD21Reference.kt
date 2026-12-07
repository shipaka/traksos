package ru.traksos.minidiagnostic

// DaimlerChrysler ECU Manual, MR-PLD D2.1, pp43–45. Source numbering is 0–54
// on engine socket, 1–16 on vehicle socket. Not a connector-face drawing.
internal object MercedesMrD21Reference {
    private const val PDF="https://generator-info.com/Engine%20Manuals/Mercedes%20Benz/OM900/1.%20Manuals/MB%20Electronic%20%20Manuals/PLD-MR_1.1%20manual%202-7-03.pdf"
    data class Terminal(val socket:String,val pin:Int,val function:String,val page:Int)
    private fun rows(socket:String,start:Int,page:Int,raw:String)=raw.trim().lines().mapIndexed{i,s->Terminal(socket,start+i,s,page)}
    val terminals=rows("X55",0,43,"""
Диагностика маслоотделителя
Датчик распредвала (−)
Датчик коленвала (−)
Температура ОЖ, обратная цепь
Температура топлива, обратная цепь
Обратная цепь пассивного давления масла / турбины / вентилятора
Питание активного датчика давления масла
Питание датчика наддува
Обороты турбины 2
Обратная цепь секций PLD банка 2 (B/D/F/H)
Обратная цепь активного давления масла / комбинированного датчика
Масса пропорциональных клапанов
Питание банка PV1–4
Питание опционального давления топлива / P3
Питание датчика перепада / оборотов вентилятора
Обратная цепь температуры масла / перепада
Обратная цепь секций PLD банка 1 (A/C/E/G)
Сигнал оборотов вентилятора
Стартер, high-side
Датчик коленвала (+)
Датчик распредвала (+)
Температура наддува, обратная цепь
Опциональное давление топлива, обратная цепь
Давление наддува, обратная цепь
Обороты турбины 1
Сервисная кнопка пуска, вход
Пассивное давление масла, сигнал
PV5, high-side
""")+rows("X55",28,44,"""
Опциональное давление топлива, сигнал
Давление наддува, сигнал
Питание сервисного переключателя пуск/стоп
Опциональный перепад P2S-P3, сигнал
Активное давление масла, сигнал
Уровень масла, сигнал
Температура ОЖ, сигнал
Сервисная кнопка остановки, вход
Температура топлива, сигнал
Секция H банка 2, high-side
Секция F банка 2, high-side
Температура масла, сигнал
PV6, low-side
PV3, low-side
Питание PV6
PV4, low-side
Секция D банка 2, high-side
Секция B банка 2, high-side
Секция G банка 1, high-side
Секция E банка 1, high-side
Температура наддува, сигнал
Уровень масла, обратная цепь
PV2, low-side
PV1, low-side
Питание PV2
Секция C банка 1, high-side
""")+rows("X55",54,45,"Секция A банка 1, high-side")+rows("X16",1,45,"""
CAN-H
CAN-L
CAN HF-GND
CAN HF-GND
Клемма 30, плюс АКБ
Клемма 30, плюс АКБ
NC, не подключён
Клемма 50, вход
Клемма 31, минус АКБ
Питание банка PV1–4
Клемма 31, минус АКБ
Стартер, high-side
Диагностическая линия ISO
PV3, low-side
Клемма 15, зажигание
PV4, low-side
""")
    fun forRevision(revision:String?):List<Terminal> = if(revision=="D2.1")terminals else emptyList()
    data class Measurement(val id:String,val condition:String,val value:String,val page:Int)
    val measurements=listOf(
        Measurement("supply24","D2.1, версия 24 В, нормальный диапазон","22–30 В",50),
        Measurement("supply12","D2.1, версия 12 В, нормальный диапазон","11–16 В",50),
        Measurement("active","Активные датчики указанной архитектуры","питание 5 В; сигнал 0,5–4,5 В",51),
        Measurement("pullOilTemp","Внутренняя подтяжка входа ЭБУ температуры масла","1 кОм ±1%",52),
        Measurement("pullCoolant","Внутренняя подтяжка входа ЭБУ температуры ОЖ","1 кОм ±1%",52),
        Measurement("pullBoostTemp","Внутренняя подтяжка входа ЭБУ температуры наддува","2,2 кОм ±5%",52),
        Measurement("pullFuelTemp","Внутренняя подтяжка входа ЭБУ температуры топлива","2,2 кОм ±5%",52),
        Measurement("pullOilPressure","Внутренняя подтяжка входа ЭБУ пассивного давления масла","390 Ом",53),
        Measurement("oilLevel","Термический зонд уровня, комнатная температура","22,3 Ом; после штатного импульса 23,0 Ом при 100% и 28,4 Ом при 0%",54),
        Measurement("timing","Только индуктивный датчик MB 000 153 82 20","1000–1385 Ом; 630 мГн ±15%; номинал 1280 Ом",55),
        Measurement("turbo","Вход индуктивного датчика оборотов турбины, параметры интерфейса","минимум 2,2 В; 15 000–150 000 об/мин",55)
    )
    fun timing(part:String?):Measurement?=measurements.singleOrNull{it.id=="timing"&&part=="0001538220"}
    fun material(page:Int)=MiniRepairMaterial("DaimlerChrysler MR-PLD · стр. "+page,PDF+"#page="+page)
    val conflict="Вторичные таблицы X1/N3 иной или неизвестной версии меняют местами CAN-H/L и полярность B15/B16, а также назначение X55/5, X16/10,14,16. Не объединять таблицы. Для D2.1 X16/1=CAN-H, X16/2=CAN-L; сверить маркировку ЭБУ, VIN и вид разъёма. Не подавать питание на неизвестный вывод."
    fun supplement(row:TruckBulletinCode,card:MiniRepairReference):MiniRepairReference {
        if(row.family!=BulletinFamily.MB_LEGACY_MR&&row.family!=BulletinFamily.MB_PLD_SKN_1996)return card
        val checks=mutableListOf<String>()
        val values=mutableListOf<String>()
        val pages=mutableSetOf<Int>()
        val d=row.description
        fun has(vararg w:String)=w.any{d.contains(it,true)}
        fun measurement(vararg ids:String){measurements.filter{it.id in ids}.forEach{values+="Условно: "+it.condition+" — "+it.value;pages+=it.page}}
        if(has("коленвал","распредвал","синхронизац")){
            checks+="Только после подтверждения D2.1: B15 X55/2 и /19; B16 X55/1 и /20. По таблице D2.1 первые контакты обратные, вторые сигнальные. Измерять отключённый датчик, сверить форму сигналов и механическую синхронизацию."
            measurement("timing");pages+=43
        }
        if(has("CAN","клемма","стартер","питание","напряжение")){
            checks+="Условно D2.1: X16/5,6 — KL30, /9,11 — KL31, /15 — KL15, /8 — вход KL50, /13 — диагностика ISO. Проверить падение напряжения штатной нагрузки, не перемыкать цепи запуска."
            measurement("supply24","supply12");pages+=45
        }
        if(has("температур")){
            checks+="D2.1: ОЖ X55/3,34; топливо /4,36; наддув /21,48; температура масла /15,39 только при соответствующей конфигурации. NTC: сопоставить показания с фактической температурой. Внутренние сопротивления подтяжки ЭБУ не являются сопротивлением датчика."
            measurement("pullOilTemp","pullCoolant","pullBoostTemp","pullFuelTemp");pages+=listOf(43,44)
        }
        if(has("давления масла","давление масла")){
            checks+="D2.1: пассивный датчик давления масла X55/5,26; активный вариант X55/6,10,32. Сначала подтвердить тип. При низком давлении остановить двигатель и проверить реальное давление."
            measurement("active","pullOilPressure");pages+=listOf(43,44)
        }
        if(has("давления наддува","давление наддува","давления топлива","давление топлива")){
            checks+="D2.1: давление наддува X55/7,23,29; опциональное давление топлива /13,22,28. Проверить наличие датчика и соответствующую цепь, не использовать произвольный имитатор."
            measurement("active");pages+=listOf(43,44)
        }
        if(has("уровня масла","уровень масла")){
            checks+="D2.1: термический зонд, X55/33 и /49. Измерение только по процедуре для установленного зонда, не подавать внешний ток. Сначала проверить фактический уровень."
            measurement("oilLevel");pages+=44
        }
        if(has("вентилятор","вентилятора")){
            checks+="Только D-версия, электрически управляемый Visko type 2: X55/12 питание PV, /41 PV3, /14 питание датчика, /17 сигнал, /5 обратная цепь. Не применять к C-версии или другой муфте. Исключить самопроизвольное включение вентилятора.";pages+=72
        }
        if(has("оборотов турбины","обороты турбины")){measurement("turbo");pages+=43}
        if(checks.isEmpty()&&values.isEmpty())return card
        return card.copy(checks=card.checks+checks+conflict,measurements=card.measurements+values,materials=(card.materials+pages.sorted().map{material(it)}).distinctBy{it.url})
    }
}
