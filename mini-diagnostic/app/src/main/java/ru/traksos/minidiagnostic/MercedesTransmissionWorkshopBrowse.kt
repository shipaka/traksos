package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier

// Do not dispatch on a shared four-digit code, selector name or vehicle model alone.
internal object MercedesTransmissionWorkshopBrowse {
    enum class Edition(val title:String){
        GSII("GS II · 715.5 / AD00.19-N-9012GA"),
        AGS("Atego · AGS GE1 (вторичная таблица)"),
        POWERSHIFT("PowerShift 1 / 2 / Fleet")
    }
    private const val GS_PDF="https://manuals-free.com/uploads/files/2021-10/1634883905_mercedes-benz-actros-932314-gs-manual-pdf.pdf"
    private const val AGS_PDF="https://manuals.plus/m/91e23294b9a0d44e16f1234ece712c4e2a64a135250576f486ed99ad112af694.pdf"
    data class Selection(val edition:Edition,val series:Int?=null,val gearbox:String="",val options:Set<String> = emptySet(),
        val model:String="",val das2009:Boolean=false,val confirmed:Boolean=false)
    fun available(maker:String?,system:TruckSystem)=(maker==null||maker=="Mercedes-Benz")&&
        system in setOf(TruckSystem.UNKNOWN,TruckSystem.TRANSMISSION)
    private fun gs(s:Selection)=s.series in setOf(930,932,933,934)&&s.gearbox.matches(Regex("715\\.5[0-9]{2}"))&&
        s.options==setOf("GE2")
    private fun ags(s:Selection)=s.options==setOf("GE1")
    private fun repair(group:String,title:String,id:String,r:MiniRepairReference)=PilotWorkshopCard(
        group,r.scope,title,listOf("Узел: "+r.location)+r.checks+r.measurements+listOfNotNull(r.wiring),
        r.materials.joinToString(" · "){it.url},id)
    private val gsGroups=mapOf("network" to "Сети CAN","config" to "Конфигурация / блок","clutch" to "Сцепление",
        "split" to "Делитель","gear" to "Включение передачи","gate" to "Выбор ряда","range" to "Диапазон",
        "speed" to "Обороты","power" to "Питание","brake" to "Тормоз вала","temp" to "Температура","valves" to "Клапаны")
    private val agsGroups=mapOf("net" to "Сети CAN","power" to "Питание","sensorPower" to "Питание датчиков",
        "config" to "Конфигурация","pump" to "Насос","pressure" to "Давление","relay" to "Реле",
        "valve" to "Клапаны","gear" to "Передачи","gate" to "Ряд","clutch" to "Сцепление","speed" to "Обороты")
    fun cards(s:Selection):List<PilotWorkshopCard>{
        if(!s.confirmed)return emptyList()
        return when(s.edition){
            Edition.GSII->{
                if(!gs(s))return emptyList()
                val r=MercedesGsIi7155Reference
                val scope="GS II · BM"+s.series+" · "+s.gearbox+" · GE2 · отдельная редакция AD00.19-N-9012GA"
                val codes=r.entries.mapNotNull{e->
                    MiniFullRepairCatalog.mercedesGsIi(r.EDITION,s.series,e.code)?.let{card->
                        repair("DTC · "+(gsGroups[e.group]?:e.group),e.code+" · "+e.meaning,e.code,card)
                    }
                }
                val components=r.components.map{c->PilotWorkshopCard("GS7 · обозначения компонентов",scope,c.id+" · "+c.label,
                    listOf("Обозначение на схеме GF26.20-W-3007MP, не физический контакт. Проверить VIN и установленный блок."),GS_PDF+"#page=15",c.id)}
                val parameters=if(s.das2009&&s.model=="932.314"&&s.series==932)
                    r.dasParameters("DAS_04_2009",s.model).map{v->
                        PilotWorkshopCard("DAS 04/2009 · параметры","Actros 932.314, конкретное издание DAS",v.name+" · "+v.label,
                            listOf("Подпись параметра, не команда запроса, PID или универсальная норма.",r.ambiguous),GS_PDF+"#page=39 · "+GS_PDF+"#page=40",v.name)
                    }else emptyList()
                codes+components+parameters
            }
            Edition.AGS->{
                if(!ags(s))return emptyList()
                val r=MercedesAgsGe1Reference
                val scope="Atego AGS GE1 · учебное исполнение 10/03; таблица кодов вторичная, версия ЭБУ не установлена"
                val codes=r.entries.mapNotNull{e->MiniFullRepairCatalog.mercedesAgsGe1(r.EDITION,s.options,e.code)?.let{card->
                    repair("DTC · "+(agsGroups[e.group]?:e.group),e.code+" · "+e.meaning,e.code,card)
                }}
                val components=r.components.map{c->PilotWorkshopCard("AGS · компоненты",scope,c.id+" · "+c.role,
                    listOf("Назначение по учебному источнику, не подтверждённая монтажная распиновка."),AGS_PDF+"#page="+c.page,c.id)}
                val limits=r.limits.map{v->PilotWorkshopCard("AGS · гидравлика и условия",scope,v.condition,
                    listOf(v.value,"Высокое давление. Условия только учебного GE1. Не вскрывать систему под давлением, не запускать обучение из справочника."),AGS_PDF+"#page="+v.page,v.id)}
                val messages=r.learning.mapNotNull{m->MiniFullRepairCatalog.mercedesAgsGe1Learning(r.EDITION,s.options,m.message)?.let{card->
                    repair("Сообщения обучения · не DTC",m.message+" · "+m.meaning,m.message,card)
                }}
                codes+components+limits+messages
            }
            Edition.POWERSHIFT->{
                if(s.options.size!=1)return emptyList()
                MercedesPowerShift12Reference.available(s.series,s.gearbox,s.options).mapNotNull{c->
                    MiniFullRepairCatalog.mercedesPowerShift12(s.series,s.gearbox,s.options,c.id)?.let{r->
                        repair("Симптомы · "+s.options.single(),c.title,c.id,r)
                    }
                }
            }
        }
    }
}

@Composable
internal fun MercedesTransmissionWorkshopContent(maker:String?,system:TruckSystem){
    if(!MercedesTransmissionWorkshopBrowse.available(maker,system))return
    var expanded by remember(maker,system){mutableStateOf(false)}
    OutlinedButton(onClick={expanded=!expanded},modifier=Modifier.fillMaxWidth()){
        Text(if(expanded)"Скрыть коробки передач" else "Mercedes · GS II / AGS / PowerShift")
    }
    if(!expanded)return
    Text("Выбирайте заводское исполнение, не совпадающий код. AGS — гидравлическая система, GS II и PowerShift — другие поколения.",style=MaterialTheme.typography.bodySmall)
    var edition by remember{mutableStateOf<MercedesTransmissionWorkshopBrowse.Edition?>(null)}
    MercedesTransmissionWorkshopBrowse.Edition.entries.forEach{e->
        TextButton(onClick={edition=e},enabled=edition!=e,modifier=Modifier.fillMaxWidth()){Text(e.title)}
    }
    val chosen=edition?:return
    var series by remember(chosen){mutableStateOf("")}
    var gearbox by remember(chosen){mutableStateOf("")}
    var opt by remember(chosen){mutableStateOf("")}
    var das by remember(chosen){mutableStateOf(false)}
    var model by remember(chosen){mutableStateOf("")}
    if(chosen!=MercedesTransmissionWorkshopBrowse.Edition.AGS){
        OutlinedTextField(series,{series=it.filter(Char::isDigit).take(3)},label={Text("BM (930, 932, 933, 934)")},singleLine=true,modifier=Modifier.fillMaxWidth())
        OutlinedTextField(gearbox,{gearbox=it.take(7)},label={Text("Полный тип КПП, например 715.523")},singleLine=true,modifier=Modifier.fillMaxWidth())
    }
    val options=when(chosen){
        MercedesTransmissionWorkshopBrowse.Edition.GSII->listOf("GE2")
        MercedesTransmissionWorkshopBrowse.Edition.AGS->listOf("GE1")
        MercedesTransmissionWorkshopBrowse.Edition.POWERSHIFT->listOf("GE3","GE7","GE8")
    }
    Row{options.forEach{o->TextButton(onClick={opt=o},enabled=opt!=o){Text(o)}}}
    if(chosen==MercedesTransmissionWorkshopBrowse.Edition.GSII){
        Row{Checkbox(checked=das,onCheckedChange={das=it});Text("Отдельно: DAS 04/2009")}
        if(das)OutlinedTextField(model,{model=it.take(7)},label={Text("Точная модель (932.314)")},singleLine=true,modifier=Modifier.fillMaxWidth())
    }
    var confirmed by remember(chosen,series,gearbox,opt,das,model){mutableStateOf(false)}
    Row{Checkbox(checked=confirmed,onCheckedChange={confirmed=it});Text("Сверены VIN, опция, тип блока и редакция источника")}
    if(!confirmed)return
    val selection=MercedesTransmissionWorkshopBrowse.Selection(chosen,series.toIntOrNull(),gearbox,setOf(opt).filter{it.isNotBlank()}.toSet(),model,das,confirmed)
    val cards=remember(selection){MercedesTransmissionWorkshopBrowse.cards(selection)}
    if(cards.isEmpty()){Text("Нет точного соответствия. Проверьте исполнение.");return}
    var group by remember(selection){mutableStateOf<String?>(null)}
    cards.groupBy{it.group}.forEach{(key,rows)->TextButton(onClick={group=key},modifier=Modifier.fillMaxWidth()){Text(key+" ("+rows.size+")")}}
    val selected=group?:return
    var query by remember(selection,selected){mutableStateOf("")}
    var page by remember(selection,selected){mutableIntStateOf(0)}
    OutlinedTextField(query,{query=it.take(100);page=0},label={Text("Код, узел, симптом или параметр")},singleLine=true,modifier=Modifier.fillMaxWidth())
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
