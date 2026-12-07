package ru.traksos.minidiagnostic

// Global Training Atego, printed pp27–32. Text mirror checked, not connector-face images.
// The 18/18/15/18 layout alone does not establish hardware or vehicle applicability.
internal object MercedesFrTrainingReference {
    private const val SOURCE="https://pdfcoffee.com/manual-kaufmann-electronica-mr-fr-4-pdf-free.html"
    private const val ACTROS="https://mangruzovik.ru/load/mercedes_benz_actros_raspinovka_naznachenie_kontaktov_na_bloke_sistema_upravlenija_dvizheniem_fr_fmr/1-1-0-141"
    data class Terminal(val socket:String,val pin:Int,val purpose:String,val disputed:Boolean)
    private fun rows(socket:String,raw:String)=raw.trim().lines().mapIndexed{i,line->
        Terminal(socket,i+1,line.removeSuffix("*"),line.endsWith("*"))
    }
    val terminals=rows("X1.18","""
Выключатель сцепления 1
Выключатель сцепления 2
PWM педали газа, канал 1
Масса педали, канал 2
Масса педали, канал 1
PWM педали газа, канал 2
Питание педали, канал 2
Питание педали, канал 1*
Питание рычага темпомата
Сигнал скорости от тахографа
Вход тормоза
Команда уменьшения скорости
Импульсное питание выключателей GSV1*
Вход включения/отключения темпомата
Temposet
Команда увеличения скорости
Сброс темпомата
Вход KL50
""")+rows("X2.18","""
KL30
KL31
KL15
Выход D+ на реле
Диагностическая K-line
Вход команды пуска/остановки MSS
Выход реле заднего хода
Выход реле стоп-сигналов
Вход ступени моторного тормоза 3
Импульсное питание GSV4*
Вход пониженной ступени Split
Вход повышенной ступени Split
Вход ступени моторного тормоза 0
Вход ступени моторного тормоза 1
Вход ступени моторного тормоза 2
CAN-L автомобиля
CAN-GND автомобиля
CAN-H автомобиля
""")+rows("X3.15","""
Вход контроля воздушного фильтра
Масса контроля воздушного фильтра
Общее питание контроля фильтра и уровня ОЖ*
Выход моторного тормоза 1
Импульсное питание GSV2*
Выход автоматической доливки масла
Выход моторного тормоза 2 / TopBrake
Масса цепи доливки масла
Вход стояночного тормоза / ADR2 по варианту*
Масса клапанов моторного тормоза
Вход уровня ОЖ
Вход уровня масла / ABS по варианту*
CAN-H дополнительной сети*
CAN-GND дополнительной сети
CAN-L дополнительной сети
""")+rows("X4.18","""
CAN-L двигателя
CAN-GND двигателя
CAN-H двигателя*
Сигнал оборотов КПП
Обратная цепь датчика оборотов КПП
Вход температуры наружного воздуха
Масса клапана Split
Выход клапана Split L
Масса датчика наружной температуры
Выход клапана Split H
Вход W генератора
Импульсное питание GSV3*
Вход D+ генератора
Вход датчика хода сцепления
Масса датчика хода сцепления
Вход нейтрали
Вход группы передач
Вход заднего хода
""")
    // Explicit confirmation of the source edition, not inferred from connector count.
    fun select(edition:String?,counts:List<Int>):List<Terminal> =
        if(edition=="ATEGO_GLOBAL_TRAINING_FR"&&counts==listOf(18,18,15,18))terminals else emptyList()

    data class Signal(val name:String,val value:String,val page:Int)
    val signals=listOf(
        Signal("Питание педали B1","24 В номинально; не подавать внешнее напряжение",27),
        Signal("Канал 1 педали","PWM, среднее напряжение падает при нажатии",31),
        Signal("Канал 2 педали","PWM, среднее напряжение растёт при нажатии",31),
        Signal("Питание датчиков уровня ОЖ и наружной температуры","5 В номинально в описанном исполнении",27),
        Signal("GSV1–4","импульсы 24 В, пример среднего около 2,8 В; не универсальный предел",31),
        Signal("Проверочный импульс клапана моторного тормоза","24 В, менее 1 мс; не команда включения",32),
        Signal("D+ возбуждение","в описанной цепи внутреннее сопротивление 300 Ом; не норма обмотки генератора",28)
    )
    private val source=MiniRepairMaterial("Global Training Atego · FR, стр. 27–32, текст",SOURCE)
    private val variantSource=MiniRepairMaterial("Actros FR/FMR · вторичный перечень, версия не установлена",ACTROS)
    private val changeSource=MiniRepairMaterial("Global Training 08/05 · FR и CPC, стр. 82–87",SOURCE)
    val conflict="Проверить номер ЭБУ и схему по VIN. Вторичная таблица Actros иначе подписывает X3.15/13 и X4.18/3 (оба как CAN-L), X1.18/8 и отдельные входы. Для приведённой учебной таблицы Atego эти CAN-контакты — H. Спорные позиции не считать подтверждёнными контактами конкретного грузовика. FR 15-pin X3 не переносить на CPC 21-pin X3; 2005 — дата учебного документа, не универсальная граница выпуска."
    fun supplement(row:TruckBulletinCode,card:MiniRepairReference):MiniRepairReference {
        if(row.family!=BulletinFamily.MB_LEGACY_FR)return card
        val checks=mutableListOf<String>()
        val values=mutableListOf<String>()
        val d=row.description
        fun has(vararg w:String)=w.any{d.contains(it,true)}
        fun signal(vararg indexes:Int){indexes.forEach{val s=signals[it];values+="Учебное исполнение Atego: "+s.name+" — "+s.value}}
        if(has("педал","акселератор","газ")||row.code in setOf("4440","4540","4641","4642","4643","4644","7070")){
            checks+="B1 в учебном FR: канал 1 X1.18/3 сигнал, /5 масса, /8 питание; канал 2 /6 сигнал, /4 масса, /7 питание. Сравнить два канала штатным осциллографом при плавном ходе педали, двигатель выключен. Проверить спорную маркировку /8 по схеме."
            signal(0,1,2)
        }
        if(has("сцеплен")||row.code in setOf("1223","1623","3430","3634","3635","7073")){
            checks+="Для соответствующего учебного FR выключатели сцепления X1.18/1,2, датчик хода X4.18/14,15. Сопоставить статусы покоя и нажатия с фактическим положением; не замыкать выключатели. Вариант КПП обязателен."
        }
        if(has("CAN","связь","обмена","сообщени","шины")){
            checks+="Учебный FR: сеть автомобиля X2.18/16 L, /17 GND, /18 H; сеть двигателя X4.18/1 L, /2 GND, /3 H; дополнительная сеть X3.15/13 H, /14 GND, /15 L. Не объединять сети и не применять одну норму сопротивления или напряжения ко всем; точная физическая шина по схеме."
        }
        if(has("клемм","питани","напряжени","генератор","D+","стартер","запуск")){
            checks+="В учебном FR X2.18/1 KL30, /2 KL31, /3 KL15, /5 K-line; вход KL50 X1.18/18; D+ выход X2.18/4, вход X4.18/13. Проверить питание и массу под штатной нагрузкой, не перемыкать цепи запуска и не подавать питание на K-line."
            if(has("D+","генератор"))signal(6)
        }
        if(has("фильтр","охлаждающей жидкости","температур","ОЖ")||row.code=="3130"){
            checks+="Для уровня ОЖ и фильтра в учебном FR X3.15/1 сигнал фильтра, /2 масса, /3 общее питание, /11 уровень ОЖ. Наружная температура X4.18/6,9. При конфликте X3.15/13 из другой таблицы DTC не выбирать контакт по аналогии: сверить конкретный блок."
            signal(3)
        }
        if(has("делител","групп","нейтрал","КПП","заднего хода","задний ход","моторного тормоза","клапан","GSV","тормоз")){
            checks+="Учебный FR: Split L/H X2.18/11,12 входы; X4.18/7 масса клапанов, /8,10 выходы; /16 нейтраль, /17 группа, /18 задний ход. Моторный тормоз X3.15/4,7 выходы и /10 масса, X2.18/9,13,14,15 ступени. Стоп-сигналы X2.18/8, задний ход /7. Проверить тип КПП и фактическую нагрузку на оборудованном посту, не активировать прямой подачей питания."
            signal(4,5)
        }
        if(has("доливк","уровня масла"))checks+="В описанной системе доливки X3.15/6 выход, /8 обратная цепь, /12 вход уровня (в альтернативном исполнении ABS). Проверить реальный уровень и схему до проверки проводов."
        if(checks.isEmpty())return card
        // The older FR 3130 text itself calls X3.15/13 supply. Do not retain it as an
        // unconditional measurement instruction when the training table calls that CAN-H.
        val existingChecks=if(row.code=="3130") card.checks.map{
            if(it.contains("общую цепь питания X3.15/13")) "Проверить реальный уровень ОЖ на остывшем двигателе и состояние воздушного фильтра. Общая цепь питания и оба входа — только по подтверждённой VIN-схеме. X3.15/13 противоречит учебной таблице; не измерять его как питание до идентификации варианта."
            else it
        } else card.checks
        return card.copy(checks=existingChecks+checks+conflict,measurements=card.measurements+values,materials=(card.materials+listOf(source,variantSource,changeSource)).distinctBy{it.url})
    }
}
