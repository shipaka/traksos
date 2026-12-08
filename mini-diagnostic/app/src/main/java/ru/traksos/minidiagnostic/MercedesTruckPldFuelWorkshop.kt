package ru.traksos.minidiagnostic

// WIS TC procedures: selected truck/bus BM, not all OM457 or OM460.
// HTML tables reviewed in English and German for return flow; no diagram image reviewed.
// Read-only reference; no executable diagnostics or control commands.
internal object MercedesTruckPldFuelWorkshop {
    private const val WIS="https://emdi.app/en/documents/"
    private const val TRAINING="https://www.scribd.com/document/551204427/Actros-MPII-Basic-Training"
    private val bm958=setOf("958.431","958.433","958.434","958.441","958.443","958.444",
        "958.451","958.452","958.453","958.454","958.461","958.471","958.472","958.478")
    private val bm457= bm958+setOf("695.023","695.053","934.241","934.251")
    private val bm460=setOf("934.241","934.251","938.142")
    // Narrow numeric table scope to 457.9xx and exact 460.984; no wildcard series fallback.
    fun tcApplies(model:String?,engine:String?):Boolean {
        val m=model?.trim()?:return false
        val e=engine?.trim()?:return false
        return (m in bm457 && e.matches(Regex("457\\.9[0-9]{2}"))) || (m in bm460 && e=="460.984")
    }
    data class Limit(val id:String,val name:String,val condition:String,val min:Double,val max:Double,
        val unit:String,val document:String)
    private val tcLimits=listOf(
        Limit("PRESS_IDLE","Давление после фильтра","560 об/мин",1.8,2.8,"бар","ar0715b200002tc"),
        Limit("PRESS_GOV","Давление после фильтра","2080 об/мин, регулируемые обороты",6.2,7.2,"бар","ar0715b200002tc"),
        Limit("SUCTION","Относительное давление на входе насоса","2080 об/мин, штатная точка измерения",-0.30,-0.15,"бар","ar0715b200005tc"),
        Limit("LEAK_TEST","Испытательное давление низкого контура","Только специальная оснастка и метод WIS, 5 мин",5.0,5.0,"бар","ar0715b200004tc"),
        Limit("LEAK_DROP","Падение давления","После 5 минут при заданном испытательном давлении",0.0,0.0,"бар","ar0715b200004tc")
    )
    fun limits(model:String?,engine:String?):List<Limit> = if(tcApplies(model,engine))tcLimits else emptyList()
    data class Observation(val name:String,val value:String,val limitation:String,val source:String)
    val returnFlowObservation=Observation("Обратный поток к баку","1,1–1,5 / 2,2–2,8",
        "AR07.15-B-2000-03TC: в заголовке таблицы л/мин, но в графе единиц bar и в немецком оригинальном тексте отображается то же расхождение. Числа только для сверки с оригинальной таблицей BE47.00-B-1002-01A, не использовать для автоматической оценки. 560 об/мин 60 с; 2080 об/мин 30 с.",
        "ar0715b200003tc")
    data class Torque(val id:String,val location:String,val nm:Int,val document:String)
    private val tcTorques=listOf(
        Torque("BA47.25-B-1004-01A","Полый болт топливной линии в корпусе фильтра (не любой штуцер)",50,"ar0715b200002tc"),
        Torque("BA47.25-B-1009-01A","Полый болт линии теплообменника",50,"ar0715b200005tc"),
        Torque("BA47.25-B-1017-01A","Полый болт ветви FLA в указанном исполнении",15,"ar0715b200004tc")
    )
    fun torques(model:String?,engine:String?)=if(tcApplies(model,engine))tcTorques else emptyList()
    data class Component(val id:String,val name:String,val location:String)
    // Original summary of training legend 08/03 pp121–123, not physical pin numbers.
    val actrosTrainingComponents=listOf(
        Component("1","Бак","Шасси"),
        Component("1.1","Сетка забора","Ветвь от бака"),
        Component("2","Предфильтр с ручной подкачкой","Всасывающая линия"),
        Component("3.1","Соединительный клапан подачи","Линия подачи"),
        Component("3.2","Соединительный клапан обратки","Обратная линия"),
        Component("4","Теплообменник топлива","Перед подкачивающим насосом"),
        Component("5","Подкачивающий насос KFP","На двигателе"),
        Component("5.1","Ограничитель давления","Ветвь насоса"),
        Component("6","Основной фильтр","Низкое давление"),
        Component("6.1","Слив фильтра","Корпус фильтра"),
        Component("6.2","Постоянное развоздушивание","Корпус фильтра"),
        Component("7","Форсунка с держателем","Головка цилиндра"),
        Component("8","Индивидуальные насосные секции","Блок двигателя, по цилиндрам"),
        Component("9","Штуцер с калиброванным каналом","Низконапорный контур"),
        Component("10","Перепускной клапан","Низконапорный контур двигателя"),
        Component("10.1","Дроссель перепускного клапана","Внутри клапана"),
        Component("11.1","Подающий переход","Рама"),
        Component("11.2","Возвратный переход","Рама"),
        Component("12","Дроссель ветви FLA","При наличии пламенного пуска"),
        Component("B10","Датчик температуры топлива","На двигателе, точку уточнить"),
        Component("R3","Свеча пламенного пуска","Опция FLA"),
        Component("Y5","Клапан пламенного пуска","Опция FLA")
    )
    fun trainingApplies(series:Int?,engine:String?)=series in setOf(930,932,933,934) &&
        (engine?.matches(Regex("541\\.9[0-9]{2}"))==true ||
            (series!=933 && engine?.matches(Regex("542\\.9[0-9]{2}"))==true))
    fun trainingComponents(series:Int?,engine:String?)=if(trainingApplies(series,engine))actrosTrainingComponents else emptyList()
    data class ValveEdition(val nominalBar:Double,val condition:String)
    fun trainingOverflow(series:Int?,engine:String?,endNumber:Int?,editionConfirmed:Boolean):ValveEdition? {
        if(!editionConfirmed || !trainingApplies(series,engine) || endNumber==null || endNumber<=0)return null
        return if(endNumber<=92407)ValveEdition(2.0,"до 092407 включительно; учебная редакция 08/03")
        else ValveEdition(2.65,"от 092408; учебная редакция 08/03")
    }
    fun blueTecApplies(series:Int?,engine:String?,code:String?):Boolean {
        if(code !in setOf("MS4","MS5"))return false
        if(trainingApplies(series,engine))return true
        return series in setOf(940,942,943,944) && engine?.matches(Regex("457\\.9[0-9]{2}"))==true
    }
    data class Card(val id:String,val title:String,val checks:List<String>,val documents:List<String>)
    private fun tc(id:String,title:String,check:String,vararg doc:String)=Card(id,title,listOf(check),doc.toList())
    private val tcCards=listOf(
        tc("TC01","Топливное давление ниже нормы","Проверить подачу от бака, загрязнение фильтров, подсос воздуха и работу подкачивающего насоса. Сопоставить результаты измерений до насоса и после фильтра; не приговаривать PLD по одному низкому значению.","ar0715b200002tc","ar0715b200005tc"),
        tc("TC02","Недостаточное давление только на регулируемых оборотах","Проверить способность системы сохранять подачу при росте оборотов: ограничения всасывания, фильтр, подкачивающий насос и внутренний сброс. Сравнить оба предусмотренных режима.","ar0715b200002tc","ar0715b200005tc"),
        tc("TC03","Чрезмерное разрежение перед насосом","Проверить путь от бака до входа насоса: сетку, предфильтр, соединения и пережатые линии. Отрицательный знак показания не заменять положительным давлением.","ar0715b200005tc"),
        tc("TC04","Низкое давление при нормальном всасывании","Проверить фильтр и внутренние утечки, работу подкачивающего насоса и перепускной клапан по точному исполнению. Нормальное всасывание не исключает внутренней потери подачи.","ar0715b200002tc","ar0715b200004tc"),
        tc("TC05","Воздух в топливной системе","Разделить подсос на входной стороне и небольшое количество пузырьков на возврате, допустимое в описанной процедуре. Осмотреть уплотнения, соединения и ручную подкачку.","ar0715b200003tc","ar0715b200004tc"),
        tc("TC06","Двигатель плохо запускается после стоянки","Проверить внешние утечки и потерю герметичности низкого контура. Не разъединять трубки впрыска; применять предусмотренную WIS оснастку.","ar0715b200004tc"),
        tc("TC07","Контроль обратного потока","Точка измерения — возврат у датчика уровня бака. Сохранять режим и время измерения; до проверки единиц BE47.00-B-1002-01A не делать вывода по числам из HTML.","ar0715b200003tc"),
        tc("TC08","Герметичность низконапорной части","Проверка специалистом в конфигурации WIS с заданным давлением и временем. Остановленный двигатель, штатная оснастка; не испытывать таким способом линии высокого давления.","ar0715b200004tc"),
        tc("TC09","Течь после измерения или замены фильтра","Проверить соответствие штуцеров и уплотнений. Моменты затяжки относятся только к позициям BA47.25-B-1004/1009/1017-01A; не переносить их на форсунки и насосные секции.","ar0715b200002tc","ar0715b200004tc","ar0715b200005tc"),
        tc("TC10","Автомобиль с пламенным пуском M89","При измерении давления и герметичности WIS предусматривает отдельный вариант ветви FLA. Уточнить наличие оборудования и восстановить штатную конфигурацию после проверки.","ar0715b200002tc","ar0715b200004tc")
    )
    fun truckCards(model:String?,engine:String?)=if(tcApplies(model,engine))tcCards else emptyList()
    private val trainingCards=listOf(
        tc("A01","Неровная работа цилиндра PLD","Сопоставить результат проверки относительной компрессии, плавность работы и состояние цепи секции. Разделить механический дефект, форсунку и насос; не менять детали только по коррекции.","training"),
        tc("A02","Ошибка после замены насосной секции","Проверить соответствие номера секции цилиндру и историю заводской классификации. Использовать штатную процедуру DAS; не вводить чужие коды и не выполнять запись через Mini.","training"),
        tc("A03","Проблема после перестановки секций","Сверить принадлежность классификационных данных и физического цилиндра; неверное соответствие способно ухудшать работу двигателя.","training"),
        tc("A04","Потеря мощности на нескольких цилиндрах","Искать общую проблему подачи или управления двигателем раньше, чем подозревать одновременный отказ всех насосов. Проверить низконапорную часть по документации именно установленного двигателя.","training"),
        tc("A05","Низкая подача зимой","Проверить состояние предфильтра, наличие воды и штатный подогрев, если установлен вариант K81. Не считать его обязательным для каждого VIN.","training"),
        tc("A06","Ошибка после ремонта топливных линий","Проверить направление подачи и возврата, герметичность и исполнение соединений; не менять калиброванные каналы и не блокировать перепуск.","training"),
        tc("A07","Выбор перепускного клапана","Учебная редакция 08/03 указывает разные номиналы по границе номера двигателя 092407/092408. Это не норма давления всей системы. Сверить артикул и актуальный WIS.","training"),
        tc("A08","Неравномерная работа после вмешательства в проводку секции","Подтвердить точное расположение и схему цилиндров, исключить перепутанные соединения. Не проверять электромагнит прямой подачей 24 В.","training")
    )
    fun actrosCards(series:Int?,engine:String?)=if(trainingApplies(series,engine))trainingCards else emptyList()
    private val blueTecCards=listOf(
        tc("BT01","Одиночная замена форсунки или секции","Для BlueTec 4/5 сохранить показатели плавности холостого хода и диагностический отчёт перед решением о замене; бюллетень 2009 года относится к историческому гарантийному процессу.","si0715w0024a"),
        tc("BT02","Потеря мощности / повышенный расход","При комплексной замене бюллетень предусматривал документирование результата стендового измерения мощности. Не считать один код доказательством отказа комплекта.","si0715w0024a"),
        tc("BT03","Растёт уровень масла, подозрение на топливо","Не продолжать эксплуатацию при разбавлении масла. Проверить источник утечки и сохранить результаты анализа двигателя до замены секций; бюллетень требует отдельного отчёта.","si0715w0024a")
    )
    fun emissionCards(series:Int?,engine:String?,code:String?)=if(blueTecApplies(series,engine,code))blueTecCards else emptyList()
    val materials=listOf(
        MiniRepairMaterial("WIS AR07.15-B-2000-02TC · давление после фильтра",WIS+"ar0715b200002tc"),
        MiniRepairMaterial("WIS AR07.15-B-2000-03TC · возврат к баку (единицы спорные)",WIS+"ar0715b200003tc"),
        MiniRepairMaterial("WIS AR07.15-B-2000-03TC · немецкий текст","https://emdi.app/de/documents/ar0715b200003tc"),
        MiniRepairMaterial("WIS AR07.15-B-2000-04TC · герметичность",WIS+"ar0715b200004tc"),
        MiniRepairMaterial("WIS AR07.15-B-2000-05TC · всасывание",WIS+"ar0715b200005tc"),
        MiniRepairMaterial("Actros 08/03 · учебный текст, топливный контур, классификация",TRAINING),
        MiniRepairMaterial("WIS SI07.15-W-0024A · BlueTec 4/5, гарантийная диагностика",WIS+"si0715w0024a")
    )
    fun sourceUrl(document:String):String?=when(document){
        "training"->TRAINING
        "ar0715b200002tc","ar0715b200003tc","ar0715b200004tc","ar0715b200005tc","si0715w0024a"->WIS+document
        else->null
    }
    const val safety="Низкое давление не является давлением впрыска. Только подтверждённая конфигурация и штатная оснастка. Не разъединять магистрали высокого давления, не подавать питание на секции. Источники проверены по HTML-тексту, без оригинальных изображений. Числа обратного потока требуют сверки единиц."
}
