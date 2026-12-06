package ru.traksos.minidiagnostic

// Manual edition and secondary references remain separate. No inferred vehicle support.
internal object VolvoCabRetarderReference {
    private const val DASH="https://www.truckspares365.co.uk/hub/wp-content/uploads/2022/08/Volvo-Instrument-Cluster-Control-Module-MID-140-Diagnostic-Trouble-Code-DTC-Guide.pdf"
    private const val VECU="https://www.pdfmanual4trucks.com/volvo/mid-144-volvo-fh-vehicle-electronic-control-unit-fault-codes/"
    private const val LCM="https://www.truck-manuals.net/volvo-fault-codes/mid-216/"
    private const val RECU="https://www.truck-manuals.net/volvo-fault-codes/mid-222/"
    private data class Group(val family:BulletinFamily,val key:String,val title:String,val faults:Map<Int,String>,val kind:String,val page:Int)
    private val groups=listOf(
        Group(BulletinFamily.VOLVO_MID140_GROUP28_NA,"PID 7","Давление подъёма задней оси",mapOf(3 to "Сигнал слишком высокий.",4 to "Сигнал слишком низкий."),"susp",7),
        Group(BulletinFamily.VOLVO_MID140_GROUP28_NA,"PID 76","Давление подъёма передней оси",mapOf(3 to "Сигнал слишком высокий.",4 to "Сигнал слишком низкий."),"susp",7),
        Group(BulletinFamily.VOLVO_MID140_GROUP28_NA,"PID 116","Давление при торможении",mapOf(3 to "Сигнал слишком высокий.",4 to "Сигнал слишком низкий."),"brakePressure",9),
        Group(BulletinFamily.VOLVO_MID140_GROUP28_NA,"PID 117","Давление переднего тормозного контура",mapOf(3 to "Сигнал слишком высокий.",4 to "Сигнал слишком низкий."),"brakePressure",9),
        Group(BulletinFamily.VOLVO_MID140_GROUP28_NA,"PID 118","Давление заднего тормозного контура",mapOf(3 to "Сигнал слишком высокий.",4 to "Сигнал слишком низкий."),"brakePressure",10),
        Group(BulletinFamily.VOLVO_MID140_GROUP28_NA,"PID 77","Температура переднего ведущего моста",mapOf(5 to "Сопротивление цепи выше порога, возможен обрыв.",6 to "Сопротивление цепи ниже порога, возможное замыкание."),"tempResistance",8),
        Group(BulletinFamily.VOLVO_MID140_GROUP28_NA,"PID 78","Температура заднего моста",mapOf(5 to "Сопротивление цепи выше порога, возможен обрыв.",6 to "Сопротивление цепи ниже порога, возможное замыкание."),"tempResistance",8),
        Group(BulletinFamily.VOLVO_MID140_GROUP28_NA,"PID 171","Температура наружного воздуха",mapOf(5 to "Сопротивление цепи выше порога, возможен обрыв.",6 to "Сопротивление цепи ниже порога, возможное замыкание."),"tempResistance",10),
        Group(BulletinFamily.VOLVO_MID140_GROUP28_NA,"PID 96","Уровень топлива",mapOf(5 to "Сопротивление цепи выше порога, возможен обрыв.",6 to "Сопротивление цепи ниже порога, возможное замыкание."),"fuel",8),
        Group(BulletinFamily.VOLVO_MID140_GROUP28_NA,"PID 84","Скорость автомобиля",mapOf(9 to "Не поступают ожидаемые данные."),"network8",8),
        Group(BulletinFamily.VOLVO_MID140_GROUP28_NA,"PID 100","Давление масла двигателя",mapOf(9 to "Не поступают ожидаемые данные."),"network8",8),
        Group(BulletinFamily.VOLVO_MID140_GROUP28_NA,"PID 102","Давление наддува",mapOf(9 to "Не поступают ожидаемые данные."),"network8",9),
        Group(BulletinFamily.VOLVO_MID140_GROUP28_NA,"PID 110","Температура ОЖ двигателя",mapOf(9 to "Не поступают ожидаемые данные."),"network8",9),
        Group(BulletinFamily.VOLVO_MID140_GROUP28_NA,"PID 158","Напряжение аккумуляторов (панель 12 В)",mapOf(3 to "Сигнал слишком высокий.",4 to "Сигнал слишком низкий."),"battery12",10),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PID 84","Скорость автомобиля",mapOf(14 to "Недостоверная скорость от тахографа."),"speed",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PID 86","Заданная скорость круиз-контроля",mapOf(14 to "Потеря данных ACC."),"network",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PID 91","Положение педали акселератора",mapOf(3 to "Высокий сигнал.",4 to "Низкий сигнал.",5 to "Низкий сигнал не согласуется с контактами холостого хода.",6 to "Высокий сигнал не согласуется с контактами холостого хода.",14 to "Неисправность питающей цепи."),"pedal",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PID 150","Отбор мощности",mapOf(4 to "Низкое напряжение в отключённой цепи."),"pto",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PID 152","Перезапуск VECU",mapOf(12 to "Информация о перезапуске ПО, не самостоятельный отказ детали."),"config",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"SID 230","Выключатель холостого хода 1",mapOf(7 to "Отсутствует сигнал при отпущенной педали."),"pedal",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"SID 231","J1939 VECU",mapOf(2 to "Нарушение обмена.",12 to "Нарушение обмена или отказ блока."),"network",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"SID 250","J1708 VECU",mapOf(2 to "Ошибочные сообщения."),"network",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"SID 253","Память VECU",mapOf(2 to "Ошибка программирования или памяти.",14 to "Ошибка данных."),"config",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PPID 3","Реле стартера",mapOf(3 to "Перегрузка выхода.",4 to "Неисправность реле или цепи."),"starter",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PPID 61","Переключатель ретардера",mapOf(7 to "Неверная реакция переключателя."),"retSwitch",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PPID 69","Буферизированный сигнал холостого хода",mapOf(3 to "Расхождение с выключателем 1.",4 to "Расхождение с выключателем 1."),"pedal",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PPID 70","Питание выключателей педалей",mapOf(4 to "Снижено напряжение общего питания."),"supply",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PPID 71","Питание переключателей ретардера и круиз-контроля",mapOf(4 to "Снижено напряжение общего питания."),"supply",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PPID 72","Питание датчика акселератора и переключателя ретардера",mapOf(3 to "Сигнал слишком высокий.",4 to "Сигнал слишком низкий."),"supply",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PPID 73","Питание датчика давления и Dynafleet",mapOf(3 to "Сигнал слишком высокий.",4 to "Сигнал слишком низкий."),"supply",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PPID 74","Управление реле K2 питания EECU/VECU",mapOf(3 to "Сигнал слишком высокий.",4 to "Сигнал слишком низкий."),"relay",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PPID 75","Блокировка диапазона КПП",mapOf(3 to "Сигнал слишком высокий.",4 to "Сигнал слишком низкий."),"range",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PPID 76","Реле тормоза",mapOf(3 to "Повышенное напряжение управления."),"relayBrake",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PPID 79","Обратная связь блокировки диапазона",mapOf(3 to "Сигнал слишком высокий.",4 to "Сигнал слишком низкий."),"range",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PSID 1","Кнопки ретардера",mapOf(7 to "Противоречивые команды SET."),"retSwitch",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PSID 2","Выключатель холостого хода 2",mapOf(7 to "Нет сигнала при отпущенной педали."),"pedal",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PSID 3","Выключатель холостого хода 3",mapOf(7 to "Нет ожидаемого сигнала дополнительной педали."),"pedal",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PSID 4","Рычаг ретардера",mapOf(3 to "Сигнал слишком высокий.",4 to "Сигнал слишком низкий."),"retSwitch",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PSID 5","Датчик педали тормоза",mapOf(7 to "Недостоверная реакция датчика."),"relayBrake",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PSID 7","Реле второго порога скорости",mapOf(3 to "Сигнал слишком высокий.",4 to "Сигнал слишком низкий."),"relay",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PSID 8","Нейтраль КПП",mapOf(2 to "Запрошенное и фактическое состояние не совпадают.",3 to "Состояние нейтрали не изменяется.",4 to "Нарушение сигнала нейтрали."),"range",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PSID 10","Реле K41 заднего хода",mapOf(3 to "Сигнал слишком высокий.",4 to "Сигнал слишком низкий."),"relay",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PSID 11","Реле K42 стоп-сигналов",mapOf(3 to "Сигнал слишком высокий.",4 to "Сигнал слишком низкий."),"relayBrake",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PSID 14","Datamax",mapOf(2 to "Общая ошибка."),"config",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PSID 19","Состояние стояночного тормоза K15",mapOf(3 to "Сигнал слишком высокий.",4 to "Сигнал слишком низкий."),"relayBrake",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PSID 20","Сигнал отбора мощности",mapOf(3 to "Сигнал слишком высокий.",4 to "Сигнал слишком низкий."),"pto",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PSID 23","Регенерация осушителя",mapOf(3 to "Сигнал слишком высокий.",4 to "Сигнал слишком низкий."),"air",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PSID 24","Управление компрессором через осушитель",mapOf(3 to "Сигнал слишком высокий.",4 to "Сигнал слишком низкий."),"air",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PSID 25","Утечка воздуха",mapOf(1 to "Расход воздуха превышает ожидаемый."),"air",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PSID 200","Связь VECU: EECU MID 128",mapOf(9 to "Не поступают ожидаемые данные."),"network",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PSID 206","Связь VECU: RECU MID 222",mapOf(9 to "Не поступают ожидаемые данные."),"network",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PSID 207","Связь VECU: селектор MID 223",mapOf(9 to "Не поступают ожидаемые данные."),"network",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PSID 212","Связь VECU: тахограф MID 220",mapOf(9 to "Потеря сообщений.",14 to "Потеря сообщений."),"network",0),
        Group(BulletinFamily.VOLVO_MID144_FH_SECONDARY,"PSID 230","Программный сбой",mapOf(12 to "Перезапуск после ошибки ПО."),"config",0),
        Group(BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY,"PSID 1","Дальний свет слева",mapOf(5 to "Недостаточная нагрузка или обрыв.",6 to "Перегрузка или замыкание."),"lamp",0),
        Group(BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY,"PSID 2","Ближний свет слева",mapOf(5 to "Недостаточная нагрузка или обрыв.",6 to "Перегрузка или замыкание."),"lamp",0),
        Group(BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY,"PSID 3","Дальний свет справа",mapOf(5 to "Недостаточная нагрузка или обрыв.",6 to "Перегрузка или замыкание."),"lamp",0),
        Group(BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY,"PSID 4","Ближний свет справа",mapOf(5 to "Недостаточная нагрузка или обрыв.",6 to "Перегрузка или замыкание."),"lamp",0),
        Group(BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY,"PSID 5","Передние противотуманные фары",mapOf(5 to "Недостаточная нагрузка или обрыв.",6 to "Перегрузка или замыкание."),"lamp",0),
        Group(BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY,"PSID 6","Задний противотуманный свет",mapOf(5 to "Недостаточная нагрузка или обрыв.",6 to "Перегрузка или замыкание."),"lamp",0),
        Group(BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY,"PSID 7","Прожектор",mapOf(5 to "Недостаточная нагрузка или обрыв.",6 to "Перегрузка или замыкание."),"lamp",0),
        Group(BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY,"PSID 8","Задний ход тягача",mapOf(5 to "Недостаточная нагрузка или обрыв.",6 to "Перегрузка или замыкание."),"lamp",0),
        Group(BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY,"PSID 9","Задний ход прицепа",mapOf(3 to "Высокое напряжение выхода.",4 to "Низкое напряжение выхода.",5 to "Недостаточная нагрузка или обрыв.",6 to "Перегрузка или замыкание."),"lamp",0),
        Group(BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY,"PSID 10","Стоп-сигнал тягача слева",mapOf(5 to "Недостаточная нагрузка или обрыв.",6 to "Перегрузка или замыкание."),"lamp",0),
        Group(BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY,"PSID 11","Стоп-сигнал тягача справа",mapOf(5 to "Недостаточная нагрузка или обрыв.",6 to "Перегрузка или замыкание."),"lamp",0),
        Group(BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY,"PSID 12","Стоп-сигналы прицепа",mapOf(5 to "Недостаточная нагрузка или обрыв.",6 to "Перегрузка или замыкание."),"lamp",0),
        Group(BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY,"PSID 13","Передний поворотник слева",mapOf(5 to "Недостаточная нагрузка или обрыв.",6 to "Перегрузка или замыкание.",12 to "Недостаточная нагрузка в режиме контроля."),"lamp",0),
        Group(BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY,"PSID 14","Передний поворотник справа",mapOf(5 to "Недостаточная нагрузка или обрыв.",6 to "Перегрузка или замыкание.",12 to "Недостаточная нагрузка в режиме контроля."),"lamp",0),
        Group(BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY,"PSID 15","Задний поворотник тягача слева",mapOf(5 to "Недостаточная нагрузка или обрыв.",6 to "Перегрузка или замыкание."),"lamp",0),
        Group(BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY,"PSID 16","Задний поворотник тягача справа",mapOf(5 to "Недостаточная нагрузка или обрыв.",6 to "Перегрузка или замыкание."),"lamp",0),
        Group(BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY,"PSID 17","Поворотник прицепа слева",mapOf(5 to "Недостаточная нагрузка или обрыв.",6 to "Перегрузка или замыкание."),"lamp",0),
        Group(BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY,"PSID 18","Поворотник прицепа справа",mapOf(5 to "Недостаточная нагрузка или обрыв.",6 to "Перегрузка или замыкание."),"lamp",0),
        Group(BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY,"PSID 19","Реле прерывистого стеклоочистителя K07",mapOf(3 to "Сигнал слишком высокий.",4 to "Сигнал слишком низкий."),"relay",0),
        Group(BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY,"PSID 20","Подсветка приборов",mapOf(3 to "Сигнал слишком высокий.",4 to "Сигнал слишком низкий."),"lampVoltage",0),
        Group(BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY,"PSID 21","Габаритные фонари",mapOf(3 to "Высокое напряжение выхода."),"lampVoltage",0),
        Group(BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY,"SID 231","J1939 LCM",mapOf(2 to "Нарушен обмен."),"network",0),
        Group(BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY,"SID 240","Программная память",mapOf(2 to "Неиспользуемое или некорректное ПО."),"config",0),
        Group(BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY,"SID 250","J1708 LCM",mapOf(2 to "Недостоверные сообщения.",3 to "Замыкание линии на плюс.",4 to "Замыкание линии на массу.",9 to "Потеря сообщений."),"network",0),
        Group(BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY,"SID 253","Память калибровок",mapOf(2 to "Ошибка ПО.",12 to "Внутренний отказ.",13 to "Ошибка калибровки."),"config",0),
        Group(BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY,"SID 254","Контроллер LCM",mapOf(12 to "Внутренний отказ."),"config",0),
        Group(BulletinFamily.VOLVO_MID222_RETARDER_SECONDARY,"PID 110","Температура охлаждающей жидкости ретардера",mapOf(0 to "Перегрев.",4 to "Низкий сигнал цепи.",5 to "Электрическая неисправность сигнала.",13 to "Возможный отказ контроллера."),"heat",0),
        Group(BulletinFamily.VOLVO_MID222_RETARDER_SECONDARY,"PID 119","Давление ОЖ ретардера",mapOf(0 to "Повышенное показание.",3 to "Высокий сигнал.",4 to "Низкий сигнал."),"pressure",0),
        Group(BulletinFamily.VOLVO_MID222_RETARDER_SECONDARY,"PID 120","Температура масла ретардера",mapOf(0 to "Перегрев.",4 to "Низкий сигнал цепи.",5 to "Электрическая неисправность сигнала.",13 to "Возможный отказ контроллера."),"heat",0),
        Group(BulletinFamily.VOLVO_MID222_RETARDER_SECONDARY,"PID 158","Питание RECU",mapOf(0 to "Повышенное напряжение.",1 to "Пониженное напряжение после пуска."),"power",0),
        Group(BulletinFamily.VOLVO_MID222_RETARDER_SECONDARY,"SID 2","ШИМ-клапан ретардера",mapOf(3 to "Замыкание на высокий потенциал.",4 to "Замыкание на низкий потенциал.",5 to "Обрыв.",6 to "Повышенный ток / замыкание."),"valve",0),
        Group(BulletinFamily.VOLVO_MID222_RETARDER_SECONDARY,"SID 221","Питание датчика давления",mapOf(1 to "Неисправность датчика или цепи.",3 to "Повышенное напряжение.",4 to "Возможный отказ RECU."),"supply",0),
        Group(BulletinFamily.VOLVO_MID222_RETARDER_SECONDARY,"SID 231","J1939 RECU",mapOf(2 to "Ошибки обмена."),"network",0),
        Group(BulletinFamily.VOLVO_MID222_RETARDER_SECONDARY,"SID 240","Память ПО RECU",mapOf(2 to "Ошибка ПО."),"config",0),
        Group(BulletinFamily.VOLVO_MID222_RETARDER_SECONDARY,"SID 250","J1708 RECU",mapOf(2 to "Ошибочные сообщения.",4 to "Замыкание линии на массу.",9 to "Пропущенные сообщения."),"network",0),
        Group(BulletinFamily.VOLVO_MID222_RETARDER_SECONDARY,"SID 253","Память EEPROM",mapOf(2 to "Ошибка ПО."),"config",0),
        Group(BulletinFamily.VOLVO_MID222_RETARDER_SECONDARY,"PPID 30","Калибровка клапана",mapOf(13 to "Недостоверная калибровка."),"config",0),
        Group(BulletinFamily.VOLVO_MID222_RETARDER_SECONDARY,"PPID 31","Давление воздуха ретардера",mapOf(0 to "Превышено давление.",3 to "Высокий сигнал.",5 to "Обрыв или замыкание на массу."),"pressure",0),
        Group(BulletinFamily.VOLVO_MID222_RETARDER_SECONDARY,"PPID 34","Внутреннее питание 12 В",mapOf(0 to "Высокое напряжение.",1 to "Низкое напряжение."),"supply",0),
        Group(BulletinFamily.VOLVO_MID222_RETARDER_SECONDARY,"PPID 54","Питание датчика давления 5 В",mapOf(0 to "Высокое напряжение.",1 to "Низкое напряжение."),"supply",0),
        Group(BulletinFamily.VOLVO_MID222_RETARDER_SECONDARY,"PPID 55","Температура блока ретардера",mapOf(0 to "Перегрев блока."),"heat",0),
        Group(BulletinFamily.VOLVO_MID222_RETARDER_SECONDARY,"PPID 210","Клапан ретардера",mapOf(3 to "Замыкание на плюс.",5 to "Обрыв.",6 to "Замыкание на массу."),"valve",0),
        Group(BulletinFamily.VOLVO_MID222_RETARDER_SECONDARY,"PSID 1","Реле питания K05",mapOf(3 to "Замыкание управляющей цепи на плюс.",6 to "Замыкание на массу или отказ реле."),"relay",0),
        Group(BulletinFamily.VOLVO_MID222_RETARDER_SECONDARY,"PSID 201","Связь J1939 с VECU MID 144",mapOf(9 to "Не поступают ожидаемые данные."),"network",0),
        Group(BulletinFamily.VOLVO_MID222_RETARDER_SECONDARY,"PSID 204","Связь J1939 с EBS MID 136",mapOf(9 to "Не поступают ожидаемые данные."),"network",0),
        Group(BulletinFamily.VOLVO_MID222_RETARDER_SECONDARY,"PSID 254","Сигнал DIEE",mapOf(3 to "Замыкание сигнала на высокий потенциал."),"unknown",0)
    )
    private fun mid(f:BulletinFamily)=when(f){
        BulletinFamily.VOLVO_MID140_GROUP28_NA->140
        BulletinFamily.VOLVO_MID144_FH_SECONDARY->144
        BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY->216
        BulletinFamily.VOLVO_MID222_RETARDER_SECONDARY->222
        else->error("unexpected family")
    }
    private fun source(g:Group)=when(g.family){
        BulletinFamily.VOLVO_MID140_GROUP28_NA->DASH+"#page="+(g.page+1)
        BulletinFamily.VOLVO_MID144_FH_SECONDARY->VECU
        BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY->LCM
        BulletinFamily.VOLVO_MID222_RETARDER_SECONDARY->RECU
        else->error("unexpected family")
    }
    val entries=groups.flatMap{g->g.faults.map{(fmi,condition)->TruckBulletinCode(g.family,"MID ${mid(g.family)} ${g.key} FMI $fmi",g.title+": "+condition,source(g))}}
    private val lampThresholds=mapOf(
        "PSID 1" to ("0,1" to "3,1"),
        "PSID 2" to ("0,1" to "3,1"),
        "PSID 3" to ("0,1" to "3,1"),
        "PSID 4" to ("0,1" to "3,1"),
        "PSID 5" to ("0,5" to "5,8"),
        "PSID 6" to ("0,1" to "3,5"),
        "PSID 7" to ("0,5" to "5,8"),
        "PSID 8" to ("0,5" to "2,25"),
        "PSID 9" to ("0,1" to "5,8"),
        "PSID 10" to ("0,1" to "1,8"),
        "PSID 11" to ("0,1" to "1,8"),
        "PSID 12" to ("0,5" to "10,5"),
        "PSID 13" to ("0,1" to "1,7"),
        "PSID 14" to ("0,1" to "1,7"),
        "PSID 15" to ("0,1" to "2,6"),
        "PSID 16" to ("0,1" to "2,6"),
        "PSID 17" to ("0,5" to "5,2"),
        "PSID 18" to ("0,5" to "5,2")
    )
    private val checks=mapOf(
        "susp" to "Сверить канал оси, жгут и фактическое давление. Не находиться под кузовом на пневмобаллонах; использовать механические опоры.",
        "brakePressure" to "При недостоверном давлении не эксплуатировать автомобиль до подтверждения безопасности. Сравнить давление с контрольным манометром на стенде и проверить цепь датчика.",
        "tempResistance" to "Проверить разъём и жгут, измерить сопротивление отсоединённого датчика после обесточивания; норму при данной температуре сверить по номеру детали.",
        "fuel" to "Сравнить фактический уровень и показания, осмотреть разъём бака и жгут; исключить искры и повреждение бака.",
        "network8" to "Проверить наличие параметра у передающего блока и связанные сетевые DTC; не заменять датчик по ошибке приёма данных панелью.",
        "network" to "Проверить питание передающего блока, связанные DTC и линию указанного протокола по схеме.",
        "battery12" to "Сравнить напряжение на аккумуляторе и панели, проверить зарядку, питание и массу.",
        "speed" to "Сопоставить скорость в тахографе, VECU и ABS на стенде; проверить линию источника.",
        "pedal" to "Сравнить сигнал датчика и состояния контактов педали. Проверить общий источник, массу, жгут и плавность сигнала. Не эксплуатировать при непредсказуемом управлении тягой.",
        "pto" to "Проверить условия включения отбора мощности, питание, клапан и обратную связь. Исключить запуск навесного оборудования.",
        "config" to "Сохранить отчёт, проверить питание, идентификаторы ПО и аппаратную ревизию. Программирование только штатным инструментом специалистом.",
        "starter" to "Проверить разрешение пуска, питание, предохранитель, реле и управляющую цепь. Не обходить блокировки запуска.",
        "retSwitch" to "Сравнить положение рычага и состояния кнопок, проверить питание, массу и жгут. Не проверять неисправный ретардер на дороге.",
        "supply" to "Проверить общий источник, массу и потребителей по схеме; не подавать бортовое напряжение на сигнальные цепи.",
        "relay" to "Проверить реле, управляющую цепь, контакты и питание по схеме, без перемыкания выводов.",
        "range" to "Сопоставить выбранную передачу, состояние нейтрали и фактическое положение механизма. Зафиксировать автомобиль, исключить движение.",
        "relayBrake" to "Проверить фактическое состояние тормоза и электрические сигналы. При неполадке тормозов или обязательных стоп-сигналов не эксплуатировать автомобиль.",
        "air" to "Проверить утечки, осушитель, компрессор и управление по схеме. При низком давлении остановиться; линии не вскрывать под давлением.",
        "lamp" to "Проверить указанную лампу, её номинальную мощность, разъём, массу и жгут. При отсутствии обязательного света не эксплуатировать автомобиль в требующих его условиях. Не добавлять резисторы для обхода контроля.",
        "lampVoltage" to "Проверить выход и фактическое освещение по схеме; исключить замыкание и перегрузку.",
        "heat" to "При перегреве прекратить использование ретардера и безопасно остановиться. После остывания проверить теплообменник, уровни жидкостей, циркуляцию и цепь датчика. Не открывать горячую систему.",
        "pressure" to "Проверить контур, магистрали и разъём. Сопоставить показания с контрольным прибором по заводской процедуре. Не вскрывать горячие или находящиеся под давлением линии.",
        "power" to "Проверить питание, зарядку, предохранитель, массу и падение напряжения под нагрузкой.",
        "valve" to "Проверить питание, проводку и управляющий выход по схеме. Не подавать питание на ШИМ-выход; функциональная проверка только в сервисе.",
        "unknown" to "Уточнить назначение сигнала по заводской схеме этой ревизии; проверить жгут, не заменять блок без локализации."
    )
    fun lookup(row:TruckBulletinCode):MiniRepairReference? {
        val g=groups.singleOrNull{g->g.family==row.family&&g.faults.keys.any{row.code=="MID ${mid(g.family)} ${g.key} FMI $it"}}?:return null
        val fmi=row.code.substringAfterLast(" ").toInt()
        val threshold=when(g.family){
            BulletinFamily.VOLVO_MID140_GROUP28_NA->when(g.kind){
                "susp","brakePressure"->if(fmi==3)"Сигнал выше 5 В" else "Сигнал ниже 0,25 В"
                "tempResistance"->if(g.key=="PID 171"){if(fmi==5)"Сопротивление выше 25 кОм" else "Сопротивление ниже 25 Ом"}else{if(fmi==5)"Сопротивление выше 100 кОм" else "Сопротивление ниже 10 Ом"}
                "fuel"->if(fmi==5)"Сопротивление выше 1 кОм" else "Сопротивление ниже 20 Ом"
                "network8"->"Отсутствие сигнала более 8 секунд"
                "battery12"->if(fmi==3)"Выше 15 В только для средней/старшей панели" else "Ниже 11 В только для средней/старшей панели"
                else->null
            }
            BulletinFamily.VOLVO_MID144_FH_SECONDARY->when(g.key){
                "PID 91"->when(fmi){3->"Выше 4,3 В";4->"Ниже 0,4 В";else->null}
                "PPID 70","PPID 71"->"Ниже 3 В"
                "PPID 72","PPID 73"->if(fmi==3)"Выше 5,3 В" else "Ниже 4,7 В"
                "PSID 4"->if(fmi==3)"Выше 4,8 В" else "Ниже 0,2 В"
                else->null
            }
            BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY->when(fmi){
                5->lampThresholds[g.key]?.let{"Ток ниже ${it.first} А"}
                6->lampThresholds[g.key]?.let{"Ток выше ${it.second} А"}
                12->if(g.key in setOf("PSID 13","PSID 14"))"Ток ниже 1,2 А" else null
                4->if(g.key in setOf("PSID 9","PSID 19","PSID 20"))"Выход ниже 2 В" else null
                3->if(g.key=="PSID 20")"Выход выше 26 В" else null
                else->null
            }
            BulletinFamily.VOLVO_MID222_RETARDER_SECONDARY->when(g.key){
                "PID 119"->when(fmi){0->"Сигнал 3,6–4,6 В при указанном условии";3->"Сигнал выше 4,6 В";4->"Сигнал ниже 0,4 В";else->null}
                "PID 158"->if(fmi==0)"Выше 33 В" else "Ниже 18 В в течение нескольких секунд после пуска"
                "SID 221"->if(fmi==3)"Выше 5,5 В" else null
                "PPID 31"->if(fmi==0)"Выше 4,6 бар" else null
                else->null
            }
            else->null
        }
        val verified=g.family==BulletinFamily.VOLVO_MID140_GROUP28_NA
        val extra=when {
            g.family==BulletinFamily.VOLVO_MID222_RETARDER_SECONDARY->"Ретардер не заменяет рабочий тормоз; при нарушении торможения или STOP прекратить эксплуатацию. Проверки на стенде специалистом."
            g.family==BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY->"Порог нагрузки зависит от ревизии LCM и типа ламп; не переносить на LED, 12 В или другой блок."
            else->"При красном STOP или недостоверных критичных показаниях безопасно остановиться и подтвердить исправность."
        }
        return MiniRepairReference(g.family.title+". "+g.family.scope,g.title,
            listOf("Подтвердить установленный блок, VIN, схему и активность ошибки.",checks.getValue(g.kind),extra,"Не менять деталь до локализации. Сопротивление проверять только после обесточивания; номера выводов сверить по оригиналу."),
            listOfNotNull(threshold?.let{"Порог DTC: $it. Не рабочий допуск."},if(verified)"Печатная страница ${g.page} проверена; нормы и пины вне таблицы не подтверждены." else "Вторичная таблица: сверить оригинал и установленное исполнение до измерений."),
            null,listOf(MiniRepairMaterial(if(verified)"Volvo Group 28, стр. ${g.page}" else "Таблица "+g.key,source(g))),verified)
    }
}
