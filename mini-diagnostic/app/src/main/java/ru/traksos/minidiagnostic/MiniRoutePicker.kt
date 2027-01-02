package ru.traksos.minidiagnostic

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Persist navigation only. Returning to a route always goes through review again. */
internal class MiniRouteBrowser {
    var query by mutableStateOf("")
    var onlyReady by mutableStateOf(false)
    var selected by mutableStateOf<MiniRouteCatalog.Model?>(null)
    var year by mutableStateOf<Int?>(null)
    var cables by mutableStateOf(false)
    private var linkedFrom:Pair<MiniRouteCatalog.Model,Int>?=null

    fun openRelated(model:MiniRouteCatalog.Model,master:Boolean){
        val origin=selected ?: return
        val y=year ?: return
        if(model.editions.none{it.year==y && it.canChooseRoute(master)})return
        linkedFrom=origin to y
        selected=model
    }

    fun back(master:Boolean):Boolean {
        if(cables){
            cables=false
            if(master)return true
        }
        if(selected==null)return false
        selected=linkedFrom?.first
        year=linkedFrom?.second
        linkedFrom=null
        return true
    }
}

// Presentation only. A visible option must still pass plan.permitted on selection.
internal fun MiniRouteCatalog.Edition.canChooseRoute(master:Boolean)=if(master)available else automatic
internal fun MiniRouteCatalog.Model.canChooseRoute(master:Boolean)=if(master)active.isNotEmpty() else automatic
internal fun miniRouteModels(query:String,onlyReady:Boolean,master:Boolean):List<MiniRouteCatalog.Model>{
    val rows=MiniRouteCatalog.filter(query,onlyReady)
    return if(onlyReady && !master)rows.filter{it.automatic} else rows
}

internal fun MiniRouteCatalog.Edition.visiblePlans(master:Boolean)=plans.filter{p->
    (!p.requiresMaster || master) && !(p.requiresMaster && p.isVolvo && plans.any{auto->
        auto.socket?.mode==MiniDriverSockets.Mode.LEGACY && auto.truck==p.truck &&
            auto.primary==p.primary && auto.requirement==p.requirement
    })
}

@Composable
private fun RouteInfo(label:String,body:()->String) {
    var show by remember(label){mutableStateOf(false)}
    OutlinedButton(onClick={show=!show},modifier=Modifier.fillMaxWidth()){
        Text((if(show)"− " else "+ ")+label)
    }
    if(show) SelectionContainer { Text(remember(label){body()},style=MaterialTheme.typography.bodyMedium) }
}

@Composable
internal fun MiniRoutePicker(search:MiniDriverSearch,state:MiniRouteBrowser,available:Boolean,
                            master:Boolean,openVolvo:(MiniSelectedRead)->Unit) {
    val loaded by produceState(false){withContext(Dispatchers.Default){MiniRouteCatalog.models.size};value=true}
    val model=state.selected
    val listState=key(state.query,state.onlyReady,master){rememberLazyListState()}
    val cables=master && state.cables
    LaunchedEffect(master){if(!master)state.cables=false}
    fun back(){
        if(!state.back(master))search.browser=null
    }
    fun review(plan:MiniDriverPlan){
        if(!available || search.running || !plan.permitted(master))return
        search.garage=null
        search.direct=true
        search.manualPlan=false
        search.tuning=master
        search.tap(if(plan.primary.first() is MiniDriverStep.Trailer)MiniTap.TRAILER else MiniTap.TRUCK)
        search.select(plan)
    }
    val title=when {
        cables->"Переходники и реле"
        model!=null->if(master)model.pick.title else MiniProtocolGuide.plain(model.pick.title)
        master->"Все модели и маршруты"
        else->"Справка по моделям"
    }
    MiniFullscreenDialog(title,
        {back()},canClose=available,showConnection=false){
        if(cables){
            LazyColumn(Modifier.weight(1f).fillMaxWidth().padding(16.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
                item{Text("Схемы для разных исполнений. У одинаковых разъёмов могут отличаться выводы. Эти таблицы не переключают реле.")}
                items(MiniLegacySockets.rows){row->RouteInfo(row.make+" · "+row.title){row.mapping+"\n\n"+row.source}}
                item{MiniSettingsHeading("CDP+ · одноплатная схема")}
                item{Text(MiniRelayGuide.limitations)}
                items(MiniRelayGuide.all){line->SelectionContainer{Text(line)}}
            }
        }else if(model==null){
            OutlinedTextField(state.query,{state.query=it.take(72)},singleLine=true,
                label={Text("Марка, модель или двигатель")},modifier=Modifier.fillMaxWidth().padding(horizontal=14.dp))
            if(!loaded) LinearProgressIndicator(Modifier.fillMaxWidth()) else {
                val rows=remember(state.query,state.onlyReady,master){miniRouteModels(state.query,state.onlyReady,master)}
                val trailers=remember(state.query){
                    listOf(false,true).map{MiniDriverPlan.trailer(it)}.filter{
                        ("Прицеп "+it.title).contains(state.query.trim(),true)
                    }
                }
                val haldex=!state.onlyReady && "Прицеп Haldex EB+".contains(state.query.trim(),true)
                LazyColumn(Modifier.weight(1f).fillMaxWidth().padding(horizontal=16.dp),state=listState){
                    item{
                        FilterChip(state.onlyReady,{state.onlyReady=!state.onlyReady},
                            {Text(if(master)"Есть маршрут" else "Только с автопоиском")})
                    }
                    if(master)item{TextButton(onClick={state.cables=true}){Text("Переходники и реле")}}
                    if(rows.isEmpty() && trailers.isEmpty() && !haldex)item{
                        Text(if(state.onlyReady)"Совпадений нет. Измените запрос или снимите фильтр." else "Совпадений нет. Измените запрос.")
                    }
                    if(trailers.isNotEmpty() || haldex){
                        item{MiniSettingsHeading(if(master)"Прицеп · ISO 7638" else "Прицеп")}
                        items(trailers){plan->
                            MiniGuidedChoiceRow(plan.title,available){review(plan)}
                        }
                        if(haldex)item{
                            if(master)RouteInfo("Haldex EB+ · схемы разъёмов"){
                                MiniLegacySockets.forMake("Haldex").joinToString("\n\n"){it.title+"\n"+it.mapping+"\n"+it.source}
                            } else Text("Haldex EB+ · чтение пока недоступно",
                                color=MaterialTheme.colorScheme.onSurfaceVariant,modifier=Modifier.padding(vertical=10.dp))
                        }
                    }
                    if(rows.isNotEmpty())item{MiniSettingsHeading("Грузовики · "+rows.size)}
                    items(rows,key={it.pick.title}){row->
                        val grey=!row.canChooseRoute(master)
                        val ink=if(grey)MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha=0.76f) else MaterialTheme.colorScheme.onSurface
                        Column(Modifier.fillMaxWidth().clickable(enabled=available){state.selected=row;state.year=null}.padding(vertical=12.dp)){
                            Text(if(master)row.pick.title else MiniProtocolGuide.plain(row.pick.title),style=MaterialTheme.typography.titleMedium,color=ink)
                            Text(if(master)row.status else if(grey)"Только справка" else "Доступен автопоиск",style=MaterialTheme.typography.bodyMedium,
                                color=if(grey)ink else MaterialTheme.colorScheme.primary)
                        }
                        HorizontalDivider()
                    }
                }
            }
        }else{
            val year=state.year
            val edition=model.editions.firstOrNull{it.year==year}
            val make=model.make
            val name=model.model
            val years=remember(model,master){model.editions.sortedByDescending{it.canChooseRoute(master)}}
            val yearList=key(model.pick,master){
                rememberLazyListState(initialFirstVisibleItemIndex=years.indexOfFirst{it.year==year}.coerceAtLeast(0))
            }
            key(model.pick,year,master){
                LazyColumn(Modifier.weight(1f).fillMaxWidth().padding(16.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
                    item{Text("Выберите год машины")}
                    item{
                        LazyRow(state=yearList,horizontalArrangement=Arrangement.spacedBy(6.dp)){
                            items(years,key={it.year}){e->
                                FilterChip(e.year==year,{state.year=e.year},{Text(e.year.toString()+if(e.canChooseRoute(master))" •" else "")})
                            }
                        }
                    }
                    if(edition==null || year==null)item{
                        Text(if(!model.canChooseRoute(master))"Для этой модели чтение через адаптер пока недоступно."
                            else "Точкой отмечены годы, для которых доступно чтение. Сверьте комплектацию и разъём.")
                    }else{
                        if(!edition.canChooseRoute(master))item{Text(if(master)model.reason(year) else "Для этого года пока нет автоматического чтения.",color=MaterialTheme.colorScheme.onSurfaceVariant)}
                        if(make=="Mercedes-Benz" && name=="Actros 3" && year in 2009..2013) {
                            val mp3=MiniRouteCatalog.models.singleOrNull{it.make==make && it.model=="Actros MP3"}
                            if(mp3!=null && mp3.editions.any{it.year==year && it.canChooseRoute(master)})item{
                                MiniGuidedChoiceRow("Проверить исполнение Actros MP3 · "+year,available){state.openRelated(mp3,master)}
                            }
                        }
                        if(master && edition.available)item{Text("Сверьте исполнение машины перед пробным чтением.")}
                        items(edition.visiblePlans(master)){plan->
                            val label=when{
                                master -> (if(plan.socket!=null)"Авто · " else "")+MiniRouteCatalog.caption(plan)
                                plan.udsGroup!=null || plan.isManK3 -> MiniAddressApplications.choice(plan,name)
                                else -> MiniProtocolGuide.plain(MiniDriverRanges.choiceLabel(plan))
                            }
                            MiniGuidedChoiceRow(label,available){review(plan)}
                            if(master)RouteInfo("Блоки, подключение и команды · "+label){MiniRouteCatalog.explain(plan)}
                        }
                        if(master)edition.volvo?.let{v->item{
                            val paths=MiniVolvoRead.routes(v)
                            val old=paths.first().legacy()
                            MiniGuidedChoiceRow("Volvo · выбрать блок · "+if(old)"J1708" else "CAN",master && available){openVolvo(v)}
                            RouteInfo("Адреса Volvo и команды открытия"){
                                (if(old)MiniVolvoRead.wiring(v) else "CAN · выбор конкретного адреса по схеме.")+
                                    "\nВарианты для подбора. Наличие блоков зависит от комплектации.\n\n"+
                                    paths.joinToString("\n"){p->p.title()+" · "+p.open+
                                        (if(p.legacy() && p.mid in MiniVolvoRead.listed(v))" · есть в перечне" else "")}
                            }
                        }}
                        if(master)model.selection(year)?.let{v->
                            val notes=miniChassisNotes(make,name,year)
                            if(notes.isNotBlank())item{RouteInfo("Контакты и проводка шасси"){notes}}
                            MiniConnectionYears.describe(v)?.let{detail->item{RouteInfo("Сети по годам"){detail}}}
                            MiniServiceEvidence.find(v)?.let{source->item{RouteInfo("Условия и документы"){source.note+"\n"+source.sources.joinToString("\n")}}}
                        }
                    }
                    items(MiniPanelRead.entries(make,name,year)){card->
                        RouteInfo(card.scope+" · "+MiniConnectionYears.label(card.years)){
                            "Без адаптера. Сначала сверьте исполнение по заводской документации.\n"+
                                card.fact+if(master)"\n"+card.url else ""
                        }
                    }
                    if(!master)return@LazyColumn
                    items(model.gm.filter{year==null || it.year==year}){gm->
                        RouteInfo("GM · CAN 12/13 · "+gm.year+" · только справка"){MiniGmReference.detail(gm)}
                    }
                    items(model.motors){motor->RouteInfo("Двигатель · "+motor.engine){motor.check}}
                    items(MiniDiagnosticSources.entries(make,name).filter{year==null || year in it.years}){doc->
                        RouteInfo(doc.kind.title+" · "+doc.scope){doc.fact+"\n"+doc.url}
                    }
                    items(MiniJ1939CivilReference.forModel(make,name)){doc->
                        RouteInfo(doc.configuration+" · "+doc.period){doc.finding+"\n"+doc.limitation+"\n"+doc.sources.joinToString("\n")}
                    }
                    items(MiniLegacySockets.forMake(make)){row->
                        RouteInfo("Сравнить разъём · "+row.title){row.mapping+"\n"+row.source}
                    }
                    MiniChassisDocuments.forMake(make)?.let{doc->item{
                        RouteInfo("Документация марки"){doc.note+"\n\n"+doc.references}
                    }}
                    item{if(master)TextButton(onClick={state.cables=true}){Text("Все переходники и реле CDP+")}}
                }
            }
        }
    }
}
