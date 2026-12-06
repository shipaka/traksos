package ru.traksos.minidiagnostic

// Service bulletins and unverified transcription remain separate from the 2012 code table.
internal object VolvoIShiftServiceReference {
    private const val CAL="https://static.nhtsa.gov/odi/tsbs/2022/MC-10206998-0001.pdf"
    private const val X1="https://static.nhtsa.gov/odi/tsbs/2021/MC-10203895-0001.pdf"
    private const val HARNESS="https://static.nhtsa.gov/odi/tsbs/2022/MC-10207066-0001.pdf"
    private const val CCA="https://static.nhtsa.gov/odi/tsbs/2021/MC-10191659-0001.pdf"
    private const val PROTECT="https://static.nhtsa.gov/odi/tsbs/2021/MC-10203972-0001.pdf"
    private const val IMPACT="https://www.scribd.com/document/976834287/MHV2-B5LT-Transmission-Electronic-Control-Unit-TECU-Diagnostic-Trouble-Codes"
    private const val SPO="https://stpi.it.volvo.com/STPIFiles/Volvo/FactSheet/SPO2812_Eng_05_337535335.pdf"
    private const val PRESERVE="https://static.nhtsa.gov/odi/tsbs/2022/MC-10207387-0001.pdf"
    private data class Item(val family:BulletinFamily,val code:String,val title:String,val url:String,val kind:String,val page:Int)
    private val items=listOf(
        Item(BulletinFamily.VOLVO_ISHIFT_AMTF_CAL_2022,"P1061-54","Точка схватывания сцепления: требуется калибровка",CAL,"cal",1),
        Item(BulletinFamily.VOLVO_ISHIFT_AMTDF_X1_2021,"P1052-54","Калибровка цилиндра сцепления: проверка X1",X1,"x1",1),
        Item(BulletinFamily.VOLVO_ISHIFT_TECU_HARNESS_2022,"P10AE-81","TECU: применимый сценарий внутреннего жгута или механического отказа",HARNESS,"harness",1),
        Item(BulletinFamily.VOLVO_ISHIFT_TECU_HARNESS_2022,"P1058-17","Сигнал SESC: код сопутствующего сценария",HARNESS,"harness",1),
        Item(BulletinFamily.VOLVO_ISHIFT_TECU_HARNESS_2022,"P1058-18","Сигнал SESC: код сопутствующего сценария",HARNESS,"harness",1),
        Item(BulletinFamily.VOLVO_ISHIFT_CCA_2021,"P1075-38","Сцепление: запаздывание движения привода",CCA,"ccaSlow",2),
        Item(BulletinFamily.VOLVO_ISHIFT_CCA_2021,"P1075-75","Сцепление не выключается",CCA,"ccaStop",2),
        Item(BulletinFamily.VOLVO_ISHIFT_CCA_2021,"P1075-94","Самопроизвольное выключение сцепления",CCA,"ccaRelease",3),
        Item(BulletinFamily.VOLVO_ISHIFT_CCA_2021,"P1060-63","Тепловая нагрузка: условия трогания и выбранной передачи",CCA,"heat",3),
        Item(BulletinFamily.VOLVO_ISHIFT_CCA_2021,"P1060-74","Предупреждение о длительной пробуксовке",CCA,"heat",3),
        Item(BulletinFamily.VOLVO_ISHIFT_CLUTCH_PROTECTION_2021,"P1060-74","Защита сцепления: предупреждение о пробуксовке",PROTECT,"protect",1),
        Item(BulletinFamily.VOLVO_ISHIFT_IMPACT_2025_SECONDARY,"P105118","Цепь датчика положения делителя: обрыв",IMPACT,"split",2),
        Item(BulletinFamily.VOLVO_ISHIFT_IMPACT_2025_SECONDARY,"P105119","Цепь датчика положения делителя: замыкание на массу",IMPACT,"split",2),
        Item(BulletinFamily.VOLVO_ISHIFT_IMPACT_2025_SECONDARY,"P105154","Делитель: отсутствует калибровка",IMPACT,"splitCal",3),
        Item(BulletinFamily.VOLVO_ISHIFT_IMPACT_2025_SECONDARY,"P105217","Датчик положения цилиндра сцепления: высокий сигнал",IMPACT,"sensor",3),
        Item(BulletinFamily.VOLVO_ISHIFT_IMPACT_2025_SECONDARY,"P105218","Датчик положения цилиндра сцепления: низкий сигнал одного канала",IMPACT,"sensor",3),
        Item(BulletinFamily.VOLVO_ISHIFT_IMPACT_2025_SECONDARY,"P105229","Недостоверны оба сигнала положения сцепления",IMPACT,"sensor",3),
        Item(BulletinFamily.VOLVO_ISHIFT_IMPACT_2025_SECONDARY,"P105254","Цилиндр сцепления: отсутствует калибровка",IMPACT,"sensorCal",3),
        Item(BulletinFamily.VOLVO_ISHIFT_IMPACT_2025_SECONDARY,"P105262","Несогласованность прямого и инверсного сигналов",IMPACT,"sensor",4),
        Item(BulletinFamily.VOLVO_ISHIFT_IMPACT_2025_SECONDARY,"P105378","Достигнут допустимый предел износа диска",IMPACT,"wear",4),
        Item(BulletinFamily.VOLVO_ISHIFT_IMPACT_2025_SECONDARY,"P107377","Не достигается положение задней передачи",IMPACT,"gear",34),
        Item(BulletinFamily.VOLVO_ISHIFT_IMPACT_2025_SECONDARY,"P107392","Самопроизвольное выключение задней передачи",IMPACT,"gear",35),
        Item(BulletinFamily.VOLVO_ISHIFT_IMPACT_2025_SECONDARY,"P107494","Цилиндр 2/3 выходит из нейтрали без команды",IMPACT,"gear",41),
        Item(BulletinFamily.VOLVO_ISHIFT_IMPACT_2025_SECONDARY,"P107496","Вторая передача выключается самопроизвольно",IMPACT,"gear",42),
        Item(BulletinFamily.VOLVO_ISHIFT_IMPACT_2025_SECONDARY,"P107497","Не достигается положение второй передачи",IMPACT,"gear",43)
    )
    private fun source(i:Item)=if(i.url==IMPACT)i.url else i.url+"#page="+i.page
    val entries=items.map{TruckBulletinCode(it.family,it.code,it.title,source(it))}
    private val checks=mapOf(
        "cal" to "После штатного обновления AMT-F с перенесёнными действительными калибровками P1061-54 может остаться единственной ошибкой калибровки. Пустой TECU требует полного штатного процесса. Не программировать блок ради устранения кода без диагностики.",
        "x1" to "Если отказ возникает сразу после замены сцепления или программирования, сервису проверить сохранение X1 и применимость K34249333. Предусмотрены PTT 4000-07-04-01 и 4320-07-03-01, вариант B для описанного случая; при повторном отказе R1AAE передать отчёт в сервис.",
        "harness" to "Сопоставить время появления P10AE-81, P1058-17 и P1058-18. При одновременной регистрации всех трёх бюллетень предусматривает замену внутреннего ленточного жгута; отдельный P10AE-81 требует исключения механической неисправности. Не программировать TECU для устранения этой ошибки.",
        "ccaSlow" to "Проверить давление воздуха, температуру, повторяемость и историю ошибок. Одиночная регистрация может быть связана с динамикой пневмосистемы. Перед снятием оценить износ через PTT 4111-08-03-02. Решение о CCA/CVU принимать по актуальной процедуре, не по одному историческому коду.",
        "ccaStop" to "Красный STOP: безопасно остановиться, прекратить движение и организовать сервис/эвакуацию. Проверить привод, клапанный блок и питание по штатной диагностике; не принуждать механизм к включению.",
        "ccaRelease" to "Проверить люфт и состояние CCA, сигнал положения и возможное поступление воздуха через CVU после включения сцепления. При самопроизвольном изменении тяги прекратить эксплуатацию.",
        "heat" to "Сопоставить событие с условиями трогания, выбранной передачей и нагрузкой. Этот код сам по себе не обосновывает замену CCA; проверить связанные ошибки и симптомы.",
        "protect" to "Не удерживать машину на уклоне акселератором, применять тормоз по инструкции. Изолированное предупреждение о пробуксовке без иных симптомов не обосновывает замену привода. При повторении с другими ошибками провести штатную диагностику.",
        "split" to "Проверить соответствующий канал датчика делителя, разъёмы и гибкий жгут; сверить схему и ревизию.",
        "splitCal" to "Подтвердить механическое состояние делителя и исправность электрических цепей до штатной калибровки. Не обходить блокировку запуска.",
        "sensor" to "Сопоставить два канала положения, проверить питание, массу и проводку. Обозначение A13 B:11/B:12 в копии не использовать как подтверждённую распиновку.",
        "sensorCal" to "Проверить историю замены сцепления и программирования, питание и положение цилиндра; калибровка только по применимой процедуре.",
        "wear" to "Проверить фактический износ и историю калибровок. Нельзя сбрасывать значение износа без ремонта.",
        "gear" to "Проверить связанные ошибки давления, датчиков положения и клапанов, затем ход механизма, вилку, фиксаторы и зубья зацепления. При самопроизвольном выключении или включении передач не эксплуатировать автомобиль."
    )
    fun lookup(row:TruckBulletinCode):MiniRepairReference? {
        val i=items.singleOrNull{it.family==row.family&&it.code==row.code}?:return null
        val verified=i.url!=IMPACT
        val values=when(i.kind){
            "cal"->listOf("После применимого программирования и переноса калибровок — двигатель на холостом ходу минимум 30 с, удерживать тормоз, не включать передачу и не повышать обороты; при сохранении ошибки обратиться к штатной диагностике.")
            "x1"->listOf("В приложении к K34249333 для стендовой операции 4000-07-04-01 указан диапазон подачи 700–1000 кПа (7–10 бар). Это требование к данной сервисной операции, не рабочий допуск КПП.")
            "harness"->listOf("При возможности безопасного пуска и активном P10AE-81: 30–45 с холостого хода, затем повторная проверка статуса. Сохраняющийся активный код требует проверки механики.")
            "protect"->listOf("Условие предупреждения: пробуксовка более 8 с, перемещение менее 0,8 м; не воспроизводить специально.")
            "sensor"->when(i.code){
                "P105217"->listOf("Текстовая копия: один канал выше 4,5 В, другой 0,5–4,5 В; условие DTC.")
                "P105218"->listOf("Текстовая копия: один канал ниже 0,5 В, второй 0,5–4,5 В; условие DTC.")
                "P105229"->listOf("Текстовая копия: оба канала вне диапазона 0,5–4,5 В; условие DTC.")
                "P105262"->listOf("Текстовая копия: сумма сигналов ниже 4,5 В при каждом в диапазоне 0,5–4,5 В; условие DTC.")
                else->emptyList()
            }
            else->emptyList()
        }
        val materials=mutableListOf(MiniRepairMaterial(if(verified)"Volvo, сервисная статья, стр. "+i.page else "Текстовая копия IMPACT, стр. "+i.page,source(i)))
        if(i.kind=="harness")materials.add(MiniRepairMaterial("Контроль после ремонта",HARNESS+"#page=2"))
        if(i.kind=="x1")materials.add(MiniRepairMaterial("Иллюстрация адаптеров и стендовой подачи",X1+"#page=4"))
        if(i.kind=="gear"&&i.family==BulletinFamily.VOLVO_ISHIFT_IMPACT_2025_SECONDARY)materials.add(MiniRepairMaterial("Отдельное устройство Dual Clutch SPO2812; не подтверждает применимость кода",SPO+"#page=2"))
        if(verified)materials.add(MiniRepairMaterial("Сохранение DTC до программирования TECU",PRESERVE+"#page=1"))
        return MiniRepairReference(i.family.title+". "+i.family.scope,i.title,
            listOf("Подтвердить полное обозначение КПП и TECU, сохранить активные/неактивные DTC, частоту и исходные условия.","Зафиксировать автомобиль, исключить самовключение и движение; не вскрывать пневматику под давлением.",checks.getValue(i.kind),
                "Не переносить процедуру на другое поколение КПП. При неисправности, влияющей на движение, диагностика и проверка только квалифицированным специалистом."),
            values+listOf(if(verified)"Пины и номиналы сопротивлений не указаны в проверенных страницах; сверить схему по VIN." else "Оригинальные страницы и точная ревизия не подтверждены; числовые условия из текстовой копии проверить до использования."),
            null,materials,verified)
    }
}
