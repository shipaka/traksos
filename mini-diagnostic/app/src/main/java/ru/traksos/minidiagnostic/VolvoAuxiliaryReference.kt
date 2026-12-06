package ru.traksos.minidiagnostic

// Exact pairs from the stated index or secondary table. No programming or live ECU support.
internal object VolvoAuxiliaryReference {
    private data class Group(val family:BulletinFamily,val key:String,val title:String,val faults:Map<Int,String>,val kind:String,val page:Int)
    private val groups=listOf(
        Group(BulletinFamily.VOLVO_MID146_GROUP87_NA,"SID 2","Датчик температуры испарителя",mapOf(3 to "Высокий сигнал или замыкание к плюсу.",4 to "Низкий сигнал или замыкание к массе."),"evap",11),
        Group(BulletinFamily.VOLVO_MID146_GROUP87_NA,"SID 5","Привод заслонки свежего воздуха и рециркуляции",mapOf(4 to "Замыкание цепи привода на низкий потенциал."),"stepper",14),
        Group(BulletinFamily.VOLVO_MID146_GROUP87_NA,"SID 6","Привод распределения воздуха",mapOf(4 to "Замыкание цепи привода на низкий потенциал."),"stepper",16),
        Group(BulletinFamily.VOLVO_MID146_GROUP87_NA,"SID 9","Привод смешивания воздуха / регулирования тепла",mapOf(4 to "Замыкание цепи привода на низкий потенциал."),"stepper",18),
        Group(BulletinFamily.VOLVO_MID146_GROUP87_NA,"SID 11","Муфта компрессора кондиционера",mapOf(4 to "Неисправность выходной цепи муфты."),"clutch",20),
        Group(BulletinFamily.VOLVO_MID146_GROUP87_NA,"SID 12","Клапан управления потоком охлаждающей жидкости",mapOf(3 to "Неисправность электрической цепи клапана."),"water",21),
        Group(BulletinFamily.VOLVO_MID146_GROUP87_NA,"SID 13","Датчик температуры теплообменника",mapOf(3 to "Высокий сигнал или замыкание к плюсу.",4 to "Низкий сигнал или замыкание к массе."),"temp",24),
        Group(BulletinFamily.VOLVO_MID146_GROUP87_NA,"SID 14","Вентилятор обдува датчика салона",mapOf(4 to "Низкое напряжение или замыкание цепи вентилятора."),"aspirator",27),
        Group(BulletinFamily.VOLVO_MID146_GROUP87_NA,"SID 15","Запрос включения вентилятора двигателя",mapOf(3 to "Неисправность цепи запроса."),"fanRequest",28),
        Group(BulletinFamily.VOLVO_MID146_GROUP87_NA,"SID 16","Шаговые приводы, фаза 1",mapOf(3 to "Замыкание фазовой линии к высокому потенциалу."),"phase",29),
        Group(BulletinFamily.VOLVO_MID146_GROUP87_NA,"SID 17","Шаговые приводы, фаза 2",mapOf(3 to "Замыкание фазовой линии к высокому потенциалу."),"phase",31),
        Group(BulletinFamily.VOLVO_MID146_GROUP87_NA,"SID 18","Шаговые приводы, фаза 3",mapOf(3 to "Замыкание фазовой линии к высокому потенциалу."),"phase",33),
        Group(BulletinFamily.VOLVO_MID146_GROUP87_NA,"SID 19","Шаговые приводы, фаза 4",mapOf(3 to "Замыкание фазовой линии к высокому потенциалу."),"phase",35),
        Group(BulletinFamily.VOLVO_MID146_GROUP87_NA,"SID 22","Датчик давления хладагента высокого контура",mapOf(3 to "Высокий сигнал или замыкание к плюсу.",4 to "Низкий сигнал или замыкание к массе."),"refrigerant",37),
        Group(BulletinFamily.VOLVO_MID146_GROUP87_NA,"SID 232","Опорное питание датчиков 5 В",mapOf(4 to "Низкое напряжение или замыкание опорной цепи."),"supply",40),
        Group(BulletinFamily.VOLVO_MID146_GROUP87_NA,"SID 250","Информационная шина J1708",mapOf(9 to "Не поступают ожидаемые сообщения."),"network",42),
        Group(BulletinFamily.VOLVO_MID146_GROUP87_NA,"PID 170","Датчик температуры салона",mapOf(3 to "Высокий сигнал или замыкание к плюсу.",4 to "Низкий сигнал или замыкание к массе."),"temp",43),
        Group(BulletinFamily.VOLVO_MID146_GROUP87_NA,"PID 171","Датчик наружной температуры",mapOf(3 to "Высокий сигнал или замыкание к плюсу.",4 to "Низкий сигнал или замыкание к массе."),"temp",46),
        Group(BulletinFamily.VOLVO_MID185_APM_SECONDARY,"PID 70","Давление контура стояночного тормоза",mapOf(0 to "Давление выше порога.",2 to "Недостоверное показание встроенного датчика."),"air",0),
        Group(BulletinFamily.VOLVO_MID185_APM_SECONDARY,"PID 84","Скорость от VECU",mapOf(2 to "Недостоверные или отсутствующие сообщения."),"network",0),
        Group(BulletinFamily.VOLVO_MID185_APM_SECONDARY,"PID 93","Крутящий момент от EECU",mapOf(2 to "Недостоверные или отсутствующие сообщения."),"network",0),
        Group(BulletinFamily.VOLVO_MID185_APM_SECONDARY,"PID 190","Обороты от EECU",mapOf(2 to "Недостоверные или отсутствующие сообщения."),"network",0),
        Group(BulletinFamily.VOLVO_MID185_APM_SECONDARY,"PID 245","Пробег от приборной панели",mapOf(2 to "Недостоверные или отсутствующие сообщения."),"network",0),
        Group(BulletinFamily.VOLVO_MID185_APM_SECONDARY,"PID 252","Дата от приборной панели",mapOf(2 to "Недостоверные или отсутствующие сообщения."),"network",0),
        Group(BulletinFamily.VOLVO_MID185_APM_SECONDARY,"SID 229","Сигнал принудительного понижения передачи",mapOf(2 to "Недостоверные или отсутствующие сообщения."),"network",0),
        Group(BulletinFamily.VOLVO_MID185_APM_SECONDARY,"SID 230","Сигнал выключателя холостого хода",mapOf(2 to "Недостоверные или отсутствующие сообщения."),"network",0),
        Group(BulletinFamily.VOLVO_MID185_APM_SECONDARY,"SID 231","J1939 APM",mapOf(2 to "Недостоверные или отсутствующие сообщения."),"network",0),
        Group(BulletinFamily.VOLVO_MID185_APM_SECONDARY,"SID 246","Сигнал тормозной педали от EBS",mapOf(2 to "Недостоверные или отсутствующие сообщения."),"network",0),
        Group(BulletinFamily.VOLVO_MID185_APM_SECONDARY,"SID 233","Внутренняя диагностика APM",mapOf(2 to "Ошибка вычислений.",8 to "Ошибка самопроверки.",12 to "Внутренний отказ."),"ecu",0),
        Group(BulletinFamily.VOLVO_MID185_APM_SECONDARY,"SID 240","Программная память APM",mapOf(2 to "Ошибка программной памяти или набора параметров.",8 to "Ошибка программной памяти или набора параметров.",9 to "Ошибка программной памяти или набора параметров.",10 to "Ошибка программной памяти или набора параметров.",11 to "Ошибка программной памяти или набора параметров.",12 to "Ошибка программной памяти или набора параметров.",14 to "Ошибка программной памяти или набора параметров."),"ecu",0),
        Group(BulletinFamily.VOLVO_MID185_APM_SECONDARY,"SID 251","Питание APM",mapOf(0 to "Напряжение выше допустимого.",1 to "Напряжение ниже допустимого.",5 to "Нарушена питающая или массовая цепь."),"power",0),
        Group(BulletinFamily.VOLVO_MID185_APM_SECONDARY,"SID 252","Калибровка APM",mapOf(14 to "Состояние самопроверки блока."),"info",0),
        Group(BulletinFamily.VOLVO_MID185_APM_SECONDARY,"SID 253","Память калибровок APM",mapOf(2 to "Ошибка сохранённых данных или внутренней памяти.",6 to "Ошибка сохранённых данных или внутренней памяти.",7 to "Ошибка сохранённых данных или внутренней памяти.",12 to "Ошибка сохранённых данных или внутренней памяти.",13 to "Ошибка сохранённых данных или внутренней памяти.",14 to "Ошибка сохранённых данных или внутренней памяти."),"ecu",0),
        Group(BulletinFamily.VOLVO_MID185_APM_SECONDARY,"SID 254","Контроллер APM",mapOf(2 to "Внутренний отказ по таблице APM.",9 to "Внутренний отказ по таблице APM.",10 to "Внутренний отказ по таблице APM.",11 to "Внутренний отказ по таблице APM.",12 to "Внутренний отказ по таблице APM."),"ecu",0),
        Group(BulletinFamily.VOLVO_MID185_APM_SECONDARY,"PPID 55","Внутренняя температура APM",mapOf(2 to "Недостоверное показание.",10 to "Температура вне диагностических пределов."),"apmTemp",0),
        Group(BulletinFamily.VOLVO_MID185_APM_SECONDARY,"PPID 258","Сигнал регулирования оборотов двигателя",mapOf(2 to "Недостоверные или отсутствующие сообщения."),"network",0),
        Group(BulletinFamily.VOLVO_MID185_APM_SECONDARY,"PPID 294","Давление контура стояночного тормоза",mapOf(8 to "Давление растёт вопреки команде клапана.",9 to "Контур не заполняется за ожидаемое время.",12 to "Низкое давление при движении."),"air",0),
        Group(BulletinFamily.VOLVO_MID185_APM_SECONDARY,"PPID 295","Сигнал фиксированной нейтрали",mapOf(2 to "Недостоверные или отсутствующие сообщения."),"network",0),
        Group(BulletinFamily.VOLVO_MID185_APM_SECONDARY,"PPID 305","Передний рабочий тормозной контур",mapOf(0 to "Давление выше порога при движении.",12 to "Давление ниже порога при движении."),"air",0),
        Group(BulletinFamily.VOLVO_MID185_APM_SECONDARY,"PPID 306","Задний рабочий тормозной контур",mapOf(0 to "Давление выше порога автоматического отключения.",12 to "Давление ниже порога при движении."),"air",0),
        Group(BulletinFamily.VOLVO_MID185_APM_SECONDARY,"PSID 1","Главный электромагнитный клапан",mapOf(3 to "Электрическая неисправность клапана.",5 to "Неисправность цепи клапана."),"airValve",0),
        Group(BulletinFamily.VOLVO_MID185_APM_SECONDARY,"PSID 2","Предохранительный / управляющий клапан (уточнить по схеме)",mapOf(3 to "Внутренняя неисправность цепи.",5 to "Неисправность клапана или цепи."),"airValve",0),
        Group(BulletinFamily.VOLVO_MID185_APM_SECONDARY,"PSID 3","Клапан APM, канал 3",mapOf(3 to "Неисправность управления или внутренней цепи; назначение уточнить по ревизии.",5 to "Неисправность управления или внутренней цепи; назначение уточнить по ревизии.",6 to "Неисправность управления или внутренней цепи; назначение уточнить по ревизии.",7 to "Неисправность управления или внутренней цепи; назначение уточнить по ревизии.",8 to "Неисправность управления или внутренней цепи; назначение уточнить по ревизии.",9 to "Неисправность управления или внутренней цепи; назначение уточнить по ревизии."),"airValve",0),
        Group(BulletinFamily.VOLVO_MID185_APM_SECONDARY,"PSID 4","Блокирующий клапан APM",mapOf(3 to "Неисправность управления клапаном; проверить применимость по схеме.",5 to "Неисправность управления клапаном; проверить применимость по схеме.",6 to "Неисправность управления клапаном; проверить применимость по схеме.",7 to "Неисправность управления клапаном; проверить применимость по схеме.",8 to "Неисправность управления клапаном; проверить применимость по схеме.",9 to "Неисправность управления клапаном; проверить применимость по схеме."),"airValve",0),
        Group(BulletinFamily.VOLVO_MID163_IMMO_SECONDARY,"PID 224","Согласование иммобилайзера с ЭБУ двигателя",mapOf(2 to "Ответ блока двигателя не соответствует ожидаемому.",12 to "Отсутствует обмен с ЭБУ двигателя."),"immobilizer",0),
        Group(BulletinFamily.VOLVO_MID163_IMMO_SECONDARY,"SID 1","Антенна иммобилайзера",mapOf(12 to "Нет сигнала антенны."),"immobilizer",0),
        Group(BulletinFamily.VOLVO_MID163_IMMO_SECONDARY,"SID 2","Транспондер ключа",mapOf(2 to "Ключ не распознан корректно.",12 to "Нет ответа транспондера."),"immobilizer",0),
        Group(BulletinFamily.VOLVO_MID163_IMMO_SECONDARY,"SID 250","J1708 иммобилайзера",mapOf(2 to "Конфликт сообщений.",12 to "Нарушение работы информационного канала."),"network",0),
        Group(BulletinFamily.VOLVO_MID163_IMMO_SECONDARY,"SID 253","Память иммобилайзера",mapOf(2 to "Ошибка памяти или программирования.",13 to "Ошибка данных ключа или памяти."),"immobilizer",0),
        Group(BulletinFamily.VOLVO_MID220_TACHO_SECONDARY,"SID 231","J1939 тахографа",mapOf(2 to "Неисправность сети.",12 to "Нет ответа VECU."),"network",0),
        Group(BulletinFamily.VOLVO_MID220_TACHO_SECONDARY,"SID 240","Программная память",mapOf(2 to "Внутренний отказ тахографа."),"tachoService",0),
        Group(BulletinFamily.VOLVO_MID220_TACHO_SECONDARY,"SID 251","Питание тахографа",mapOf(3 to "Питание вне допустимого диапазона либо прерывается.",4 to "Питание вне допустимого диапазона либо прерывается.",12 to "Питание вне допустимого диапазона либо прерывается."),"tachoPower",0),
        Group(BulletinFamily.VOLVO_MID220_TACHO_SECONDARY,"SID 252","Калибровка тахографа",mapOf(12 to "Ошибка калибровки или связи с сервисным прибором."),"tachoService",0),
        Group(BulletinFamily.VOLVO_MID220_TACHO_SECONDARY,"SID 253","Память калибровок",mapOf(2 to "Внутренний отказ памяти."),"tachoService",0),
        Group(BulletinFamily.VOLVO_MID220_TACHO_SECONDARY,"PSID 1","Сигнал скорости при выключенном зажигании",mapOf(8 to "Регистрируются импульсы скорости при выключенном зажигании."),"tachoSpeed",0),
        Group(BulletinFamily.VOLVO_MID220_TACHO_SECONDARY,"PSID 2","Регистрация данных",mapOf(2 to "Ошибка записи или прерывание сервисной связи."),"tachoService",0),
        Group(BulletinFamily.VOLVO_MID220_TACHO_SECONDARY,"PSID 3","Часы тахографа",mapOf(2 to "Ошибка времени."),"tachoService",0),
        Group(BulletinFamily.VOLVO_MID220_TACHO_SECONDARY,"PSID 4","Сигнал скорости",mapOf(2 to "Нет импульсов или нарушена цепь."),"tachoSpeed",0),
        Group(BulletinFamily.VOLVO_MID220_TACHO_SECONDARY,"PSID 6","Обмен датчика скорости",mapOf(2 to "Нарушена связь.",9 to "Нет ожидаемых данных.",12 to "Отказ датчика.",14 to "Недостоверные или отсутствующие импульсы."),"tachoSpeed",0),
        Group(BulletinFamily.VOLVO_MID220_TACHO_SECONDARY,"PSID 7","Кнопки",mapOf(7 to "Залипание или длительное нажатие."),"buttons",0),
        Group(BulletinFamily.VOLVO_MID220_TACHO_SECONDARY,"PSID 8","Принтер",mapOf(12 to "Ошибка питания или температуры печатающего узла.",14 to "Нет бумаги."),"printer",0),
        Group(BulletinFamily.VOLVO_MID220_TACHO_SECONDARY,"PSID 9","Дисплей",mapOf(12 to "Ошибка дисплея или внутренней связи."),"tachoService",0),
        Group(BulletinFamily.VOLVO_MID220_TACHO_SECONDARY,"PSID 10","Считыватель карты 1",mapOf(12 to "Ошибка чтения карты."),"card",0),
        Group(BulletinFamily.VOLVO_MID220_TACHO_SECONDARY,"PSID 11","Считыватель карты 2",mapOf(12 to "Ошибка чтения или механизма карты."),"card",0),
        Group(BulletinFamily.VOLVO_MID220_TACHO_SECONDARY,"PSID 12","Питание датчика скорости",mapOf(3 to "Нарушено питание датчика скорости.",4 to "Нарушено питание датчика скорости.",5 to "Нарушено питание датчика скорости."),"tachoSpeed",0),
        Group(BulletinFamily.VOLVO_MID220_TACHO_SECONDARY,"PSID 13","Карта водителя",mapOf(14 to "Отсутствует действительная карта при движении."),"event",0),
        Group(BulletinFamily.VOLVO_MID220_TACHO_SECONDARY,"PSID 14","Карта водителя 1",mapOf(14 to "Ошибка проверки или установки карты."),"card",0),
        Group(BulletinFamily.VOLVO_MID220_TACHO_SECONDARY,"PSID 15","Карта водителя 2",mapOf(14 to "Ошибка проверки или установки карты."),"card",0),
        Group(BulletinFamily.VOLVO_MID220_TACHO_SECONDARY,"PSID 22","Согласование датчика скорости",mapOf(14 to "Датчик не согласован с тахографом."),"tachoService",0),
        Group(BulletinFamily.VOLVO_MID220_TACHO_SECONDARY,"PSID 24","Лоток тахографа",mapOf(14 to "Лоток остался открытым."),"tray",0),
        Group(BulletinFamily.VOLVO_MID220_TACHO_SECONDARY,"PSID 25","Отсек бумаги",mapOf(14 to "Отсек открыт при операции с картой или печати."),"tray",0),
        Group(BulletinFamily.VOLVO_MID220_TACHO_SECONDARY,"PSID 26","Предупреждение о длительности движения",mapOf(14 to "Событие, а не отказ компонента."),"event",0),
        Group(BulletinFamily.VOLVO_MID220_TACHO_SECONDARY,"PSID 27","Предупреждение о длительности движения",mapOf(14 to "Событие, а не отказ компонента."),"event",0),
        Group(BulletinFamily.VOLVO_MID220_TACHO_SECONDARY,"PSID 28","Событие превышения скорости",mapOf(2 to "Превышение настроенного ограничения."),"event",0),
        Group(BulletinFamily.VOLVO_MID249_BBM_SECONDARY,"PPID 29","Дополнительная педаль акселератора",mapOf(3 to "Высокий сигнал или замыкание к плюсу.",4 to "Низкий сигнал или замыкание к массе."),"pedal",0),
        Group(BulletinFamily.VOLVO_MID249_BBM_SECONDARY,"SID 230","Выключатель холостого хода дополнительной педали",mapOf(7 to "Несогласованное состояние выключателя."),"pedal",0),
        Group(BulletinFamily.VOLVO_MID249_BBM_SECONDARY,"SID 231","J1939 BBM",mapOf(2 to "Недостоверные или отсутствующие сообщения."),"network",0),
        Group(BulletinFamily.VOLVO_MID249_BBM_SECONDARY,"SID 240","Программная память BBM",mapOf(2 to "Ошибка программы или памяти."),"ecu",0),
        Group(BulletinFamily.VOLVO_MID249_BBM_SECONDARY,"SID 250","J1708 BBM",mapOf(2 to "Недостоверные или отсутствующие сообщения."),"network",0),
        Group(BulletinFamily.VOLVO_MID249_BBM_SECONDARY,"SID 253","Память калибровок BBM",mapOf(2 to "Ошибка программирования или памяти.",14 to "Ошибка сохранённых данных."),"ecu",0),
        Group(BulletinFamily.VOLVO_MID249_BBM_SECONDARY,"PSID 1","Выход реле 1",mapOf(3 to "Высокий сигнал или замыкание к плюсу.",4 to "Низкий сигнал или замыкание к массе."),"bodyRelay",0),
        Group(BulletinFamily.VOLVO_MID249_BBM_SECONDARY,"PSID 2","Выход реле 2",mapOf(3 to "Высокий сигнал или замыкание к плюсу.",4 to "Низкий сигнал или замыкание к массе."),"bodyRelay",0),
        Group(BulletinFamily.VOLVO_MID249_BBM_SECONDARY,"PSID 9","Отбор мощности 2",mapOf(2 to "Команда и обратная связь не совпадают.",3 to "Высокий сигнал или замыкание к плюсу.",4 to "Низкий сигнал или замыкание к массе."),"pto",0),
        Group(BulletinFamily.VOLVO_MID249_BBM_SECONDARY,"PSID 10","Отбор мощности 3",mapOf(2 to "Команда и обратная связь не совпадают.",3 to "Высокий сигнал или замыкание к плюсу.",4 to "Низкий сигнал или замыкание к массе."),"pto",0),
        Group(BulletinFamily.VOLVO_MID249_BBM_SECONDARY,"PSID 11","Внешний сигнал управления",mapOf(3 to "Высокий сигнал или замыкание к плюсу.",4 to "Низкий сигнал или замыкание к массе."),"bodyRelay",0),
        Group(BulletinFamily.VOLVO_MID249_BBM_SECONDARY,"PSID 12","Выход предупреждения о неисправности двигателя",mapOf(3 to "Высокий сигнал или замыкание к плюсу.",4 to "Низкий сигнал или замыкание к массе."),"bodyRelay",0),
        Group(BulletinFamily.VOLVO_MID249_BBM_SECONDARY,"PSID 14","Вход ШИМ надстройки",mapOf(2 to "Скважность вне ожидаемого диапазона или сигнал не распознан.",8 to "Сигнал отсутствует или нарушен."),"pwm",0),
        Group(BulletinFamily.VOLVO_MID249_BBM_SECONDARY,"PSID 200","Связь BBM с EECU MID 128",mapOf(9 to "Нет ожидаемых сообщений J1939."),"network",0),
        Group(BulletinFamily.VOLVO_MID249_BBM_SECONDARY,"PSID 201","Связь BBM с VECU MID 144",mapOf(9 to "Нет ожидаемых сообщений J1939."),"network",0),
        Group(BulletinFamily.VOLVO_MID249_BBM_SECONDARY,"PSID 202","Связь BBM с панель MID 140",mapOf(9 to "Нет ожидаемых сообщений J1939."),"network",0),
        Group(BulletinFamily.VOLVO_MID249_BBM_SECONDARY,"PSID 204","Связь BBM с EBS MID 136",mapOf(9 to "Нет ожидаемых сообщений J1939."),"network",0),
        Group(BulletinFamily.VOLVO_MID249_BBM_SECONDARY,"PSID 205","Связь BBM с TECU MID 130",mapOf(9 to "Нет ожидаемых сообщений J1939."),"network",0),
        Group(BulletinFamily.VOLVO_MID249_BBM_SECONDARY,"PSID 207","Связь BBM с селектор MID 223",mapOf(9 to "Нет ожидаемых сообщений J1939."),"network",0),
        Group(BulletinFamily.VOLVO_MID249_BBM_SECONDARY,"PSID 208","Связь BBM с ECS MID 150",mapOf(9 to "Нет ожидаемых сообщений J1939."),"network",0),
        Group(BulletinFamily.VOLVO_MID249_BBM_SECONDARY,"PSID 227","Связь BBM с APM",mapOf(9 to "Нет ожидаемых сообщений J1939."),"network",0),
        Group(BulletinFamily.VOLVO_MID249_BBM_SECONDARY,"PSID 232","J1939 оборудования надстройки",mapOf(2 to "Нарушение обмена.",9 to "Нет ожидаемых сообщений."),"network",0),
        Group(BulletinFamily.VOLVO_MID249_BBM_SECONDARY,"PSID 249","Программное обеспечение BBM",mapOf(4 to "Сбой ПО или питания.",5 to "Нарушение питания.",12 to "Внутренний отказ или ошибка ПО."),"ecu",0)
    )
    private val sources=mapOf(
        BulletinFamily.VOLVO_MID146_GROUP87_NA to "https://manualzz.com/doc/54226285/volvo-trucks-mid-146-service-manual",
        BulletinFamily.VOLVO_MID185_APM_SECONDARY to "https://www.truck-manuals.net/volvo-fault-codes/mid-185/",
        BulletinFamily.VOLVO_MID163_IMMO_SECONDARY to "https://www.truck-manuals.net/volvo-fault-codes/mid-163/",
        BulletinFamily.VOLVO_MID220_TACHO_SECONDARY to "https://www.truck-manuals.net/volvo-fault-codes/mid-220/",
        BulletinFamily.VOLVO_MID249_BBM_SECONDARY to "https://www.truck-manuals.net/volvo-fault-codes/mid-249/"
    )
    private fun mid(f:BulletinFamily)=when(f){
        BulletinFamily.VOLVO_MID146_GROUP87_NA->146
        BulletinFamily.VOLVO_MID185_APM_SECONDARY->185
        BulletinFamily.VOLVO_MID163_IMMO_SECONDARY->163
        BulletinFamily.VOLVO_MID220_TACHO_SECONDARY->220
        BulletinFamily.VOLVO_MID249_BBM_SECONDARY->249
        else->error("unexpected family")
    }
    val entries=groups.flatMap{g->g.faults.map{(fmi,condition)->TruckBulletinCode(g.family,"MID ${mid(g.family)} ${g.key} FMI $fmi",g.title+": "+condition,sources.getValue(g.family))}}
    private val checks=mapOf(
        "evap" to "Проверить разъём и цепи датчика испарителя, сопоставить температуру с независимым измерением. При DTC компрессор может перейти в циклический резервный режим.",
        "stepper" to "Проверить жгут, разъём, механическое заедание заслонки и соответствие команды положению. Не принуждать заслонку к движению.",
        "phase" to "При нескольких неработающих заслонках проверить общую фазовую цепь и разъёмы, не менять все приводы сразу.",
        "clutch" to "Проверить предохранитель, разрешение кондиционирования, реле/выход и цепь муфты по схеме; не включать компрессор принудительно.",
        "water" to "Проверить команду клапана, разъём, проток и температуру; горячий контур не вскрывать.",
        "temp" to "Сопоставить температуру с независимым прибором, проверить цепь и разъём датчика; не переносить характеристику испарителя на другой датчик.",
        "aspirator" to "Проверить отверстия обдува, вентилятор и разъём датчика салона; не повреждать чувствительный элемент.",
        "fanRequest" to "Проверить запрос климатического блока и фактическую реакцию EECU/VECU, связанные ошибки вентилятора; исключить самозапуск.",
        "refrigerant" to "Сопоставить диагностическое давление со штатным сервисным оборудованием, проверить питание и сигнал; хладагент обслуживает специалист, контур не вскрывать.",
        "supply" to "Проверить общий источник 5 В и массу по схеме, исключить перегрузку со стороны датчиков; не подавать бортовое питание на вход.",
        "network" to "Проверить источник сообщения и ошибки связанных блоков, питание, разъёмы и соответствующую сеть. Не смешивать J1939 и J1708.",
        "air" to "Специалисту сравнить давление с контрольным манометром на стенде, проверить подачу, утечки, клапаны и магистрали. Не воспроизводить условие ошибки на дороге.",
        "airValve" to "Уточнить назначение клапана по заводской схеме. Проверить жгут, питание и фактическую работу пневмоконтура на стенде; не подавать питание на неизвестные выводы.",
        "apmTemp" to "Проверить фактическую температуру блока и состояние контактов, исключить перегрев и попадание влаги. Проверить активность ошибки в штатных условиях.",
        "ecu" to "Сохранить отчёт и проверить питание, массу, ревизию ПО и связанные ошибки. Программирование или замена только после подтверждения штатным инструментом.",
        "power" to "Измерить питание и падение напряжения на питающих и массовых соединениях по подтверждённой схеме; проверить АКБ, зарядку и предохранители.",
        "info" to "Уточнить режим самопроверки, активность и сопутствующие DTC; не считать информационный код доказательством отказа детали.",
        "immobilizer" to "Проверить питание, состояние штатного ключа, разъёмы и обмен блоков; при необходимости обратиться в авторизованный сервис с подтверждением права на автомобиль. Без обхода защиты.",
        "tachoPower" to "Проверить внешнее питание и контакты по утверждённой схеме; пломбированные цепи и вскрытие — только уполномоченной мастерской.",
        "tachoSpeed" to "Сопоставить сообщения скорости с другими блоками, передать проверку датчика и согласования в уполномоченную мастерскую. Не вмешиваться в пломбированную цепь.",
        "tachoService" to "Сохранить журнал и обратиться в уполномоченную мастерскую; не изменять время, калибровку или записи самостоятельно.",
        "buttons" to "Осмотреть кнопки без вскрытия корпуса, проверить их возврат; при повторении ошибки обратиться в мастерскую.",
        "printer" to "Проверить наличие подходящей бумаги и дать принтеру остыть. При повторном отказе — мастерская, без разборки.",
        "card" to "Проверить срок действия и состояние собственной карты, использовать её штатно по инструкции; при ошибке обратиться в мастерскую.",
        "tray" to "Закрыть отсек по инструкции изготовителя; не вскрывать пломбированный корпус.",
        "event" to "Это запись события; соблюдать применимый режим труда и отдыха и ограничения скорости. Не удалять записи и не считать событие отказом детали.",
        "pedal" to "Сопоставить сигнал дополнительного акселератора и состояние выключателя. Исключить непредсказуемое управление тягой; проверить питание, массу и проводку.",
        "bodyRelay" to "Уточнить оборудование надстройки по схеме, проверить реле и жгут. Исключить запуск механизмов; не перемыкать выходы.",
        "pto" to "Сопоставить команду отбора мощности и обратную связь. Зафиксировать автомобиль, исключить запуск надстройки; не обходить блокировки.",
        "pwm" to "Сверить конфигурацию входа и сигнальный интерфейс оборудования. Проверить форму сигнала штатным измерительным адаптером; не подавать внешний сигнал."
    )
    fun lookup(row:TruckBulletinCode):MiniRepairReference? {
        val g=groups.singleOrNull{g->g.family==row.family&&g.faults.keys.any{row.code=="MID ${mid(g.family)} ${g.key} FMI $it"}}?:return null
        val fmi=row.code.substringAfterLast(" ").toInt()
        val values=when(g.family){
            BulletinFamily.VOLVO_MID146_GROUP87_NA->when(g.key){
                "SID 2"->listOf(
                    if(fmi==3)"Порог регистрации DTC выше 4,86 В." else "Порог регистрации DTC ниже 0,24 В.",
                    "Стр. 13: BSB3–BSB19 через штатный измерительный адаптер, блок подключён, кондиционер работает, около 1000 об/мин: при −10 °C 3,64–3,85 В; при +20 °C 1,94–2,10 В; при +40 °C 1,06–1,18 В.",
                    "Стр. 13: сопротивление отключённого обесточенного датчика, выводы 1–2: −10 °C 14,92–15,51 кОм; +20 °C 3,37–3,53 кОм; +40 °C 1,43–1,51 кОм.")
                "SID 22"->listOf("Стр. 38: подключённый блок, зажигание включено, штатный адаптер. BSB18–BSB3: 4,5–5,5 В; BSB6–BSB3: 0,5–4,5 В. Это диапазон цепи, не нормальное давление хладагента.")
                else->emptyList()
            }
            BulletinFamily.VOLVO_MID185_APM_SECONDARY->listOfNotNull(when(g.key){
                "PID 70"->if(fmi==0)"Более 10 бар — порог регистрации DTC из вторичной таблицы, не рабочая норма." else null
                "PPID 55"->if(fmi==10)"Ниже −48 °C или выше +93 °C — порог DTC из вторичной таблицы." else null
                "PPID 294","PPID 305","PPID 306"->if(fmi==12)"Ниже 4,5 бар при скорости выше 10 км/ч — условие DTC, не допустимое давление движения; не воспроизводить на дороге." else if(g.key=="PPID 305"&&fmi==0)"Выше 14 бар при скорости выше 10 км/ч — условие DTC, не допустимое давление." else null
                else->null
            })
            BulletinFamily.VOLVO_MID249_BBM_SECONDARY->listOfNotNull(when(g.key){
                "PPID 29"->if(fmi==3)"Выше 4,3 В — порог DTC." else "Ниже 0,4 В — порог DTC."
                "PSID 14"->if(fmi==2)"Вне диапазона 5–95% — условие DTC ШИМ, не универсальный рабочий диапазон." else null
                else->null
            })
            else->emptyList()
        }
        val safe=when(g.family){
            BulletinFamily.VOLVO_MID185_APM_SECONDARY->"При STOP, низком тормозном давлении или недостоверной работе тормозов безопасно остановиться и прекратить эксплуатацию. Зафиксировать автомобиль; пневматику не вскрывать под давлением."
            BulletinFamily.VOLVO_MID220_TACHO_SECONDARY->"Сохранять учётные записи; ремонт и калибровка тахографа — уполномоченной мастерской. Не нарушать пломбы и не изменять данные."
            BulletinFamily.VOLVO_MID249_BBM_SECONDARY->"Отключить и безопасно зафиксировать надстройку; исключить случайное движение и запуск."
            else->"Перед проверкой сопротивления обесточить цепь; перед измерением напряжения сверить оригинальную схему и установленную ревизию."
        }
        val page=if(g.page>0)"Печатная страница ${g.page}, руководство Group 87" else "Таблица "+g.key
        return MiniRepairReference(g.family.title+". "+g.family.scope,g.title,
            listOf("Подтвердить установленный блок и исходный полный код, сохранить отчёт.",safe,checks.getValue(g.kind),"Не заменять компонент до локализации причины; после ремонта подтвердить работу по штатной процедуре."),
            values+listOf("Оригинальные рисунки не проверены. Числа относятся только к описанной редакции или вторичной таблице; подтвердить перед измерением."),
            null,listOf(MiniRepairMaterial(page,sources.getValue(g.family))),false)
    }
}
