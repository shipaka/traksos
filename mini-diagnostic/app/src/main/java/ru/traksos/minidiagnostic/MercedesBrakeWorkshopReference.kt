package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier

// Source-specific brake reference, never a procedure for bypassing a safety system.
// EPB in historical WIS means electronic-pneumatic service braking, not the parking lever.
internal object MercedesBrakeWorkshopReference {
    data class Selection(val series:String="",val supplier:String="",val generation:String="",
        val option:String="",val air:String="",val confirmed:Boolean=false)
    data class Entry(val id:String,val group:String,val title:String,val check:String,val doc:String,
        val gate:String,val value:String?=null){
        fun card(s:Selection)=PilotWorkshopCard(group,"BM "+s.series+" · "+s.supplier+" · "+s.generation+
            " · "+s.option+" "+s.air+" · редакция WIS",title,listOfNotNull(check,value?.let{"Контроль: "+it},
            "Тормоза: при неисправности не эксплуатировать автомобиль. Только стационарная проверка квалифицированным специалистом по WIS; зафиксировать автомобиль, исключить движение, сбросить давление перед разборкой. Не выполнять активное управление из Mini."),
            "https://emdi.app/en/documents/"+doc,id)
    }
    private const val B="EBS · блок и сети"
    private const val M="Модуляторы осей"
    private const val S="ABS · датчики и клапаны"
    private const val P="Педаль и клапан прицепа"
    private const val H="Стояночный тормоз и EAPU"
    private const val T="BS / EPB · контрольные давления"
    private const val D="Схемы и редакции"
    private fun e(id:String,g:String,title:String,check:String,doc:String,gate:String,value:String?=null)=Entry(id,g,title,check,doc,gate,value)
    val entries=listOf(
        e("A10b",B,"WABCO A10b · нет связи","Блок в отсеке электроники со стороны пассажира. Сравнить доступность EBS и других ЭБУ рамы; проверить питание и массу по схеме выбранного блока.","gf4225w3135h","wabco"),
        e("A10c",B,"Knorr A10c · нет связи","Отдельная версия EBS. Проверить питание и ошибки обмена; не подставлять таблицу A10b.","gf4225w3135h","knorr"),
        e("CAN3",B,"Нет обмена EBS с другими блоками","В архитектуре BM963/964 связь с другими системами идёт по сети рамы CAN 3. Сначала сравнить сопутствующие ошибки.","gf4225w3135h","modern"),
        e("CAN6",B,"Gen5 · нет связи с модулятором","Сеть тормозов CAN 6 отделена от CAN 3 рамы. Выяснить, какой блок исчез, по схеме WABCO пятого поколения.","gf4225w000601f","gen5w"),
        e("CAN6d",B,"Gen5 · ошибки ESP","A25 и CAN 6d указаны в общей сетевой схеме тормозов Gen5. Сохранить ошибки EBS и ESP, не отключать стабилизацию.","gf4225w000601f","gen5w"),
        e("CAN11",B,"Gen5 · нет связи с EBS прицепа","CAN 11 относится к обмену с прицепом через X103.7, а не к цепи световой розетки. Проверить штатный кабель и ошибки обоих ЭБУ.","gf4225w000601f","gen5w"),
        e("A20",M,"A20 WABCO · передний модулятор","В описанном 963.0 расположен на поперечине в районе бака. Сопоставить команду и фактическое давление, исключить неисправность подачи и датчика.","gf4225w3132h","wabco"),
        e("A20a",M,"A20a Knorr · передний модулятор","В описанном 963.4 расположен на поперечине в районе бака. Проверить номер узла и его цепи, не заменять по схожему корпусу.","gf4225w3132h","knorr"),
        e("A21",M,"A21 WABCO · задний модулятор","В примере 963.0 закреплён на поперечине над ведущей осью. При различии давления сторон разделить дефект пневматики, механизма и сигнала.","gf4225w3133h","wabco"),
        e("A21a",M,"A21a Knorr · задний модулятор","В примере 963.4 закреплён на трубчатой поперечине под седлом. Сверить установленный вариант и фактическое давление каждого канала.","gf4225w3133h","knorr"),
        e("mod-noise",M,"Щелчки при работе модулятора","Импульсное управление может сопровождаться шумом. Сам звук не доказывает дефект: проверить герметичность, ошибки и давление на штатном посту.","gf4225w3133h","modern"),
        e("mod-axle-comm",M,"Ошибки связи между модуляторами","В редакции 2012 выделен резервный CAN 6c. Сверить топологию по VIN; не измерять контакты по номеру сети.","gf4225w3132h","oldModern"),
        e("B13",S,"B13 · скорость левого переднего колеса","В описании дискового тормоза датчик установлен на поворотном кулаке. Проверить посадку, проводку и задающее кольцо; сравнить сигнал на стенде.","gf4230w4552h","modern"),
        e("B14",S,"B14 · скорость правого переднего колеса","Указан на правом поворотном кулаке. Проверить физический зазор по документации детали и сопоставить с другой стороной.","gf4230w4552h","modern"),
        e("B15",S,"B15 · скорость левого заднего колеса","В примере датчик установлен в корпусе заднего моста. Проверить жгут, крепление и состояние задающего элемента.","gf4230w4552h","modern"),
        e("B16",S,"B16 · скорость правого заднего колеса","Не путать обозначение с датчиком двигателя B16. Проверить соответствие сигналов колёс; численный допуск сопротивления в документе не указан.","gf4230w4552h","modern"),
        e("rpm-induction",S,"Индуктивный датчик скорости · проверка сигнала","Для описанного датчика с катушкой частота переменного сигнала связана со скоростью. Уточнить тип детали перед измерением; не подавать питание на пассивный датчик.","gf4230w4552h","modern"),
        e("Y1",S,"Y1 · ABS левого переднего колеса","Клапан в районе наружной стороны левого лонжерона над передней осью. Проверить утечки, жгут и фактические данные; сопротивление катушки по номеру детали.","gf4225w3138h","modern"),
        e("Y2",S,"Y2 · ABS правого переднего колеса","Соответствующий клапан справа. Не переставлять клапаны наугад и не подавать питание для принудительного торможения.","gf4225w3138h","modern"),
        e("wear",S,"B1/B2 · износ колодок и диска","В описанном суппорте потенциометр связан с механизмом регулировки. Сравнить показание с фактическим износом диска и обеих накладок; не сбрасывать предупреждение вместо ремонта.","gf4225w3137h","modern"),
        e("B17",P,"B17 WABCO · неверное положение педали","Узел под сервисной крышкой со стороны водителя. Сопоставить положение педали, сигнал запроса и давление; не смешивать электрическую и пневматическую часть.","gf4225w3134h","wabco"),
        e("B17a",P,"B17a Knorr · тормозной запрос","Отдельная версия датчика педали. Сверить штатный тип сигнала и разъём, проверить ошибки питания, не переносить пины от WABCO.","gf4225w3134h","knorr"),
        e("B17-stop",P,"Педаль тормоза · стоп-сигналы не соответствуют запросу","В узле есть функция обнаружения начала торможения. Сравнить электрический запрос EBS с индикацией; отдельно проверить цепь освещения по VIN.","gf4225w3134h","modern"),
        e("Y6",P,"Y6 WABCO · торможение прицепа","В примере 963.0 клапан внутри левого заднего лонжерона. Проверить подачу, измерение давления и связь клапана с EBS; не путать с клапаном Knorr.","gf4225w3124h","wabco"),
        e("Y6a",P,"Y6a Knorr · торможение прицепа","В примере 963.4 клапан слева под седлом. Сопоставить штатный запрос и фактическое давление; электрические параметры только по номеру клапана.","gf4225w3124h","knorr"),
        e("A157",H,"A157 · электронный рычаг стояночного тормоза","Рычаг в центральной части панели; связь с A18 через LIN 10. Проверить статус запроса и ошибки EAPU; не обходить блокировку стояночного тормоза.","gf4220w5007f","gen5"),
        e("A18",H,"A18 · EAPU, недостаточное давление","На описанном седельном тягаче блок расположен внутри левого лонжерона возле бака. Проверить подачу компрессора, утечки, сохранённые ошибки и независимое измерение давления.","gf4260w6000f","gen5"),
        e("A18-b1b2",H,"EAPU B1H/B1I · давление тормозных контуров","A18 b1 соответствует заднему контуру, A18 b2 переднему. Сравнить данные с независимым измерением; не вскрывать блок под давлением.","gf4260w6000f","gen5air"),
        e("A18-b6",H,"EAPU B1H/B1I · нет воздуха для КПП","A18 b6 контролирует питание управления коробкой и сцеплением. Сопоставить давление и ошибки КПП; не подавать воздух в обход штатного распределения.","gf4260w6000f","gen5air"),
        e("A18-b7",H,"EAPU B1I · давление пневмоподвески","A18 b7 присутствует в показанном исполнении high B1I. Не считать его отсутствие в B1H неисправностью. Проверять только на безопасно закреплённой раме.","gf4260w6000f","gen5high"),
        e("A18-regeneration",H,"EAPU · часто срабатывает осушитель","Различить запрос регенерации, фактическое наполнение контуров и утечки; сверить исполнение осушителя. Не блокировать выпуск и не регулировать давление по универсальному числу.","gf4260w6000f","gen5"),
        e("check-coupling",H,"Контроль давления на соединительных головках","Только контроль на специализированном посту с адаптером AR42.25-W-0025-01H. Это состояния указанной процедуры, а не регулировка или норма любого крана.","ar4225w002501h","modern","При полностью наполненной системе и отпущенных тормозах около 8 бар на 35.02, 0 бар на 35.03; при включённом стояночном около 7 бар на 35.03; контрольное положение рычага 0 бар. Не выполнять без заводской процедуры."),
        e("table-warning",T,"BS/EPB · условия заводской таблицы","BE42.25-N-1000-01A относится к перечисленным сериям и опциям. Символы сравнения для 0,4/0,7 бар и знак допуска в HTML повреждены; не использовать как критерий годности до сверки оригинала.","be4225n100001a","table"),
        e("schematic-gen5",D,"Gen5 WABCO · электрическая схема","Указатель PE42.25-W-2003F для Gen5 с 01.06.2019. Сверить дату и VIN. Это ссылка на редакцию, не подтверждённая распиновка.","pe4225w2003f","gen5w"),
        e("schematic-old-wabco",D,"BM963/964 · WABCO, предыдущая редакция","PE42.25-W-2003STB в указателе для 963 с 01.06.2013 и 964 с 01.04.2013 вне Gen5. Только при подтверждённой дате и комплектации.","pe4225w2003stb","oldW"),
        e("schematic-old-knorr",D,"BM963/964 · Knorr, предыдущая редакция","PE42.25-W-2003STA в указателе для 963 с 01.06.2013 и 964 с 01.04.2013 вне Gen5. Не применять к более ранним машинам без сверки.","pe4225w2003sta","oldK")
    )+listOf(10 to "1,5",15 to "2,1",20 to "2,5",25 to "3,0",30 to "3,5",40 to "4,5",50 to "5,6",60 to "6,8").map{(percent,bar)->
        e("table-"+percent,T,"Контроль давления клапана прицепа · "+percent+" %",
            "Номинальная строка BE42.25-N-1003-01A на тормозной соединительной головке. Значение для заводского теста, не процент хода педали. Допуск в HTML неразборчив: требуется оригинал; автоматический вердикт запрещён.",
            "be4225n100001a","table",bar+" бар (номинал, без восстановленного допуска)")
    }
    fun validTable(s:Selection)=when(s.series){
        "930","932","933","934"->true
        "963","964"->s.option=="B1B"
        "375.4","940","942","943","944","950","952","953","954","957","970","972","974","975","976"->s.option=="BB8"
        else->false
    }
    private fun modern(s:Selection)=s.series in setOf("963","964")&&s.supplier in setOf("Z1H","Z1G")
    private fun gen5(s:Selection)=when(s.series){
        "963"->s.generation in setOf("V2B","V2F")
        "964"->s.generation in setOf("V2J","V3L")
        else->false
    }
    private fun old(s:Selection)=when(s.series){
        "963"->s.generation in setOf("V2A","V2E")
        "964"->s.generation in setOf("V2I","V3K")
        else->false
    }
    fun cards(s:Selection):List<PilotWorkshopCard>{
        if(!s.confirmed)return emptyList()
        return entries.filter{e->when(e.gate){
            "modern"->modern(s)
            "wabco"->modern(s)&&s.supplier=="Z1H"
            "knorr"->modern(s)&&s.supplier=="Z1G"
            "oldModern"->modern(s)&&old(s)
            "gen5"->gen5(s)
            "gen5w"->gen5(s)&&s.supplier=="Z1H"
            "gen5air"->gen5(s)&&s.air in setOf("B1H","B1I")
            "gen5high"->gen5(s)&&s.air=="B1I"
            "table"->validTable(s)
            "oldW"->old(s)&&s.supplier=="Z1H"
            "oldK"->old(s)&&s.supplier=="Z1G"
            else->false
        }}.map{it.card(s)}
    }
    fun available(maker:String?,system:TruckSystem)=(maker==null||maker=="Mercedes-Benz")&&
        system in setOf(TruckSystem.UNKNOWN,TruckSystem.BRAKES)
}

@Composable
internal fun MercedesBrakeWorkshopContent(maker:String?,system:TruckSystem){
    if(!MercedesBrakeWorkshopReference.available(maker,system))return
    var expanded by remember(maker,system){mutableStateOf(false)}
    OutlinedButton(onClick={expanded=!expanded},modifier=Modifier.fillMaxWidth()){
        Text(if(expanded)"Скрыть тормозные системы" else "Mercedes · BS / ABS / EBS / EPB / EAPU")
    }
    if(!expanded)return
    Text("Уточните BM и заводские опции. EPB в старой таблице означает электронно-пневматическую рабочую тормозную систему, а не рычаг стояночного тормоза.",style=MaterialTheme.typography.bodySmall)
    var series by remember{mutableStateOf("")}
    var supplier by remember{mutableStateOf("")}
    var generation by remember{mutableStateOf("")}
    var option by remember{mutableStateOf("")}
    var air by remember{mutableStateOf("")}
    OutlinedTextField(series,{series=it.take(5)},label={Text("BM, например 930, 963 или 375.4")},singleLine=true,modifier=Modifier.fillMaxWidth())
    Row{listOf("Z1H","Z1G").forEach{v->TextButton(onClick={supplier=if(supplier==v)"" else v}){Text(if(supplier==v)"✓ "+v else v)}}}
    Text("Z1H WABCO · Z1G Knorr",style=MaterialTheme.typography.bodySmall)
    listOf("V2A","V2E","V2B","V2F","V2I","V3K","V2J","V3L").chunked(4).forEach{row->Row{row.forEach{v->
        TextButton(onClick={generation=if(generation==v)"" else v}){Text(if(generation==v)"✓ "+v else v)}
    }}}
    Row{listOf("BB8","B1B").forEach{v->TextButton(onClick={option=if(option==v)"" else v}){Text(if(option==v)"✓ "+v else v)}}}
    Row{listOf("B1H","B1I").forEach{v->TextButton(onClick={air=if(air==v)"" else v}){Text(if(air==v)"✓ "+v else v)}}}
    var confirmed by remember(series,supplier,generation,option,air){mutableStateOf(false)}
    Row{Checkbox(checked=confirmed,onCheckedChange={confirmed=it});Text("Подтверждены VIN, опции, блок и редакция WIS")}
    if(!confirmed)return
    val selection=MercedesBrakeWorkshopReference.Selection(series,supplier,generation,option,air,confirmed)
    val cards=remember(selection){MercedesBrakeWorkshopReference.cards(selection)}
    if(cards.isEmpty()){Text("Нет точного соответствия источнику.");return}
    var group by remember(selection){mutableStateOf<String?>(null)}
    cards.groupBy{it.group}.forEach{(key,rows)->TextButton(onClick={group=key},modifier=Modifier.fillMaxWidth()){Text(key+" ("+rows.size+")")}}
    val selected=group?:return
    var query by remember(selection,selected){mutableStateOf("")}
    var page by remember(selection,selected){mutableIntStateOf(0)}
    OutlinedTextField(query,{query=it.take(100);page=0},label={Text("Узел, симптом или параметр")},singleLine=true,modifier=Modifier.fillMaxWidth())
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
