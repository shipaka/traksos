package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier

// Original diagnostic orientation based on 2019 component/function descriptions.
// No DTC, pin assignment, active command, or claim of 2026 Actros L coverage.
internal object MercedesGen5WorkshopReference {
    private const val BASE="https://emdi.app/en-us/documents/"
    private fun sourceUrl(id:String)=when(id){
        "gf5421w0018a"->"https://emdi.app/fi/documents/"+id
        "gf5410w0007f","gf5410w2100f","gf5421w6004f"->"https://emdi.app/nl/documents/"+id
        "gf2621w000201f"->"https://emdi.app/en/documents/"+id
        else->BASE+id
    }
    private val heavy=setOf("470.9","471.9","473.9")
    private val medium=setOf("936.9")
    private val gearboxes=setOf("715.352","715.360","715.371","715.381")
    private val multimedia=setOf("J6B","J6C")
    private val classic=setOf("J6A")
    data class Selection(val series:Int?,val generation:String,val engine:String="",val cockpit:String="",
        val gearbox:String="",val options:Set<String> = emptySet())
    data class Entry(val id:String,val group:String,val system:TruckSystem,val title:String,
        val fact:String,val checks:String,val source:String,val engines:Set<String> = emptySet(),
        val cockpits:Set<String> = emptySet(),val required:Set<String> = emptySet(),
        val gear:Set<String> = emptySet()) {
        fun matches(s:Selection)=
            (engines.isEmpty()||s.engine in engines)&&(cockpits.isEmpty()||s.cockpit in cockpits)&&
                s.options.containsAll(required)&&(gear.isEmpty()||s.gearbox in gear)
        fun card(s:Selection):PilotWorkshopCard {
            val scope="BM"+s.series+" "+s.generation+" · 2019 WIS"+
                (if(engines.isEmpty())"" else " · "+s.engine)+
                (if(cockpits.isEmpty())"" else " · "+s.cockpit)+
                (if(gear.isEmpty())"" else " · "+s.gearbox)+
                (if(required.isEmpty())"" else " · "+required.sorted().joinToString())
            return PilotWorkshopCard(group,scope,title,listOf("Устройство: "+fact,"Проверки: "+checks,
                "Точные контакты, допуски и актуальная применимость — по VIN и установленной аппаратуре. Только справочник."),
                sourceUrl(source),id)
        }
    }
    private fun e(id:String,group:String,system:TruckSystem,title:String,fact:String,checks:String,source:String,
        engines:Set<String> = emptySet(),cockpits:Set<String> = emptySet(),required:Set<String> = emptySet(),
        gear:Set<String> = emptySet())=Entry(id,group,system,title,fact,checks,source,engines,cockpits,required,gear)

    private val B=TruckSystem.BODY
    private val V=TruckSystem.VEHICLE_CONTROL
    private val E=TruckSystem.ENGINE
    private val I=TruckSystem.INSTRUMENTS
    private val T=TruckSystem.TRANSMISSION
    private val A=TruckSystem.AFTERTREATMENT
    val entries=listOf(
        e("A7-CAN","ASAM · A7",B,"ASAM не отвечает",
            "A7 в пассажирском отсеке электроники. По описанию сети CAN 1 и CAN 2 имеют 500 кбит/с.",
            "Сопоставить ошибки связи соседних ЭБУ, проверить питание и массу A7. Номер сети сверить по схеме: не переносить маркировку CAN из другой редакции.","gf5421w0018a"),
        e("A7-LIN9","ASAM · A7",B,"Не работают кнопки крыши, спального места или аварийки",
            "LIN 9 объединяет панели переключателей с A7.",
            "Проверить, исчезли ли все панели или одна, питание конкретной панели и её штатный статус; искать повреждение по схеме, не подключать пробник к LIN.","gf5421w0018a"),
        e("A7-LIN15","ASAM · A7",B,"Не работают подрулевые переключатели",
            "Левый и правый рычаги относятся к LIN 15.",
            "Сравнить реакции обоих рычагов в штатных параметрах. Если оба отсутствуют, проверить общую ветвь и A7 прежде замены рычага.","gf5421w0018a"),
        e("A7-LIN16","ASAM · A7",B,"Одновременно пропали данные АКБ и датчика дождя",
            "IBS, генератор и датчик дождя/света относятся к LIN 16 в описанной архитектуре.",
            "Сопоставить доступность устройств по комплектации; проверять сеть по заводскому документу, не перемыкать сигналы.","gf5421w0018a"),
        e("A7-LIN17","ASAM · A7",B,"Не работает пульт уровня или нижние жалюзи",
            "LIN 17 обслуживает соответствующие устройства в оснащённых ими машинах.",
            "Уточнить наличие обеих функций, проверить ошибки питания и связи; не проводить активное управление подвеской или жалюзи из справочника.","gf5421w0018a"),
        e("A7-TRAILER","ASAM · A7",B,"Нет света прицепа",
            "Световая розетка обозначена X102.15. Управление освещением относится к A7.",
            "Разделить дефект тягача, кабеля и прицепа. Не использовать контакты GM X25 старого Actros; искать точную схему по VIN.","gf5421w0018a"),
        e("G1a-LOC","АКБ · IBS",B,"Где находится датчик АКБ G1a",
            "IBS встроен в отрицательную клемму АКБ; ток оценивается по измерительному шунту.",
            "Проверить зажим, следы коррозии, проводку и наличие обходных соединений после ремонта. Не замыкать шунт, не подавать внешнее питание на датчик.","gf5410w2100f"),
        e("G1a-SOC","АКБ · IBS",I,"Неверный заряд АКБ после подключения датчика",
            "После повторного подключения IBS описание допускает около 20 запусков до корректного отображения заряда.",
            "Проверить параметры ёмкости в предусмотренных ЭБУ и сравнить напряжение с независимым измерением. Не устраивать серию запусков ради теста; наблюдать при нормальной эксплуатации.","gf5410w0007f"),
        e("G1a-PATH","АКБ · IBS",I,"Данные АКБ есть в ASAM, но нет на панели",
            "Данные идут G1a — LIN 16 — A7 — CAN 2 — A2 — CAN 3 — приборный блок.",
            "Сравнить доступные параметры на каждом уровне. Если первичные данные достоверны, искать сбой обмена или отображения, а не менять IBS.","gf5410w0007f"),
        e("A151-DISPLAY","Кокпит · IC",I,"Панель показывает неверную скорость или уровень",
            "A151 получает информацию через CAN 3 и передаёт изображение на ICS.",
            "Сравнить исходные параметры в передающем ЭБУ и IC; если они верны, проверить тракт экрана и его питание.","gf5421w6004f",cockpits=multimedia),
        e("A151-SCREEN","Кокпит · IC",I,"Один из двух экранов не включается",
            "A153 ICS и A154 HUS — отдельные экраны, связанные с A151.",
            "Уточнить, какой экран отказал, проверить его питание и соответствующее видеосоединение по схеме. Не считать отказ дисплея отказом всех сетей.","gf5421w6004f",cockpits=multimedia),
        e("A151-NET","Кокпит · IC",I,"Нет управления мультимедийным кокпитом",
            "IC использует CAN 3, CAN 17, видеосвязь и диагностический Ethernet.",
            "Различить доступность IC, работу экранов и органов управления. Не подключать Ethernet к контактам CAN, не использовать старую распиновку ICUC.","gf5421w6004f",cockpits=multimedia),
        e("A3a-LOC","CPC5 · A3a",V,"Где искать CPC5 и почему пропала связь",
            "A3a размещён со стороны пассажира; соединяет CAN 3 рамы и CAN 4 силовой установки.",
            "Проверить питание, массу и доступность блоков с обеих сторон. Не путать A3 поколения 4 с A3a; контакты по номеру блока.","gf3035w4105h"),
        e("A3a-B47","CPC5 · A3a",V,"Предупреждение об уровне ОЖ",
            "B47 указан среди прямых входов CPC5.",
            "На холодном двигателе проверить реальный уровень, разъём, жгут и показания. Не обходить предупреждение замыканием входа.","gf3035w4105h"),
        e("A3a-B48a","CPC5 · A3a",V,"Предупреждение воздушного фильтра",
            "В поколении 5 описан выключатель B48a, а не обозначение B48 старой редакции.",
            "Проверить состояние впуска и фильтра, правильный тип установленного элемента, состояние его цепи.","gf3035w4105h"),
        e("A3a-B44","CPC5 · A3a",V,"Нет реакции на педаль газа",
            "B44 передаёт PWM; CPC5 рассчитывает требуемый момент.",
            "Сопоставить положение педали, запрос CPC5 и фактический момент MCM; проверить причину ограничения, не подавать напряжение на входы.","gf3035w3002hf",engines=heavy),
        e("A3a-LIMIT","CPC5 · A3a",V,"Недостаточная тяга при исправной педали",
            "Запрос момента зависит также от тормозных систем, скорости, ассистентов и состояния экологии.",
            "Сохранить сопутствующие ошибки CPC5/MCM/EBS/ACM, сравнить запрошенный, фактический и доступный момент. Не отключать защитные ограничения.","gf3035w3002hf",engines=heavy),
        e("A3a-B117","CPC5 · A3a",TruckSystem.RETARDER,"Не работает водяной ретардер",
            "При B3H в поколении 5 указаны B117 и Y53 в контуре регулирования ОЖ.",
            "Подтвердить опцию и реальное состояние охлаждения, сравнить запрос и доступный тормозной момент. Не переносить B87 прежнего исполнения.","gf3035w4105h",required=setOf("B3H")),
        e("A4-LOC","MCM · OM470/471/473",E,"Где расположен MCM A4",
            "Для указанных двигателей A4 находится слева на картере.",
            "Проверить маркировку, крепление и жгут; при потере обмена с A3a искать питание и CAN 4 до замены ЭБУ.","gf0708w4110h",engines=heavy),
        e("A4-EGR","MCM · OM470/471/473",E,"Нарушение управления EGR",
            "В описании MCM перечислены B608, B617, B621 и Y621; состав зависит от двигателя. В частности, OM471 M5B по SN00.00-W-0003A не имеет прежнего B621 и wastegate.",
            "Сверить установленную архитектуру; сравнить команду и фактические параметры только имеющихся датчиков и исполнительных элементов. Не отключать систему и не делать вывод по одной величине.","gf0708w4110h",engines=heavy),
        e("A4-FAN","MCM · OM470/471/473",E,"Вентилятор постоянно включён",
            "Y616 управляется MCM с учётом температур и частот вращения.",
            "Сравнить команду и фактическую скорость вентилятора, значения датчиков и другие ошибки охлаждения. Не находиться возле вращающихся деталей.","gf0708w4110h",engines=heavy),
        e("A4-COOLANT","MCM · OM470/471/473",E,"Ошибка регулируемого насоса ОЖ",
            "Для M7T используются B640 и Y644.",
            "Проверить наличие управляемого насоса, сопоставить требуемую и измеренную скорость, температуру, состояние разъёма и жгута.","gf0716w0003hf",engines=heavy,required=setOf("M7T")),
        e("A4-ADBLUE","MCM · OM470/471/473",A,"Не работает подогрев AdBlue",
            "В описанной редакции команда Y627 при AdBlue ниже 8 °C и ОЖ от 65 °C.",
            "Сопоставить фактическую температуру бака, ОЖ и команду клапана. Это условия функции в источнике, не универсальные пороги DTC. Не включать клапан внешним питанием.","gf0708w4110h",engines=heavy),
        e("A4-936-B613","MCM · OM936",E,"Недостоверные данные EGR/воздуха",
            "OM936.9: B613 перепад давления свежего воздуха, B616 наддув, B624 кислород; отдельная архитектура от OM471.",
            "Сопоставить датчики с действительной комплектацией и параметрами EGR; исключить подсос, загрязнение и дефекты жгута.","gf0716w0003mdf",engines=medium),
        e("A4-936-B614","MCM · OM936",E,"Температура воздуха после компрессора",
            "B614 относится только к двухступенчатому 936.916.",
            "Проверить точное исполнение двигателя и наличие датчика; сравнить температуру и связанные параметры. Не принимать отсутствие B614 на другом OM936 за неисправность.","gf0716w0003mdf",engines=medium,required=setOf("936.916")),
        e("A4-936-Y643","MCM · OM936",E,"Нарушение регулирования давления топлива",
            "OM936.9: Y634 регулятор давления и Y643 дозирующий клапан.",
            "Различить низкую подачу и регулирование рампы по штатным параметрам. Не разъединять трубки высокого давления; нормы и контакты по точному двигателю.","gf0716w0003mdf",engines=medium),
        e("A4-PTO","PTO · рабочие обороты",V,"Не удерживаются рабочие обороты",
            "При описанной функции рабочие обороты задаются CPC5 с учётом параметров ASAM/XMC.",
            "Проверить условия разрешения PTO, нейтраль, стояночный тормоз, запрос и фактические обороты. Не обходить блокировки.","gf0716w2022hf",engines=heavy),
        e("A4-PTO-WHEEL","PTO · рабочие обороты",V,"Не меняются рабочие обороты с руля",
            "WIS: в описанном режиме шаг регулирования с руля 20 об/мин; J6A использует LIN 7, J6B/C — CAN 17.",
            "Проверить выбранный тип кокпита, доступность кнопок и запрос CPC5. Шаг не считать допустимым диапазоном оборотов всего двигателя.","gf0716w2022hf",engines=heavy),
        e("XMC-NET","XMC · A22",B,"Нет обмена с надстройкой",
            "E3W: XMC связывает CAN 3, CAN 7 интерфейса прицепа и CAN 8 надстройки.",
            "Раздельно проверить сеть и питание надстройки; не объединять CAN 7 с тормозным CAN прицепа. Не использовать таблицу PSM первого поколения.","gf5421w6006f",required=setOf("E3W")),
        e("XMC-PTO","XMC · A22",V,"Не разрешается PTO 2",
            "В указанном E3W описаны S3 и Y9 для второго PTO.",
            "Проверить наличие второго PTO, фактическое состояние и условия разрешения. Не перемыкать входы и не включать клапаны принудительно.","gf5421w6006f",required=setOf("E3W")),
        e("TCM-NET","PowerShift 3 · сеть",T,"TCM не отвечает, другие ЭБУ доступны",
            "Для указанных 715 и G5G сеть включает A3a, A4, A5 и A7.",
            "Проверить питание TCM и CAN 4, сопутствующие ошибки CPC5. Не применять схему старого GS/EPS.","gf2621w000201f",required=setOf("G5G"),gear=gearboxes),
        e("TCM-SELECT","PowerShift 3 · сеть",T,"Не определяется команда селектора",
            "S23 относится к ASAM LIN 1 (LIN 15) в указанной сети PowerShift 3.",
            "Сравнить статус рычага в A7 и полученную команду TCM. Если сигнал теряется между блоками, искать сетевую причину, а не заменять КПП.","gf2621w000201f",required=setOf("G5G"),gear=gearboxes)
    )

    fun valid(s:Selection)=when(s.series){
        963->s.generation in setOf("V2B","V2F")
        964->s.generation in setOf("V2J","V3L")
        else->false
    }
    fun available(maker:String?,system:TruckSystem)=
        (maker==null||maker=="Mercedes-Benz")&&(system==TruckSystem.UNKNOWN||entries.any{it.system==system})
    fun cards(s:Selection,system:TruckSystem):List<PilotWorkshopCard> =
        if(!valid(s))emptyList() else entries.filter{(system==TruckSystem.UNKNOWN||it.system==system)&&it.matches(s)}.map{it.card(s)}
}

@Composable
internal fun MercedesGen5WorkshopContent(maker:String?,system:TruckSystem) {
    if(!MercedesGen5WorkshopReference.available(maker,system))return
    var expanded by remember(maker,system){mutableStateOf(false)}
    OutlinedButton(onClick={expanded=!expanded},modifier=Modifier.fillMaxWidth()){
        Text(if(expanded)"Скрыть Gen5" else "Mercedes · Gen5 · CPC5, ASAM, MCM, сети и симптомы")
    }
    if(!expanded)return
    Text("WIS 2019: BM963/964. Actros L и более поздние версии только при подтверждённой применимости. Не переносить данные на MP4.",style=MaterialTheme.typography.bodySmall)
    var generation by remember{mutableStateOf("")}
    var engine by remember{mutableStateOf("")}
    var cockpit by remember{mutableStateOf("")}
    var gearbox by remember{mutableStateOf("")}
    var opts by remember{mutableStateOf(emptySet<String>())}
    listOf("V2B","V2F","V2J","V3L").chunked(2).forEach{row->
        Row{row.forEach{v->TextButton(onClick={generation=v},enabled=generation!=v){Text((if(v in setOf("V2B","V2F"))"963 " else "964 ")+v)}}}
    }
    OutlinedTextField(engine,{engine=it.take(5)},label={Text("Двигатель: 470.9, 471.9, 473.9 или 936.9")},singleLine=true,modifier=Modifier.fillMaxWidth())
    Row{listOf("J6A","J6B","J6C").forEach{v->TextButton(onClick={cockpit=if(cockpit==v)"" else v}){Text(if(cockpit==v)"✓ "+v else v)}}}
    OutlinedTextField(gearbox,{gearbox=it.take(7)},label={Text("Тип КПП, например 715.352")},singleLine=true,modifier=Modifier.fillMaxWidth())
    listOf("E3W","G5G","B3H","M7T","936.916").forEach{v->
        Row{Checkbox(checked=v in opts,onCheckedChange={opts=if(it)opts+v else opts-v});Text(v)}
    }
    val selection=MercedesGen5WorkshopReference.Selection(
        when(generation){"V2B","V2F"->963;"V2J","V3L"->964;else->null},generation,engine,cockpit,gearbox,opts)
    val cards=remember(selection,system){MercedesGen5WorkshopReference.cards(selection,system)}
    if(cards.isEmpty()){
        Text("Выберите заводское исполнение; для условных карточек нужны соответствующие опции.")
        return
    }
    var group by remember(selection,system){mutableStateOf<String?>(null)}
    cards.groupBy{it.group}.forEach{(key,rows)->
        TextButton(onClick={group=key},modifier=Modifier.fillMaxWidth()){Text(key+" ("+rows.size+")")}
    }
    val selected=group?:return
    var confirmed by remember(selection,system,selected){mutableStateOf(false)}
    var query by remember(selection,system,selected){mutableStateOf("")}
    var page by remember(selection,system,selected){mutableIntStateOf(0)}
    Row{Checkbox(checked=confirmed,onCheckedChange={confirmed=it;page=0});Text("Сверены VIN, опции, блоки и редакция WIS")}
    if(!confirmed)return
    OutlinedTextField(query,{query=it.take(100);page=0},label={Text("Симптом, блок, сеть, компонент")},singleLine=true,modifier=Modifier.fillMaxWidth())
    val matches=remember(cards,selected,query){MiniPilotWorkshopResearch.matching(cards,selected,query)}
    Text("Записей: "+matches.size)
    MiniPilotWorkshopResearch.page(matches,page).forEach{c->
        Text(c.title,style=MaterialTheme.typography.titleSmall)
        Text(c.scope,style=MaterialTheme.typography.bodySmall)
        c.details.forEach{Text(it,style=MaterialTheme.typography.bodySmall)}
        Text("Источник: "+c.source,style=MaterialTheme.typography.bodySmall)
        HorizontalDivider()
    }
    Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
        TextButton(onClick={page--},enabled=page>0){Text("Назад")}
        TextButton(onClick={page++},enabled=(page+1)*MiniPilotWorkshopResearch.PAGE_SIZE<matches.size){Text("Далее")}
    }
}
