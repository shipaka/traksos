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
    val listState=rememberLazyListState()
    fun back(){
        when{
            state.cables->state.cables=false
            model!=null->{state.selected=null;state.year=null}
            else->search.browser=null
        }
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
    MiniFullscreenDialog(if(state.cables)"Переходники и реле" else model?.pick?.title?.let{if(master)it else MiniProtocolGuide.plain(it)} ?: "Все модели и маршруты",
        {back()},canClose=available,showConnection=false){
        if(master && state.cables){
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
            Row(Modifier.fillMaxWidth().padding(horizontal=12.dp),horizontalArrangement=Arrangement.SpaceBetween){
                FilterChip(state.onlyReady,{state.onlyReady=!state.onlyReady},{Text("Есть маршрут")})
                if(master)TextButton(onClick={state.cables=true}){Text("Переходники и реле")}
            }
            if(!loaded) LinearProgressIndicator(Modifier.fillMaxWidth()) else {
                val rows=remember(state.query,state.onlyReady){MiniRouteCatalog.filter(state.query,state.onlyReady)}
                LaunchedEffect(state.query,state.onlyReady){listState.scrollToItem(0)}
                LazyColumn(Modifier.weight(1f).fillMaxWidth().padding(horizontal=16.dp),state=listState){
                    item{Text("Моделей и исполнений · "+rows.size+". Серые карточки открываются для просмотра. Годы указаны для подбора профиля.",style=MaterialTheme.typography.bodySmall)}
                    if(rows.isEmpty() && state.query.isNotBlank())item{Text("Совпадений нет. Измените запрос или снимите фильтр маршрутов.")}
                    if(state.query.isBlank()){
                        item{MiniSettingsHeading("Прицеп · ISO 7638")}
                        items(listOf(false,true)){wabco->
                            val plan=MiniDriverPlan.trailer(wabco)
                            MiniGuidedChoiceRow(plan.title,available){review(plan)}
                        }
                        item{Text("Haldex EB+ · пока схема без опроса",color=MaterialTheme.colorScheme.onSurfaceVariant,modifier=Modifier.clickable{state.cables=true}.padding(vertical=10.dp))}
                        item{MiniSettingsHeading("Грузовики")}
                    }
                    items(rows,key={it.pick.title}){row->
                        val grey=if(master)row.active.isEmpty() else !row.automatic
                        val ink=if(grey)MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha=0.76f) else MaterialTheme.colorScheme.onSurface
                        Column(Modifier.fillMaxWidth().clickable(enabled=available){state.selected=row;state.year=null}.padding(vertical=12.dp)){
                            Text(if(master)row.pick.title else MiniProtocolGuide.plain(row.pick.title),style=MaterialTheme.typography.titleMedium,color=ink)
                            Text(if(master)row.status else if(grey)"Нет автоматического чтения" else "Доступно чтение",style=MaterialTheme.typography.bodyMedium,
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
            Text("Выберите год машины",modifier=Modifier.padding(horizontal=16.dp))
            LazyRow(Modifier.padding(horizontal=12.dp),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                items(model.editions.sortedByDescending{it.available}){e->
                    FilterChip(e.year==year,{state.year=e.year},{Text(e.year.toString()+if(e.available)" •" else "")})
                }
            }
            key(model.pick,year){
                LazyColumn(Modifier.weight(1f).fillMaxWidth().padding(16.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
                    if(edition==null || year==null)item{
                        Text(if(model.active.isEmpty())"Справка. Для этой модели пока нет полного пути до чтения."
                            else "Точкой отмечены годы с доступным действием. Комплектацию и разъём нужно сверить отдельно.")
                    }else{
                        if(!edition.available)item{Text(if(master)model.reason(year) else "Для этого года пока нет автоматического чтения.",color=MaterialTheme.colorScheme.onSurfaceVariant)}
                        if(make=="Mercedes-Benz" && name=="Actros 3" && year in 2009..2013) {
                            val mp3=MiniRouteCatalog.models.singleOrNull{it.make==make && it.model=="Actros MP3"}
                            if(mp3!=null && mp3.active.any{it.year==year})item{
                                MiniGuidedChoiceRow("Проверить исполнение Actros MP3 · "+year,available){state.selected=mp3}
                            }
                        }
                        if(!master && edition.available && !edition.automatic)item{Text("Для этого исполнения пока нет автоматического чтения.")}
                        if(master && edition.available)item{Text("Сверьте исполнение машины перед пробным чтением.")}
                        val options=edition.plans.filter{p->
                            (!p.requiresMaster || master) && !(p.requiresMaster && p.isVolvo && edition.plans.any{auto->
                                auto.socket?.mode==MiniDriverSockets.Mode.LEGACY && auto.truck==p.truck &&
                                    auto.primary==p.primary && auto.requirement==p.requirement
                            })
                        }
                        items(options){plan->
                            val label=if(!master)MiniProtocolGuide.plain(MiniDriverRanges.choiceLabel(plan)) else (if(plan.socket!=null)"Авто · " else "")+MiniRouteCatalog.caption(plan)
                            if(plan.requiresMaster && !master)Text("Для запуска нужен доступ мастера.")
                            MiniGuidedChoiceRow(label,available && (!plan.requiresMaster || master)){review(plan)}
                            if(master)RouteInfo("Блоки, подключение и команды · "+label){MiniRouteCatalog.explain(plan)}
                        }
                        if(master)edition.volvo?.let{v->item{
                            val paths=MiniVolvoRead.routes(v)
                            val old=paths.first().legacy()
                            if(!master)Text("Фирменное чтение доступно мастеру.")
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
