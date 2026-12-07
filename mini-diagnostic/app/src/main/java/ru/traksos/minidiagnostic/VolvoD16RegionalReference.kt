package ru.traksos.minidiagnostic

// Source excerpt for D16A and observed report rows are distinct.
internal object VolvoD16RegionalReference {
    private const val D16A="https://www.scribd.com/document/1053972656/Volvo-Engine-D16A-Electrical-Fault-Tracing"
    private const val REPORT="https://www.autoequipment.com.au/image/data/pdf/Volvo%20FH16%20report.pdf"
    private val early=BulletinFamily.VOLVO_D16A_EDC_SAMPLE
    private val observations=setOf(BulletinFamily.VOLVO_FH16_2010_OPUS_ENGINE,BulletinFamily.VOLVO_FH16_2010_OPUS_INSTRUMENT,BulletinFamily.VOLVO_FH16_2010_OPUS_TRANSMISSION,BulletinFamily.VOLVO_FH16_2010_OPUS_LIGHTING,BulletinFamily.VOLVO_FH16_2010_OPUS_VECU)
    fun isObservation(family:BulletinFamily)=family in observations
    val entries=listOf(
        TruckBulletinCode(early,"2","EDC: отсутствует программирование параметров конкретного двигателя",D16A),
        TruckBulletinCode(early,"3","Проверка тормоза не завершена или неисправны контакты тормозных цепей",D16A),
        TruckBulletinCode(early,"4","Отсутствуют оба сигнала оборотов: ТНВД и генератор",D16A),
        TruckBulletinCode(early,"5","Неисправен сигнал оборотов ТНВД; резервный сигнал генератора",D16A),
        TruckBulletinCode(BulletinFamily.VOLVO_FH16_2010_OPUS_ENGINE,"MID 128 PID 98 FMI 1","Низкий сигнал уровня масла двигателя",REPORT+"#page=1"),
        TruckBulletinCode(BulletinFamily.VOLVO_FH16_2010_OPUS_ENGINE,"MID 128 PID 100 FMI 1","Низкий сигнал давления масла двигателя",REPORT+"#page=1"),
        TruckBulletinCode(BulletinFamily.VOLVO_FH16_2010_OPUS_ENGINE,"MID 128 PID 107 FMI 0","Повышенный сигнал перепада давления воздушного фильтра",REPORT+"#page=1"),
        TruckBulletinCode(BulletinFamily.VOLVO_FH16_2010_OPUS_INSTRUMENT,"MID 140 PSID 45 FMI 5","Разрыв цепи питания кнопок руля",REPORT+"#page=2"),
        TruckBulletinCode(BulletinFamily.VOLVO_FH16_2010_OPUS_INSTRUMENT,"MID 140 PSID 207 FMI 12","Нарушение связи с блоком селектора",REPORT+"#page=2"),
        TruckBulletinCode(BulletinFamily.VOLVO_FH16_2010_OPUS_TRANSMISSION,"MID 130 SID 250 FMI 9","Нарушение периодичности сообщений J1708/J1587",REPORT+"#page=2"),
        TruckBulletinCode(BulletinFamily.VOLVO_FH16_2010_OPUS_TRANSMISSION,"MID 130 PSID 27 FMI 12","Неисправность системы сцепления",REPORT+"#page=2"),
        TruckBulletinCode(BulletinFamily.VOLVO_FH16_2010_OPUS_LIGHTING,"MID 216 PSID 207 FMI 12","Нарушение связи с селектором",REPORT+"#page=3"),
        TruckBulletinCode(BulletinFamily.VOLVO_FH16_2010_OPUS_LIGHTING,"MID 216 PSID 4 FMI 6","Правая фара ближнего света: замыкание на массу",REPORT+"#page=3"),
        TruckBulletinCode(BulletinFamily.VOLVO_FH16_2010_OPUS_LIGHTING,"MID 216 PSID 24 FMI 5","Правые задние габаритные огни: разрыв цепи",REPORT+"#page=4"),
        TruckBulletinCode(BulletinFamily.VOLVO_FH16_2010_OPUS_VECU,"MID 144 PID 84 FMI 14","Скорость автомобиля: неуточнённая неисправность",REPORT+"#page=4"),
        TruckBulletinCode(BulletinFamily.VOLVO_FH16_2010_OPUS_VECU,"MID 144 PSID 212 FMI 9","Нарушение периодичности сообщений тахографа",REPORT+"#page=4"),
        TruckBulletinCode(BulletinFamily.VOLVO_FH16_2010_OPUS_VECU,"MID 144 PSID 25 FMI 1","Утечка воздуха: низкий сигнал",REPORT+"#page=4"),
        TruckBulletinCode(BulletinFamily.VOLVO_FH16_2010_OPUS_VECU,"MID 144 PPID 430 FMI 0","Регенерация осушителя: высокий сигнал",REPORT+"#page=4")
    )
    fun lookup(row:TruckBulletinCode):MiniRepairReference? {
        if(row.family!=early || row !in entries)return null
        val checks=when(row.code){
            "2"->listOf("Подтвердить D16A EDC, соответствие номера блока и комплектации; проверить историю замены и программирования.","Отсутствие параметров VSP может блокировать запуск. Восстановление штатной конфигурации только сервисом; не перепрошивать по одному коду.")
            "3"->listOf("На неподвижной зафиксированной машине с исправной пневматикой проверить завершение штатной самопроверки тормозных контактов. Код может быть информационным и не записываться в память.","Если код остаётся после штатной проверки, проверить контакты двух тормозных цепей, жгут и регулировку по заводской схеме. Не обходить блокировки; при сомнениях в тормозах не эксплуатировать автомобиль.")
            "4"->listOf("При включённом зажигании без работы двигателя код может быть временным; после запуска должен исчезнуть.","При сохранении неисправности проверить сигнал оборотов ТНВД и резервный сигнал генератора, питание и жгут по схеме. Не считать оба компонента неисправными без проверки.")
            "5"->listOf("В описанном EDC резервная оценка оборотов идёт от генератора. Проверить основной сигнал ТНВД, контакты, питание и жгут; проверить резервный канал по заводской процедуре.","Не изменять настройку насоса или регулятора по одному коду.")
            else->return null
        }
        val measurements=if(row.code=="3")listOf(
            "Текстовый фрагмент описывает адаптер 6899 и отдельные тормозные контакты: примерно 4 с нажатия педали при заряженных ресиверах — условие штатной проверки, не норматив торможения.",
            "На тестовом адаптере: цепь 11–19 при включённом зажигании, без торможения 0 В, при торможении напряжение АКБ; другая цепь 5–19 работает наоборот.",
            "При выключенном зажигании в той же процедуре 5–1: 0–20 Ом без торможения и выше 5 кОм при торможении. Это выводы адаптера, а не универсальная распиновка ЭБУ. Оригинальная схема недоступна; измерять только после её подтверждения квалифицированным специалистом."
        )else listOf("Оригинальные нормы напряжения/сопротивления и распиновки для данной цепи недоступны.")
        return MiniRepairReference(early.title+". "+early.scope,row.description,checks,
            measurements,null,listOf(MiniRepairMaterial("Electrical Fault Tracing — доступный фрагмент",D16A)),false)
    }
}
