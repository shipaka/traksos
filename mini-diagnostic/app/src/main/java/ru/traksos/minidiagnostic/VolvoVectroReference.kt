package ru.traksos.minidiagnostic

// Text transcriptions; no claims of inspected original drawings or live support.
internal object VolvoVectroReference {
    private const val VECTRO="https://www.manualzz.com/doc/13283440/volvo-vectro-ii-1998-vehicle-management-system-user-manual"
    private const val D12A="https://truckmanualshub.com/error-codes-of-the-volvo-fh12-engine-control-units-before-1998/"
    private const val EDC="https://truckmanualshub.com/fault-codes-of-volvo-fl10-f12-f16-with-engines-td122-td123-td103-td163/"
    private data class Group(val family:BulletinFamily,val key:String,val title:String,val fmis:List<Int>,val kind:String,val page:Int)
    private data class Blink(val family:BulletinFamily,val code:String,val title:String,val kind:String)
    private val groups=listOf(
        Group(BulletinFamily.VOLVO_VECTRO2_COMMON,"PID 45","Реле предпускового подогрева",listOf(3,4,5),"relay",96),
        Group(BulletinFamily.VOLVO_VECTRO2_COMMON,"PID 49","Состояние ABS",listOf(9),"network",98),
        Group(BulletinFamily.VOLVO_VECTRO2_COMMON,"PID 84","Скорость автомобиля",listOf(9,11),"network",100),
        Group(BulletinFamily.VOLVO_VECTRO2_COMMON,"PID 85","Состояние круиз-контроля",listOf(9),"network",102),
        Group(BulletinFamily.VOLVO_VECTRO2_COMMON,"PID 91","Положение педали акселератора",listOf(9,11),"pedal",104),
        Group(BulletinFamily.VOLVO_VECTRO2_D7C_D12C,"PID 94","Давление подачи топлива",listOf(1,3,4),"fuel",106),
        Group(BulletinFamily.VOLVO_VECTRO2_COMMON,"PID 100","Давление масла",listOf(1,3,4),"oil",110),
        Group(BulletinFamily.VOLVO_VECTRO2_COMMON,"PID 102","Давление наддува",listOf(3,4),"boost",114),
        Group(BulletinFamily.VOLVO_VECTRO2_COMMON,"PID 105","Температура наддувочного воздуха",listOf(3,4),"temp",118),
        Group(BulletinFamily.VOLVO_VECTRO2_COMMON,"PID 107","Перепад давления воздушного фильтра",listOf(0,3,4,5),"filter",122),
        Group(BulletinFamily.VOLVO_VECTRO2_COMMON,"PID 108","Атмосферное давление",listOf(3,4),"boost",125),
        Group(BulletinFamily.VOLVO_VECTRO2_COMMON,"PID 110","Температура ОЖ",listOf(0,3,4),"coolant",126),
        Group(BulletinFamily.VOLVO_VECTRO2_COMMON,"PID 111","Уровень ОЖ",listOf(1),"coolant",129),
        Group(BulletinFamily.VOLVO_VECTRO2_COMMON,"PID 158","Напряжение АКБ",listOf(3),"power",131),
        Group(BulletinFamily.VOLVO_VECTRO2_COMMON,"PID 172","Температура входящего воздуха",listOf(3,4),"temp",133),
        Group(BulletinFamily.VOLVO_VECTRO2_D7C_D12C,"PID 174","Температура топлива",listOf(3,4),"temp",136),
        Group(BulletinFamily.VOLVO_VECTRO2_COMMON,"PID 175","Температура масла",listOf(0,3,4),"oil",140),
        Group(BulletinFamily.VOLVO_VECTRO2_COMMON,"PID 228","Калибровка скорости",listOf(11),"network",144),
        Group(BulletinFamily.VOLVO_VECTRO2_COMMON,"PPID 86","Тормозной момент двигателя",listOf(9),"network",146),
        Group(BulletinFamily.VOLVO_VECTRO2_COMMON,"PPID 119","Высокая температура ОЖ",listOf(0),"coolant",148),
        Group(BulletinFamily.VOLVO_VECTRO2_D12BC,"PPID 122","Моторный тормоз VCB",listOf(3,4,5),"brake",151),
        Group(BulletinFamily.VOLVO_VECTRO2_D12BC,"PPID 123","EPG 2",listOf(3,4,5),"brake",153),
        Group(BulletinFamily.VOLVO_VECTRO2_COMMON,"PPID 124","EPG 1",listOf(3,4,5),"brake",155),
        Group(BulletinFamily.VOLVO_VECTRO2_D12BC,"SID 1","Насос-форсунка цилиндра 1",listOf(2,3,4,5,7,11),"injector",157),
        Group(BulletinFamily.VOLVO_VECTRO2_D12BC,"SID 2","Насос-форсунка цилиндра 2",listOf(2,3,4,5,7,11),"injector",157),
        Group(BulletinFamily.VOLVO_VECTRO2_D12BC,"SID 3","Насос-форсунка цилиндра 3",listOf(2,3,4,5,7,11),"injector",157),
        Group(BulletinFamily.VOLVO_VECTRO2_D12BC,"SID 4","Насос-форсунка цилиндра 4",listOf(2,3,4,5,7,11),"injector",157),
        Group(BulletinFamily.VOLVO_VECTRO2_D12BC,"SID 5","Насос-форсунка цилиндра 5",listOf(2,3,4,5,7,11),"injector",157),
        Group(BulletinFamily.VOLVO_VECTRO2_D12BC,"SID 6","Насос-форсунка цилиндра 6",listOf(2,3,4,5,7,11),"injector",157),
        Group(BulletinFamily.VOLVO_VECTRO2_D7C,"SID 17","Клапан отсечки топлива",listOf(3,4,5),"shutoff",161),
        Group(BulletinFamily.VOLVO_VECTRO2_D7C,"SID 20","Муфта регулирования момента впрыска",listOf(2,3,4,5,6,7,8,11),"timing",163),
        Group(BulletinFamily.VOLVO_VECTRO2_D12BC,"SID 21","Датчик положения распредвала",listOf(3,8),"cam",166),
        Group(BulletinFamily.VOLVO_VECTRO2_D7C,"SID 21","Датчик подъёма иглы первой форсунки",listOf(2),"needle",168),
        Group(BulletinFamily.VOLVO_VECTRO2_COMMON,"SID 22","Датчик оборотов коленвала",listOf(2,3,8),"crank",170),
        Group(BulletinFamily.VOLVO_VECTRO2_D7C,"SID 23","Привод рейки ТНВД",listOf(2,3,4,5,6,7,8,11),"rack",172),
        Group(BulletinFamily.VOLVO_VECTRO2_D7C,"SID 24","Датчик положения рейки ТНВД",listOf(2,13),"rackSensor",175),
        Group(BulletinFamily.VOLVO_VECTRO2_COMMON,"SID 33","Управление вентилятором",listOf(3,4,5),"fan",177),
        Group(BulletinFamily.VOLVO_VECTRO2_D7C,"SID 64","Резервный датчик оборотов",listOf(3,8),"crank",179),
        Group(BulletinFamily.VOLVO_VECTRO2_COMMON,"SID 70","Подогреватель 1",listOf(3,4,5),"relay",181),
        Group(BulletinFamily.VOLVO_VECTRO2_D12B,"SID 71","Подогреватель 2",listOf(3,4,5),"relay",183),
        Group(BulletinFamily.VOLVO_VECTRO2_COMMON,"SID 230","Выключатель холостого хода",listOf(3,4),"pedal",185),
        Group(BulletinFamily.VOLVO_VECTRO2_COMMON,"SID 231","J1939",listOf(2,9,11,12),"network",187),
        Group(BulletinFamily.VOLVO_VECTRO2_COMMON,"SID 232","Опорное питание 5 В",listOf(3,4),"power",189),
        Group(BulletinFamily.VOLVO_VECTRO2_COMMON,"SID 240","Программная память",listOf(2,12),"ecu",191),
        Group(BulletinFamily.VOLVO_VECTRO2_COMMON,"SID 250","J1587/J1708",listOf(12),"network",192),
        Group(BulletinFamily.VOLVO_VECTRO2_COMMON,"SID 253","Память данных EEPROM",listOf(2,12),"ecu",193),
        Group(BulletinFamily.VOLVO_VECTRO2_COMMON,"SID 254","EECU",listOf(2,8,9,11,12,13),"ecu",194)
    )
    private val blink=listOf(
        Blink(BulletinFamily.VOLVO_D12A_BLINK_SECONDARY,"11","Датчик акселератора","pedal"),
        Blink(BulletinFamily.VOLVO_D12A_BLINK_SECONDARY,"12","Выключатель холостого хода педали","pedal"),
        Blink(BulletinFamily.VOLVO_D12A_BLINK_SECONDARY,"13","Сигнал скорости","network"),
        Blink(BulletinFamily.VOLVO_D12A_BLINK_SECONDARY,"14","Реле питания EECU","relay"),
        Blink(BulletinFamily.VOLVO_D12A_BLINK_SECONDARY,"21","Внутренняя неисправность EECU","ecu"),
        Blink(BulletinFamily.VOLVO_D12A_BLINK_SECONDARY,"22","Ошибка программирования EECU","ecu"),
        Blink(BulletinFamily.VOLVO_D12A_BLINK_SECONDARY,"23","Температура ОЖ","coolant"),
        Blink(BulletinFamily.VOLVO_D12A_BLINK_SECONDARY,"24","Температура наддува","temp"),
        Blink(BulletinFamily.VOLVO_D12A_BLINK_SECONDARY,"25","Давление наддува","boost"),
        Blink(BulletinFamily.VOLVO_D12A_BLINK_SECONDARY,"26","Датчик распредвала","cam"),
        Blink(BulletinFamily.VOLVO_D12A_BLINK_SECONDARY,"27","Датчик коленвала","crank"),
        Blink(BulletinFamily.VOLVO_D12A_BLINK_SECONDARY,"31","Насос-форсунка цилиндра 1","injector"),
        Blink(BulletinFamily.VOLVO_D12A_BLINK_SECONDARY,"32","Насос-форсунка цилиндра 2","injector"),
        Blink(BulletinFamily.VOLVO_D12A_BLINK_SECONDARY,"33","Насос-форсунка цилиндра 3","injector"),
        Blink(BulletinFamily.VOLVO_D12A_BLINK_SECONDARY,"34","Насос-форсунка цилиндра 4","injector"),
        Blink(BulletinFamily.VOLVO_D12A_BLINK_SECONDARY,"35","Насос-форсунка цилиндра 5","injector"),
        Blink(BulletinFamily.VOLVO_D12A_BLINK_SECONDARY,"36","Насос-форсунка цилиндра 6","injector"),
        Blink(BulletinFamily.VOLVO_TD_EDC_SECONDARY,"2","Программная память EDC","ecu"),
        Blink(BulletinFamily.VOLVO_TD_EDC_SECONDARY,"3","Проверка датчика педали тормоза","brake"),
        Blink(BulletinFamily.VOLVO_TD_EDC_SECONDARY,"4","Нет сигналов оборотов генератора и ТНВД","crank"),
        Blink(BulletinFamily.VOLVO_TD_EDC_SECONDARY,"5","Датчик оборотов ТНВД","crank"),
        Blink(BulletinFamily.VOLVO_TD_EDC_SECONDARY,"6","Сигнал генератора W","power"),
        Blink(BulletinFamily.VOLVO_TD_EDC_SECONDARY,"7","Недостоверная высокая скорость от тахографа","network"),
        Blink(BulletinFamily.VOLVO_TD_EDC_SECONDARY,"8","Нет сигнала скорости","network"),
        Blink(BulletinFamily.VOLVO_TD_EDC_SECONDARY,"9","Высокая температура наддува","temp"),
        Blink(BulletinFamily.VOLVO_TD_EDC_SECONDARY,"10","Низкое показание температуры воздуха","temp"),
        Blink(BulletinFamily.VOLVO_TD_EDC_SECONDARY,"11","Высокое показание температуры воздуха","temp"),
        Blink(BulletinFamily.VOLVO_TD_EDC_SECONDARY,"12","Низкое показание температуры ОЖ","coolant"),
        Blink(BulletinFamily.VOLVO_TD_EDC_SECONDARY,"13","Высокая температура ОЖ","coolant"),
        Blink(BulletinFamily.VOLVO_TD_EDC_SECONDARY,"14","Низкое давление наддува","boost"),
        Blink(BulletinFamily.VOLVO_TD_EDC_SECONDARY,"16","Низкий сигнал педали","pedal"),
        Blink(BulletinFamily.VOLVO_TD_EDC_SECONDARY,"17","Высокий сигнал педали","pedal"),
        Blink(BulletinFamily.VOLVO_TD_EDC_SECONDARY,"19","Внутренняя связь EDC","ecu"),
        Blink(BulletinFamily.VOLVO_TD_EDC_SECONDARY,"20","Расхождение команды и положения рейки","rack"),
        Blink(BulletinFamily.VOLVO_TD_EDC_SECONDARY,"21","Рейка ТНВД: низкое положение","rackSensor"),
        Blink(BulletinFamily.VOLVO_TD_EDC_SECONDARY,"22","Рейка ТНВД: высокое положение","rackSensor"),
        Blink(BulletinFamily.VOLVO_TD_EDC_SECONDARY,"23","Внутренняя связь EDC","ecu"),
        Blink(BulletinFamily.VOLVO_TD122FS_EDC_SECONDARY,"1","Несоответствие блока EDC комплектации","ecu"),
        Blink(BulletinFamily.VOLVO_TD122FS_EDC_SECONDARY,"15","Избыточное давление наддува","boost")
    )
    // FMI definitions here are orientation only; manufacturer-specific meanings override.
    private val meanings=mapOf(0 to "Параметр выше порога",1 to "Параметр ниже порога",2 to "Недостоверность",3 to "Высокий потенциал или отсутствие сигнала",4 to "Низкий потенциал",5 to "Обрыв или низкий ток",6 to "Повышенный ток",7 to "Нет ожидаемой реакции",8 to "Нарушение сигнала",9 to "Нарушение обмена",11 to "Особое условие изготовителя",12 to "Неисправность узла или обмена",13 to "Калибровка")
    private fun condition(g:Group,fmi:Int):String=when{
        g.kind in setOf("timing","rack") -> when(fmi){2->"Плюсовая сторона замкнута на питание";3->"Нижняя сторона замкнута на питание";4->"Нижняя сторона замкнута на массу";5->"Обрыв цепи";6->"Плюсовая сторона замкнута на массу";8->"Длительный повышенный ток";else->"Особое условие управления; сверить раздел"}
        g.kind=="needle"->"Прерывистый или отсутствующий сигнал"
        g.kind=="cam"&&fmi==3->"Замыкание на питание или постоянная потеря сигнала"
        g.kind=="crank"&&fmi==3->"Замыкание на питание или постоянная потеря сигнала"
        g.kind=="rackSensor"&&fmi==13->"Положение вне калибровочных значений"
        else->meanings.getValue(fmi)+" (ориентир FMI; точное условие в руководстве)"
    }
    val entries=groups.flatMap{g->g.fmis.map{fmi->TruckBulletinCode(g.family,"MID 128 ${g.key} FMI $fmi",g.title+": "+condition(g,fmi),VECTRO)}}+blink.map{TruckBulletinCode(it.family,it.code,it.title,if(it.family==BulletinFamily.VOLVO_D12A_BLINK_SECONDARY)D12A else EDC)}
    private val checks=mapOf(
        "relay" to "Проверить реле, предохранитель, питание и управляющую цепь по схеме. Не перемыкать выводы.",
        "network" to "Проверить исходный блок, его питание, собственные ошибки, жгут и соответствующую сеть; не менять EECU по одному коду.",
        "pedal" to "Сопоставить положение и контакты холостого хода, питание и сигналы; при непредсказуемой тяге прекратить эксплуатацию.",
        "fuel" to "Проверить подачу, фильтр, воздух в системе, датчик и фактическое давление по штатной процедуре.",
        "oil" to "При низком давлении или перегреве остановить двигатель; проверить уровень, давление и охлаждение по заводской процедуре, затем цепь датчика.",
        "boost" to "Проверить герметичность впуска, показания давления и состояние турбины, разъёмы и проводку.",
        "temp" to "Сопоставить фактическую температуру с показанием, проверить разъём, жгут и теплообмен.",
        "filter" to "Проверить фильтр и впуск, каналы измерения и достоверность показаний перепада.",
        "coolant" to "При перегреве или недостатке жидкости безопасно остановить двигатель. После остывания проверить уровень, утечки, циркуляцию и цепь датчика.",
        "power" to "Проверить питание, зарядку, массы, предохранители и опорную цепь по схеме. Не переносить нормы 12 В на 24 В.",
        "brake" to "Проверить состояние тормозных сигналов, клапанов и механики по заводской процедуре. Не проверять неисправный тормоз на дороге.",
        "injector" to "Проверить конкретный цилиндр, разъём, жгут, баланс и механическое состояние. Не подавать внешнее питание на насос-форсунку.",
        "shutoff" to "Проверить клапан отсечки и цепь EB34, питание и проводку. Не обходить отсечку топлива.",
        "timing" to "На D7C проверить семиконтактный разъём насоса, цепи управления моментом впрыска EA9/EA21 и состояние насоса. Не изменять угол впрыска по одному коду.",
        "cam" to "Проверить разъём, проводку, крепление и задающий элемент распредвала; сопоставить с сигналом коленвала.",
        "needle" to "Датчик на первом цилиндре D7C. Проверить наличие впрыска, подачу топлива, цепь и сигнал. Не переносить проверку датчика распредвала D12.",
        "crank" to "Проверить крепление датчика, задающий элемент, разъём и частоту сигнала; сверить конкретный источник оборотов.",
        "rack" to "Проверить жгут и цепи EA8/EA10 по схеме D7C, состояние привода рейки. При остановке двигателя или неконтролируемой тяге прекратить эксплуатацию.",
        "rackSensor" to "Проверить положение рейки, цепь датчика, разъём и калибровку по заводской процедуре. Не регулировать рейку самостоятельно.",
        "fan" to "Проверить цепь управления и фактическую работу вентилятора; исключить самозапуск.",
        "ecu" to "Проверить питание, массу, идентификаторы и связанные DTC до решения о программировании или замене."
    )
    fun lookup(row:TruckBulletinCode):MiniRepairReference? {
        val g=groups.singleOrNull{g->g.family==row.family&&g.fmis.any{row.code=="MID 128 ${g.key} FMI $it"}}
        val bl=blink.singleOrNull{it.family==row.family&&it.code==row.code}
        if(g==null&&bl==null)return null
        val kind=g?.kind?:bl!!.kind
        val values=when{
            g?.kind=="shutoff"->listOf("Текст Group 28, раздел 162: отключённый клапан, зажигание выключено, адаптер 9998534, 1–2: 10,7 Ом; оба вывода относительно массы — разрыв. Сверить оригинал и номер детали.")
            g?.kind=="timing"->listOf("Раздел 165: семиконтактный разъём насоса, измерение со стороны насоса через J-38748, зажигание выключено, 3–4: 1,3 Ом; относительно массы — разрыв. Низкое сопротивление требует подходящего прибора.")
            g?.kind=="cam"->listOf("Раздел 167: отключённый датчик D12B/C, зажигание выключено, 1–2: 775–945 Ом; относительно массы — разрыв.")
            g?.kind=="needle"->listOf("Раздел 169: отключённый датчик D7C, зажигание выключено, 1–2: 65–165 Ом; относительно массы — разрыв. Условие DTC: обороты выше 450 об/мин, впрыск происходит, сигнал отсутствует.")
            g?.kind=="crank"&&g.key=="SID 22"->listOf("Раздел 171: отключённый датчик оборотов, зажигание выключено, 1–2: 775–945 Ом; относительно массы — разрыв. Не применять к SID 64.")
            g?.kind=="rack"->listOf("Раздел 174: на стороне насоса через J-38748, зажигание выключено, 2–7: 0,7 Ом. Другие контакты в текстовой таблице несогласованы; оригинальную схему сверить.")
            g?.kind=="rackSensor"->listOf("Раздел 176: со стороны насоса через J-38748, зажигание выключено, 5–6 и 1–6: по 20 Ом. Сверить оригинал.")
            bl?.family==BulletinFamily.VOLVO_D12A_BLINK_SECONDARY&&bl.code=="24"->listOf("Вторичный список: выше 91 °C — условие ограничения мощности, не допустимая температура.")
            bl?.family==BulletinFamily.VOLVO_TD_EDC_SECONDARY&&bl.code in setOf("9","11")->listOf("Вторичный список: выше "+(if(bl.code=="9")"90" else "100")+" °C — описанное условие, не рабочая норма.")
            else->emptyList()
        }
        val context=if(bl?.family==BulletinFamily.VOLVO_D12A_BLINK_SECONDARY&&bl.code in setOf("26","27"))"При совместных 26 и 27 проверить синхронизацию, не менять оба датчика без проверки." else if(g!=null)"Раздел ${g.page} руководства; общий смысл FMI не заменяет конкретное условие изготовителя." else "Вторичный список, код не содержит FMI; не подставлять произвольный подтип."
        return MiniRepairReference(row.family.title+". "+row.family.scope,g?.title?:bl!!.title,
            listOf("Подтвердить двигатель и ревизию EDC; сохранить исходный код. Не считать семейство установленным только по модели.",checks.getValue(kind),context,"Измерения сопротивления только после обесточивания и отсоединения. При STOP безопасно прекратить эксплуатацию."),
            values+listOf("Текстовая копия/вторичный список: оригинальные иллюстрации и распиновки не проверены. Перед измерениями сверить заводскую схему."),
            null,listOf(MiniRepairMaterial(if(g!=null)"VECTRO II Group 28, раздел "+g.page else "Вторичный список ранних кодов",row.source)),false)
    }
}
