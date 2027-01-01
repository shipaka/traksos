package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

@Composable
private fun MiniSeriesRow(title:String,subtitle:String="",enabled:Boolean=true,selected:Boolean=false,onClick:()->Unit){
    OutlinedCard(onClick=onClick,enabled=enabled,modifier=Modifier.fillMaxWidth()){
        Row(Modifier.fillMaxWidth().heightIn(min=48.dp).padding(horizontal=14.dp,vertical=9.dp),verticalAlignment=Alignment.CenterVertically){
            Column(Modifier.weight(1f)){
                Text(title,fontWeight=FontWeight.SemiBold)
                if(subtitle.isNotBlank())Text(subtitle,style=MaterialTheme.typography.bodySmall)
            }
            Text(if(selected)"✓" else if(enabled)"›" else "—",style=MaterialTheme.typography.bodyMedium)
        }
    }
}

/** A single chooser used by explicit read branches and manual vehicle choice.
 * Selection commits only an existing exact model/year, never the display group. */
@Composable
internal fun MiniSeriesSelectionDialog(maker:TruckCandidate,branch:MiniReadBranch,
    initialModel:String?=null,initialYear:Int?=null,startAtYear:Boolean=false,
    guided:Boolean=false,resumeAtSelection:Boolean=false,
    showTechnicalChannels:Boolean=false,
    onClose:()->Unit,onSelect:(String,Int)->Unit){
    val groups=remember(maker){MiniVehicleSeriesCatalog.groups(maker.maker,maker.families)}
    var groupId by rememberSaveable(maker.maker,branch,initialModel,startAtYear){
        mutableStateOf(if(startAtYear||resumeAtSelection)groups.firstOrNull{initialModel in it.exactModels}?.id else null)
    }
    var year by rememberSaveable(maker.maker,branch,initialModel,startAtYear,resumeAtSelection){
        val g=groups.firstOrNull{initialModel in it.exactModels}
        val variants=if(resumeAtSelection&&initialYear!=null&&g!=null)MiniVehicleSeriesCatalog.variants(maker.maker,g,initialYear,
            {MiniReadModels.years(maker.maker,it)},{m,y->miniCatalogModelAvailable(branch,maker.maker,m)&&miniCatalogYearAvailable(branch,maker.maker,m,y)}) else emptyList()
        mutableStateOf(initialYear.takeIf{variants.size>1})
    }
    var query by remember(groupId,year){mutableStateOf("")}
    val group=groups.firstOrNull{it.id==groupId}
    val yearScope=group?.let{if(startAtYear)MiniVehicleSeriesCatalog.exactOnly(it,initialModel) ?: it else it}
    val yearsFor=remember(maker){maker.families.associateWith{MiniReadModels.years(maker.maker,it)}}
    val canModel=remember(maker,branch){maker.families.associateWith{miniCatalogModelAvailable(branch,maker.maker,it)}}
    fun available(model:String,y:Int)=canModel[model]==true && miniCatalogYearAvailable(branch,maker.maker,model,y)
    fun valid(model:String,y:Int)=model in maker.families && y in MiniVehicleSeriesCatalog.validYears(maker.maker,model,yearsFor[model].orEmpty()) && available(model,y)
    fun commit(model:String,y:Int){if(valid(model,y))onSelect(model,y)}
    var expandedChannels by rememberSaveable(maker.maker,groupId,branch){mutableStateOf(false)}
    val channels=showTechnicalChannels && !guided && expandedChannels
    fun previous(){if(year!=null)year=null else if(group!=null && !startAtYear)groupId=null else onClose()}
    val groupAvailability=remember(maker,branch,groups){groups.associate{g->g.id to g.exactModels.any{model->
        canModel[model]==true && MiniVehicleSeriesCatalog.validYears(maker.maker,model,yearsFor[model].orEmpty()).any{y->available(model,y)}
    }}}
    MiniFullscreenDialog(when{group==null->"Модель / серия · ${maker.maker}";year==null->"Год выпуска · ${if(startAtYear && yearScope?.exactModels?.size==1)yearScope.exactModels.single() else group.title}";else->"Комплектация · ${group.title} / $year"},onClose={previous()},showConnection=!guided){
        Column(Modifier.weight(1f).fillMaxWidth().padding(horizontal=16.dp,vertical=8.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            if(!guided)TextButton(onClick={previous()}){Text("‹ Назад")}
            if(showTechnicalChannels && !guided && group!=null)TextButton(onClick={expandedChannels=!expandedChannels}){
                Text(if(channels)"Скрыть каналы" else "Показать каналы и скорости")
            }
            when {
                group==null -> {
                    OutlinedTextField(query,{query=it.take(100)},singleLine=true,modifier=Modifier.fillMaxWidth(),label={Text("Поиск серии или модели")})
                    val rows=remember(groups,query,groupAvailability){groups.filter{MiniVehicleSeriesCatalog.matches(it,query)}.sortedByDescending{groupAvailability[it.id]==true}}
                    if(!guided)Text("Серий / моделей: ${rows.size}",style=MaterialTheme.typography.labelMedium)
                    LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(6.dp)){
                        if(rows.isEmpty())item{Text("Нет совпадений")}
                        items(rows,key={it.id}){row->
                            if(guided)MiniGuidedChoiceRow(row.title,groupAvailability[row.id]==true,initialModel in row.exactModels){groupId=row.id;year=null}
                            else MiniSeriesRow(row.title,
                                if(groupAvailability[row.id]==true)"Вариантов: ${row.exactModels.size}" else "Подключение не определено",
                                enabled=groupAvailability[row.id]==true,selected=initialModel in row.exactModels){groupId=row.id;year=null}
                        }
                    }
                }
                year==null -> {
                    val rows=remember(maker,branch,group,guided){MiniVehicleSeriesCatalog.years(maker.maker,yearScope ?: group,{yearsFor[it].orEmpty()},::available).let{if(guided)miniGuidedYears(it) else it}}
                    if(!guided)Text("Годы выбора · профиль зависит от точной комплектации",style=MaterialTheme.typography.bodySmall)
                    LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(6.dp)){
                        if(rows.isEmpty())item{Text("Нет годов в каталоге")}
                        items(rows,key={it.year}){row->
                            val choose={
                                val variants=MiniVehicleSeriesCatalog.variants(maker.maker,yearScope ?: group,row.year,{yearsFor[it].orEmpty()},::available)
                                // Only an exact model commits, never a series name.
                                if(variants.size==1 && variants.single().available)commit(variants.single().model,row.year)
                                else if(variants.any{it.available})year=row.year
                            }
                            if(channels){
                                val variants=remember(group,row.year,yearScope,branch){
                                    MiniVehicleSeriesCatalog.variants(maker.maker,yearScope ?: group,row.year,{yearsFor[it].orEmpty()},::available)
                                }
                                variants.forEach { variant ->
                                    MiniChannelDetails(maker,variant.model,row.year)
                                }
                            }
                            if(guided)MiniGuidedChoiceRow(row.year.toString(),row.available,row.year==initialYear,choose)
                            else MiniSeriesRow(row.year.toString(),row.pickerAvailabilityNote,enabled=row.available,selected=row.year==initialYear,onClick=choose)
                        }
                    }
                }
                else -> {
                    val selectedYear=year ?: return@Column
                    val rows=remember(maker,branch,group,selectedYear){MiniVehicleSeriesCatalog.variants(maker.maker,group,selectedYear,{yearsFor[it].orEmpty()},::available)}
                    OutlinedTextField(query,{query=it.take(100)},singleLine=true,modifier=Modifier.fillMaxWidth(),label={Text("Поиск точного варианта")})
                    val shown=rows.filter{it.model.contains(query.trim(),true)}
                    if(!guided)Text("Выберите точную модель. Серия не заменяет идентификатор профиля.",style=MaterialTheme.typography.bodySmall)
                    LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(6.dp)){
                        if(shown.isEmpty())item{Text("Нет подходящих вариантов")}
                        items(shown,key={it.model}){row->
                            val note=if(!row.available)"Подключение не определено" else when(branch){
                                MiniReadBranch.AUTO->"Выбор машины; связь требует отдельной проверки"
                                MiniReadBranch.OEM->MiniOemCoverageIndex.status(maker.maker,row.model,selectedYear).label
                                MiniReadBranch.NETWORK->when {
                                    MiniServiceEvidence.row(maker.maker,row.model)?.years?.contains(selectedYear)==true ->
                                        "Ручная проверка по схеме шасси · подключение не определено"
                                    maker.maker=="Scania" -> "Эксперимент · подтвердить схему и кабель"
                                    else -> MiniNetworkCoverageIndex.status(maker.maker,row.model,selectedYear).label
                                }
                            }
                            if(channels)MiniChannelDetails(maker,row.model,selectedYear)
                            if(guided)MiniGuidedChoiceRow(row.model,row.available,row.model==initialModel){commit(row.model,selectedYear)}
                            else MiniSeriesRow(row.model,note,enabled=row.available,selected=row.model==initialModel){commit(row.model,selectedYear)}
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun MiniChannelDetails(maker:TruckCandidate,model:String,year:Int){
    val summary=remember(maker,model,year){miniChannelSummary(maker,model,year)}
    Column(Modifier.fillMaxWidth().padding(10.dp)){
        Text("$model · $year",fontWeight=FontWeight.SemiBold)
        Text(summary,style=MaterialTheme.typography.bodySmall)
        val notes=remember(maker,model,year){miniChassisNotes(maker.maker,model,year)}
        if(notes.isNotBlank()){
            var expanded by remember(maker,model,year){mutableStateOf(false)}
            TextButton(onClick={expanded=!expanded}){
                Text(if(expanded)"Скрыть схемы" else "Разъёмы машины и источники")
            }
            if(expanded){
                Text("Справка по семейству. Год документа не подтверждает комплектацию. Контакты относятся к машине, не к CDP+.",fontWeight=FontWeight.SemiBold)
                Text(notes,style=MaterialTheme.typography.bodySmall)
            }
        }
    }
}
