package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier

// Independent workshop checks, not live test commands. Numeric values are specific
// to the cited WIS document, engine/model and test conditions.
internal object MercedesEngineWorkshopReference {
    private val heavy=setOf("470.9","471.9","473.9")
    private val all=heavy+"936.9"
    data class Selection(val series:Int?,val engine:String,val end:Int?=null,val generation2:Boolean?=null)
    data class Entry(val id:String,val group:String,val title:String,val check:String,val value:String?,
        val source:String,val engines:Set<String>,val variant:String="any"){
        fun matches(s:Selection):Boolean{
            if(s.series !in setOf(963,964)||s.engine !in engines)return false
            return when(variant){
                "early471"->s.engine=="471.9"&&s.end!=null&&s.end in 1..32690
                "later471orHeavy"->s.engine in setOf("470.9","473.9")||(s.engine=="471.9"&&s.end!=null&&s.end>=32691)
                "limitValve1"->(s.engine=="473.9"||((s.engine=="470.9"||(s.engine=="471.9"&&s.end!=null&&s.end>=32691))&&s.generation2==false))
                "limitValve2"->(s.engine=="470.9"||(s.engine=="471.9"&&s.end!=null&&s.end>=32691))&&s.generation2==true
                else->variant=="any"
            }
        }
        fun card(s:Selection)=PilotWorkshopCard(group,"BM"+s.series+" · OM"+s.engine+" · указанная редакция WIS"+
            (if(variant=="any")"" else " · подтверждённое исполнение топливной системы"),title,
            listOfNotNull(check,value?.let{"Контрольное значение: "+it},
                "Только справочник: подтвердить VIN, номер двигателя и условия оригинальной процедуры. Не выполнять активный тест из Mini."),
            source,id)
    }
    private fun e(id:String,group:String,title:String,check:String,value:String?,doc:String,
        engines:Set<String> = heavy,variant:String="any",lang:String="en")=
        Entry(id,group,title,check,value,"https://emdi.app/"+lang+"/documents/"+doc,engines,variant)
    private const val F="Топливная аппаратура"
    private const val O="Смазка"
    private const val C="Компрессия и ГРМ"
    private const val W="Охлаждение"
    val entries=listOf(
        e("fuel-leak",F,"Герметичность низкого давления",
            "Если запуск затруднён или после стоянки падает подача, сначала исключить утечки низкого контура. Проверка выполняется специалистом штатной оснасткой; не применять это значение к рабочему давлению подачи или рампе.",
            "Испытание около 5 бар, 30 мин; допустимое падение до 0,1 бар (BE47.00-N-1001-01F).","ar0700w1506h",lang="en-us"),
        e("fuel-after-pump",F,"После ремонта ТНВД двигатель не запускается",
            "После работ на насосе высокого давления низкий контур обязательно заполнить штатной установкой. Не прокручивать незаполненный насос: возможно повреждение. Ручная подкачка не заменяет указанное заполнение.",
            null,"ar0716w1007h",lang="en-us"),
        e("fuel-prime-early",F,"Ручная подкачка · ранний OM471",
            "При отсутствии работ на ТНВД использовать соответствующую процедуру подкачки раннего исполнения. Полный номер двигателя определяет редакцию.",
            null,"ar0716w100701h",setOf("471.9"),"early471"),
        e("fuel-prime-late",F,"Ручная подкачка · OM470/поздний OM471/OM473",
            "Отдельная процедура ручной подкачки, когда ТНВД не ремонтировался. После вскрытия ТНВД применять заполнение установкой, а не эту карточку.",
            null,"ar0716w100701ha",heavy,"later471orHeavy",lang="en-us"),
        e("fuel-converter",F,"Ранний OM471 · обратный поток преобразователя давления",
            "При диагностике падения давления сравнить подачу и обратный поток на предусмотренной точке по руководству. Документ индексирует штатный тест XENTRY; численная норма и схема соединений не проверены.",
            null,"ar0716w0150h",setOf("471.9"),"early471"),
        e("fuel-needle",F,"Ранний OM471 · обратный поток клапанов иглы форсунки",
            "Не смешивать с обратным потоком преобразователя давления. Для данной версии предусмотрено отдельное измерение штатной оснасткой. Не отсоединять трубки работающей рампы.",
            null,"ar0716w0155h",setOf("471.9"),"early471"),
        e("fuel-limit-early",F,"Ранний OM471 · клапан ограничения давления",
            "Выбрать процедуру по конечному номеру двигателя; отличать утечку клапана рампы от утечки форсунок. Численную норму брать из соответствующего руководства.",
            null,"ar0716w0160h",setOf("471.9"),"early471"),
        e("fuel-limit-base",F,"Клапан ограничения давления · первая редакция",
            "Индекс WIS отдельно выделяет OM470 без M5A, поздний OM471 без M5B и OM473. Проверять обратный поток по соответствующей процедуре; не применять нормы другой редакции.",
            null,"ar0716w0160ha",heavy,"limitValve1"),
        e("fuel-limit-gen2",F,"Клапан ограничения давления · M5A/M5B",
            "Вторая генерация OM470/OM471 имеет отдельную процедуру. Сверить опционный код и номер двигателя; не переносить результаты раннего теста.",
            null,"ar0716w0160hb",setOf("470.9","471.9"),"limitValve2"),
        e("fuel-rail",F,"Запрошенное давление рампы не достигается",
            "Сохранить параметры при проявлении дефекта, проверить фактическую низкую подачу и отделить утечку форсунок от ограничения давления. Для измерения топлива предусмотрена штатная направляемая процедура; численные нормы не установлены.",
            null,"ar0716w0170h"),
        e("fuel-35040e",F,"MCM 35040E · быстро падает давление после остановки",
            "Бюллетень 2019 связывает этот код с возможной эрозией седла клапана форсунки и внутренней утечкой. Проверить качество топлива и результат штатной диагностики; код сам по себе не доказывает неисправность каждой форсунки.",
            null,"si0716w0023a",all),
        e("oil-test",O,"Давление масла · где измерять",
            "Сначала проверить уровень масла, сравнить показание B604 с механическим манометром в предусмотренной точке рядом с датчиком. При предупреждении о низком давлении не продолжать эксплуатацию.",
            "Температура масла 80–100 °C при штатной проверке.","ar1800w1250h",lang="fi"),
        e("oil-idle",O,"Давление масла при 500 об/мин",
            "Норма относится к прогретому маслу при механическом измерении, не к напряжению датчика.",
            "Не менее 0,6 бар; масло 80–100 °C.","ar1800w1250h",lang="fi"),
        e("oil-1100",O,"Давление масла при 1100 об/мин",
            "Не считать это порогом для всех оборотов; при недостаточном давлении выяснить механическую причину.",
            "Не менее 1,8 бар; масло 80–100 °C.","ar1800w1250h",lang="fi"),
        e("oil-1800-470",O,"OM470 · давление масла при 1800 об/мин",
            "Редакция 2020 разделяет OM470 и OM471/473. Не использовать больший предел другой модели.",
            "Не менее 2,8 бар; масло 80–100 °C.","ar1800w1250h",setOf("470.9"),lang="fi"),
        e("oil-1800-471",O,"OM471/473 · давление масла при 1800 об/мин",
            "Проверять прогретый двигатель по отдельной колонке таблицы. При низком давлении исключить неисправность измерения и механические причины.",
            "Не менее 3,3 бар; масло 80–100 °C.","ar1800w1250h",setOf("471.9","473.9"),lang="fi"),
        e("compression",C,"Механическая компрессия",
            "При неравномерной работе сравнить цилиндры в штатной процедуре с отключением подачи через XENTRY и специальным оборудованием. Это не команда Mini. Не импровизировать с отключением форсунок и не вскрывать рампу под давлением.",
            "32–40 бар по таблице BE01.00-N-1001-01O; процедура при ОЖ около 80 °C.","ar0100w1200h"),
        e("compression-diff",C,"Разброс компрессии между цилиндрами",
            "При одинаковых условиях измерения сопоставить максимальный и минимальный результат. При выходе за допуск искать утечки цилиндра и неисправность ГРМ, а не заменять форсунку по одному тесту.",
            "Разница не более 4 бар (BE01.00-N-1002-01O).","be0100n100001o"),
        e("valve-intake",C,"Тепловой зазор впускных клапанов",
            "Сверить положение ГРМ и температурные условия полной процедуры регулировки. Повторно проверить зазор после фиксации.",
            "0,40 мм, контрольный допуск ±0,05 мм.","ap0530w056001h"),
        e("valve-exhaust",C,"Тепловой зазор выпускных клапанов",
            "Проверять на требуемом положении кулачка, не переносить значение на другие серии двигателей.",
            "0,60 мм, контрольный допуск ±0,05 мм.","ap0530w056001h"),
        e("coolant-leak",W,"Падает уровень охлаждающей жидкости",
            "На остывшем двигателе выполнить штатную проверку герметичности. При отсутствии наружной утечки рассматривать внутреннюю, включая охладитель EGR. Не открывать горячую систему.",
            "1,0 бар, 5–10 мин; допустимое падение 0 бар (BE20.30-N-1001-01H).","ar2000w1010h",all),
        e("coolant-two-sensors",W,"Различаются температуры ОЖ на входе и выходе",
            "B606 и B607 контролируют разные участки. Сравнить холодные показания, затем изменение температур при прогреве, уровень и циркуляцию. Универсальный допустимый перепад не установлен.",
            null,"gf2000w0001h"),
        e("coolant-overheat",W,"Перегрев при нагрузке",
            "Проверить циркуляцию, радиатор, привод насоса, термостат и вентилятор; при M7T отдельно проверить управление насосом и скорость. Не выполнять проверки возле вращающихся деталей.",
            null,"gf2000w0001h"),
        e("coolant-oil",W,"Высокая температура масла при нормальной ОЖ",
            "В описанном масляно-водяном модуле отдельный термостат масла; сравнить реальные температуры и состояние теплообмена. Указанная температура относится к функции термостата, не к порогу DTC.",
            "Начало открытия масляного термостата при 115 °C по функциональному описанию.","gf2000w0001h")
    )
    fun cards(s:Selection)=entries.filter{it.matches(s)}.map{it.card(s)}
    fun available(maker:String?,system:TruckSystem)=(maker==null||maker=="Mercedes-Benz")&&
        system in setOf(TruckSystem.UNKNOWN,TruckSystem.ENGINE)
}
@Composable
internal fun MercedesEngineWorkshopContent(maker:String?,system:TruckSystem){
    if(!MercedesEngineWorkshopReference.available(maker,system))return
    var expanded by remember(maker,system){mutableStateOf(false)}
    OutlinedButton(onClick={expanded=!expanded},modifier=Modifier.fillMaxWidth()){
        Text(if(expanded)"Скрыть механическую диагностику" else "Mercedes · двигатель · механика, топливо, охлаждение")
    }
    if(!expanded)return
    Text("WIS BM963/964. Нормы только для выбранного двигателя и процедуры, не универсальная таблица Actros.",style=MaterialTheme.typography.bodySmall)
    var series by remember{mutableStateOf<Int?>(null)}
    var engine by remember{mutableStateOf("")}
    var end by remember{mutableStateOf("")}
    var gen2 by remember{mutableStateOf<Boolean?>(null)}
    Row{listOf(963,964).forEach{v->TextButton(onClick={series=v},enabled=series!=v){Text("BM"+v)}}}
    listOf("470.9","471.9","473.9","936.9").chunked(2).forEach{row->
        Row{row.forEach{v->TextButton(onClick={engine=v},enabled=engine!=v){Text("OM"+v)}}}
    }
    OutlinedTextField(end,{end=it.filter(Char::isDigit).take(6)},label={Text("Конечный номер двигателя (для OM471)")},singleLine=true,modifier=Modifier.fillMaxWidth())
    Row{
        TextButton(onClick={gen2=false},enabled=gen2!=false){Text("Без M5A/M5B")}
        TextButton(onClick={gen2=true},enabled=gen2!=true){Text("M5A/M5B")}
        TextButton(onClick={gen2=null},enabled=gen2!=null){Text("Неизвестно")}
    }
    val selection=MercedesEngineWorkshopReference.Selection(series,engine,end.toIntOrNull(),gen2)
    val cards=remember(selection){MercedesEngineWorkshopReference.cards(selection)}
    if(cards.isEmpty()){Text("Выберите BM и двигатель.");return}
    var group by remember(selection){mutableStateOf<String?>(null)}
    cards.groupBy{it.group}.forEach{(key,rows)->TextButton(onClick={group=key},modifier=Modifier.fillMaxWidth()){Text(key+" ("+rows.size+")")}}
    val selected=group?:return
    var confirmed by remember(selection,selected){mutableStateOf(false)}
    var query by remember(selection,selected){mutableStateOf("")}
    var page by remember(selection,selected){mutableIntStateOf(0)}
    Row{Checkbox(checked=confirmed,onCheckedChange={confirmed=it;page=0});Text("Сверены VIN, двигатель и условия WIS")}
    if(!confirmed)return
    OutlinedTextField(query,{query=it.take(100);page=0},label={Text("Симптом или параметр")},singleLine=true,modifier=Modifier.fillMaxWidth())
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
