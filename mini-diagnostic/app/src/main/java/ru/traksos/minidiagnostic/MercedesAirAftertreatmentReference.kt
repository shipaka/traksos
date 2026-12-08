package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier

// Source-specific symptom guidance; no active regeneration, emissions bypass or live command.
internal object MercedesAirAftertreatmentReference {
    private val two=setOf("470.9","471.9")
    private val heavy=two+"473.9"
    data class Selection(val series:Int?,val engine:String,val emission:String="",val gen2:Boolean?=null,
        val vertical:Boolean?=null,val historical2016:Boolean=false)
    data class Entry(val id:String,val group:String,val system:TruckSystem,val title:String,val check:String,
        val value:String?,val doc:String,val engines:Set<String>,val gate:String="any"){
        fun matches(s:Selection):Boolean{
            if(s.series !in setOf(963,964)||s.engine !in engines)return false
            return when(gate){
                "old"->s.gen2==false
                "m5b"->s.series==963&&s.engine=="471.9"&&s.gen2==true
                "turbo5"->s.gen2==false&&(s.engine=="470.9"||s.engine=="471.9"&&s.emission=="M5Y")
                "turbo6"->s.gen2==false&&(s.engine=="473.9"||s.engine=="471.9"&&s.emission=="M5Z")
                "eu6"->s.emission=="M5Z"
                "eu5nox"->s.series==963&&s.emission in setOf("M5Y","M5R")&&s.vertical==false
                "historical"->s.emission=="M5Z"&&s.historical2016
                else->gate=="any"
            }
        }
        fun card(s:Selection)=PilotWorkshopCard(group,"BM"+s.series+" · OM"+s.engine+" · "+s.emission+
            " · отдельная редакция WIS",title,listOfNotNull(check,value?.let{"Справочное значение: "+it},
            "Подтвердить VIN, номер узла и применимость документа. Только диагностический ориентир; не команда ЭБУ."),
            "https://emdi.app/en/documents/"+doc,id)
    }
    private val E=TruckSystem.ENGINE
    private val A=TruckSystem.AFTERTREATMENT
    private const val T="Турбокомпрессор и наддув"
    private const val G="EGR"
    private const val D="DPF и регенерация"
    private const val N="SCR / NOx / ACM"
    private const val S="Бюллетени ACM 2016"
    private fun e(id:String,group:String,system:TruckSystem,title:String,check:String,value:String?,doc:String,
        engines:Set<String> = two,gate:String="any")=Entry(id,group,system,title,check,value,doc,engines,gate)
    val entries=listOf(
        e("turbo-axial",T,E,"Осевой люфт ротора турбокомпрессора",
            "Измерить индикатором по заводской процедуре на остановленном остывшем двигателе; не оценивать люфт пальцами как окончательный диагноз.",
            "0,13 мм — контрольное значение таблицы BE09.40-N-1001-02H (2014). Для иной ревизии сверить её таблицу.","ar0940w591001h",two,"old"),
        e("turbo-radial05",T,E,"Радиальный люфт · OM470 / OM471 Euro V",
            "Измерять штатным индикатором по процедуре, не переносить значение на OM471 Euro VI.",
            "0,5 мм — контрольное значение BE09.40-N-1002-02H.","be0940n100002h",two,"turbo5"),
        e("turbo-radial06",T,E,"Радиальный люфт · OM473 / OM471 Euro VI",
            "Контрольное значение таблицы 2014, подтвердить номер турбины и редакцию. Не считать нормой всех заменённых турбин.",
            "0,6 мм.","be0940n100002h",heavy,"turbo6"),
        e("turbo-regulator",T,E,"Низкий наддув · прежняя архитектура",
            "Сопоставить фактический наддув с запросом, проверить воздушный тракт, механизм регулирования и его управление. Сначала подтвердить наличие регулятора; не регулировать тягу наугад.",
            null,"gf0940w4020h",two,"old"),
        e("turbo-m5b",T,E,"OM471 M5B · нет прежнего wastegate",
            "Вторая генерация OM471 меняет распределение выхлопа с помощью заслонки EGR. Не искать отсутствующий клапан перепуска и не использовать прежнюю проверку его привода.",
            null,"sn0000w0003a",setOf("471.9"),"m5b"),
        e("turbo-air-leak",T,E,"Недобор наддува · герметичность интеркулера",
            "Проверить патрубки, соединения и охладитель наддува. В WIS есть отдельная процедура испытания; полный текст недоступен, испытательное давление не установлено. Не нагнетать произвольное давление.",
            null,"ar0941w1001a",heavy+"936.9"),
        e("egr-b608",G,E,"B608 · недостоверное давление или температура воздуха",
            "Проверить правдоподобность показаний перед пуском и изменение в работе, разъём и тракт наддува. Данные участвуют в расчёте EGR; точные контакты и диапазон по установленному датчику.",
            null,"gf1420w3000h",two,"old"),
        e("egr-b617",G,E,"B617 · температура воздуха в смесительном корпусе",
            "Сравнить показания при остывшем двигателе, затем реакцию на прогрев. Отличать датчик от B608 и проверять его реальное место установки.",
            null,"gf0941w4125h",two,"old"),
        e("egr-b621",G,E,"B621 · перепад давления EGR",
            "Для прежнего исполнения проверить обе импульсные линии, загрязнение, разъём и достоверность сигнала. Не менять датчик по одному значению и не переносить проверку на M5B.",
            null,"gf1420w3000h",two,"old"),
        e("egr-y621",G,E,"Y621 · несоответствие положения заслонки EGR",
            "Сопоставить команду и обратную связь, исключить заедание механизма на остывшем двигателе. Не подавать питание на неизвестные выводы.",
            null,"gf1420w4007h",two,"old"),
        e("egr-cooler",G,E,"Охладитель EGR · потеря ОЖ или нарушение теплообмена",
            "Проверить охлаждение и герметичность штатным методом. Охладитель расположен со стороны выпускного коллектора; не открывать горячую систему. Численная норма перепада температур не подтверждена.",
            null,"gf1420w2020h",two,"old"),
        e("egr-m5b",G,E,"OM471 M5B · отличия EGR",
            "Бюллетень второй генерации описывает изменённую заслонку в средней части коллектора и исключение прежнего датчика перепада. Сверить опцию M5B и компоновку, прежде чем оценивать отсутствующий сигнал.",
            null,"sn0000w0003a",setOf("471.9"),"m5b"),
        e("dpf-b37",D,A,"B37 · давление перед DOC",
            "Проверить трубку, штуцер, разъём и согласованность с B38. Это давление перед DOC, а не датчик только перепада DPF.",
            null,"gf4920w3010h",two,"eu6"),
        e("dpf-b38",D,A,"B38 · давление после DPF",
            "Проверить проходность линии к датчику и достоверность сигнала. Сравнить давление с B37 в сопоставимых режимах; универсального порога засорения нет.",
            null,"gf4920w3010h",two,"eu6"),
        e("dpf-temp",D,A,"B67/B68/B69/B70 · температуры выхлопа",
            "Различить положение датчиков: перед DOC, два после DOC и после DPF. Сравнить при холодном выхлопе и по динамике при эксплуатации. Не переносить расположение на другую компоновку.",
            null,"gf4920w3010h",two,"eu6"),
        e("dpf-load",D,A,"DPF · высокая расчётная загрузка",
            "Сохранить данные давления, температур, истории регенераций и пробега. При недостоверных датчиках сначала восстановить измерение. Если регенерация уже запрещена системой, диагностика и обслуживание в мастерской.",
            null,"gf4920w3010h",two,"eu6"),
        e("dpf-dosing-in",D,A,"B626 · давление топлива до дозатора регенерации",
            "Сопоставить состояние низкой подачи и показания B625/B626. Отдельно исключить утечки дозирующего устройства; не смешивать давление топлива с давлением AdBlue.",
            null,"gf4920w3011h",heavy,"eu6"),
        e("dpf-dosing-out",D,A,"B625 · давление топлива после дозатора",
            "При наличии запроса регенерации оценить согласованность показаний двух датчиков и связанных ошибок. Без штатной процедуры не задавать давление и не разъединять топливную линию.",
            null,"gf4920w3011h",heavy,"eu6"),
        e("dpf-y628",D,A,"Y628/Y629 · дозирование дизельного топлива",
            "Различить дозирующий и отсечной клапаны. Проверить ошибки MCM/ACM, жгут, подачу и статус запроса; не запускать принудительную подачу топлива.",
            null,"gf4920w3011h",heavy,"eu6"),
        e("acm-network",N,A,"A60 · нет связи с ACM",
            "Редакция 2012: A60 связывается с MCM по CAN 4 и с системой NOx по CAN 13. Проверить питание и соседние ЭБУ, не переносить пины от другого ACM.",
            null,"gf1440w3020h",two,"eu6"),
        e("scr-pump",N,A,"A58/M25 · нет подачи AdBlue",
            "Разделить отказ SCR-блока, насоса, питания и магистрали; проверить качество и состояние реагента, ошибки и штатные параметры. Не использовать давление дизельного топлива как норму.",
            null,"gf1440w3020h",two,"eu6"),
        e("scr-level",N,A,"B74 · уровень или температура AdBlue",
            "Сверить фактический уровень и температуру, состояние разъёма и сигналы. При замерзании проверить штатное оттаивание; не подогревать бак внешним источником.",
            null,"gf1440w3020h",two,"eu6"),
        e("scr-meter",N,A,"A67 · ошибка дозирования AdBlue",
            "Проверить соответствие установленного дозатора, кристаллизацию, герметичность и связанные ошибки. Количество подачи измерять только по соответствующей заводской процедуре.",
            null,"gf1440w3020h",two,"eu6"),
        e("nox-eu6",N,A,"A70/A57 · связь датчиков NOx Euro VI",
            "В описании 2012 это отдельные входной и выходной модули, передающие данные ACM. При потере обоих проверить общую сеть и питание; не судить о каталитической эффективности по одиночному значению.",
            null,"gf1440w3020h",two,"eu6"),
        e("nox-in-eu5",N,A,"A70 · входной NOx Euro V / EEV",
            "Зонд и электронный модуль образуют единый узел. Проверить питание, связь и правильный номер детали. В исходном английском тексте описание направления измерения противоречиво; ориентироваться на физическое положение и оригинал.",
            null,"gf4920w3008ha",two,"eu5nox"),
        e("nox-out-eu5",N,A,"A57 · выходной NOx Euro V / EEV",
            "Зонд расположен после SCR в данной компоновке. Не разрезать кабель между зондом и модулем. Английский текст содержит противоречие before/after; не делать вывод об эффективности без сверки.",
            null,"gf4920w3009ha",two,"eu5nox"),
        e("si-short",S,A,"Незавершённые регенерации при коротких рейсах",
            "Бюллетень 21.06.2016 связывает многократное незавершение с режимом работы. Проверить условия эксплуатации и сохранённые ошибки, затем состояние фильтра; не считать проблему только программной.",
            "Зелёный индикатор часто горит более 3 ч — описанный симптом, не нормальный предел любой регенерации.","si4920w0032a",heavy,"eu6"),
        e("si-zone5",S,A,"870E00 · переход в зону 5",
            "В историческом бюллетене описан преждевременный переход зоны. Сверить фактическую загрузку и ПО, не обходить блокировку. При красном предупреждении следовать руководству и обратиться в мастерскую.",
            null,"si4920w0032a",heavy,"eu6"),
        e("si-press",S,A,"B30C1F / B30C14 / 190E0A / 1A0E0A / 1A0E02",
            "SI14.40-W-0033A относится к историческому обновлению ACM для коротких рейсов. Сначала проверить фильтр и датчики, затем применимость бюллетеня по VIN/ПО; не менять пороги самостоятельно.",
            "Издание 30.06.2016: машины до 31.10.2016 или до внедрения A60 7.xx.x.x.","si1440w0033a",heavy,"historical"),
        e("si-temp",S,A,"B20C15 / AA0C15 / AA0C0E / AE0C15",
            "Тот же бюллетень отдельно касается достоверности температур. Проверить фактические показания и проводку, сопоставить ПО с дилерской процедурой. Не считать обновление доказанным ремонтом.",
            null,"si1440w0033a",heavy,"historical")
    )
    fun cards(s:Selection,system:TruckSystem)=entries.filter{(system==TruckSystem.UNKNOWN||it.system==system)&&it.matches(s)}.map{it.card(s)}
    fun available(maker:String?,system:TruckSystem)=(maker==null||maker=="Mercedes-Benz")&&system in setOf(E,A,TruckSystem.UNKNOWN)
}

@Composable
internal fun MercedesAirAftertreatmentContent(maker:String?,system:TruckSystem){
    if(!MercedesAirAftertreatmentReference.available(maker,system))return
    var expanded by remember(maker,system){mutableStateOf(false)}
    OutlinedButton(onClick={expanded=!expanded},modifier=Modifier.fillMaxWidth()){
        Text(if(expanded)"Скрыть наддув и экологию" else "Mercedes · наддув / EGR / SCR / DPF")
    }
    if(!expanded)return
    Text("Выберите подтверждённое исполнение BM963/964. Исторические нормы не переносятся автоматически на новый Actros L.",style=MaterialTheme.typography.bodySmall)
    var series by remember{mutableStateOf<Int?>(null)}
    var engine by remember{mutableStateOf("")}
    var emission by remember{mutableStateOf("")}
    var gen2 by remember{mutableStateOf<Boolean?>(null)}
    var vertical by remember{mutableStateOf<Boolean?>(null)}
    var historical by remember{mutableStateOf(false)}
    Row{listOf(963,964).forEach{v->TextButton(onClick={series=v},enabled=series!=v){Text("BM"+v)}}}
    listOf("470.9","471.9","473.9","936.9").chunked(2).forEach{row->Row{row.forEach{v->
        TextButton(onClick={engine=v},enabled=engine!=v){Text("OM"+v)}
    }}}
    Row{listOf("M5Y","M5R","M5Z").forEach{v->TextButton(onClick={emission=v},enabled=emission!=v){Text(v)}}}
    Text("M5Y Euro V · M5R EEV · M5Z Euro VI",style=MaterialTheme.typography.bodySmall)
    Row{
        TextButton(onClick={gen2=false},enabled=gen2!=false){Text("Прежняя версия")}
        TextButton(onClick={gen2=true},enabled=gen2!=true){Text("M5B")}
        TextButton(onClick={gen2=null},enabled=gen2!=null){Text("Неизвестно")}
    }
    Row{
        TextButton(onClick={vertical=false},enabled=vertical!=false){Text("Без K7J")}
        TextButton(onClick={vertical=true},enabled=vertical!=true){Text("K7J")}
        TextButton(onClick={vertical=null},enabled=vertical!=null){Text("Неизвестно")}
    }
    Row{Checkbox(checked=historical,onCheckedChange={historical=it});Text("Подтверждена применимость SI14.40-W-0033A (2016)")}
    val selection=MercedesAirAftertreatmentReference.Selection(series,engine,emission,gen2,vertical,historical)
    val cards=remember(selection,system){MercedesAirAftertreatmentReference.cards(selection,system)}
    if(cards.isEmpty()){Text("Нет соответствия выбранной редакции.");return}
    var group by remember(selection,system){mutableStateOf<String?>(null)}
    cards.groupBy{it.group}.forEach{(key,rows)->TextButton(onClick={group=key},modifier=Modifier.fillMaxWidth()){Text(key+" ("+rows.size+")")}}
    val selected=group?:return
    var confirmed by remember(selection,system,selected){mutableStateOf(false)}
    var query by remember(selection,system,selected){mutableStateOf("")}
    var page by remember(selection,system,selected){mutableIntStateOf(0)}
    Row{Checkbox(checked=confirmed,onCheckedChange={confirmed=it;page=0});Text("Сверены VIN, опции и оригинальный документ")}
    if(!confirmed)return
    OutlinedTextField(query,{query=it.take(100);page=0},label={Text("Компонент, код или симптом")},singleLine=true,modifier=Modifier.fillMaxWidth())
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
