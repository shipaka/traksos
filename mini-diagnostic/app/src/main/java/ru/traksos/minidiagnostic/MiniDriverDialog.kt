package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

@Composable
internal fun MiniSearchDialog(search:MiniDriverSearch,master:Boolean,available:Boolean,ready:Boolean,
    adapterKey:String?,exit:()->Unit,connect:()->Unit,cancel:()->Unit,
    begin:(MiniDriverPlan,Boolean)->Unit){
    when(search.page){
        MiniSearchPage.HOME->MiniFullscreenDialog("Диагностика",exit,canClose=available,showConnection=false){
            BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()){
                val layout=miniGuidedHeroLayout(maxHeight.value,maxWidth.value,LocalDensity.current.fontScale)
                Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
                    verticalArrangement=Arrangement.Center){
                    GuidedModePanel("Автоматический поиск",GuidedHeroArtKind.SCAN,layout,available){
                        search.page=MiniSearchPage.KIND
                    }
                    Spacer(Modifier.height(layout.gap.dp))
                    GuidedModePanel("Ручной поиск",GuidedHeroArtKind.NETWORK,layout,available && master){
                        if(master)search.page=MiniSearchPage.MANUAL
                    }
                    if(!master)Text("Доступен мастерам после проверки учётной записи",
                        style=MaterialTheme.typography.bodySmall,modifier=Modifier.padding(top=8.dp))
                }
            }
        }
        MiniSearchPage.KIND->MiniScrollableDialog("Автоматический поиск",{search.page=MiniSearchPage.HOME},showConnection=false){
            MiniGuidedChoiceRow("Грузовик",available){search.page=MiniSearchPage.TRUCK}
            MiniGuidedChoiceRow("Прицеп / полуприцеп",available){search.page=MiniSearchPage.TRAILER}
        }
        MiniSearchPage.TRAILER->MiniScrollableDialog("Система прицепа",{search.page=MiniSearchPage.KIND},showConnection=false){
            listOf(false,true).forEach{wabco->
                val plan=MiniDriverPlan.trailer(wabco)
                MiniGuidedChoiceRow(plan.title,available){search.select(plan)}
            }
        }
        MiniSearchPage.TRUCK->MiniDriverPicker(search)
        MiniSearchPage.REVIEW->search.selected?.let{plan->
            MiniDriverReview(plan,search,available,ready,adapterKey,connect,cancel,begin)
        }
        MiniSearchPage.MANUAL->Unit
    }
}

private data class DriverFamily(val group:MiniVehicleSeries,val plans:Map<Int,List<MiniDriverPlan>>)

private fun driverFamilies(make:TruckCandidate):List<DriverFamily> =
    MiniVehicleSeriesCatalog.groups(make.maker,make.families).mapNotNull{group->
        val candidates=group.exactModels.filter{model->
            miniCatalogModelAvailable(MiniReadBranch.OEM,make.maker,model) ||
                miniCatalogModelAvailable(MiniReadBranch.NETWORK,make.maker,model) ||
                make.maker=="Mack" || make.maker=="Volvo" && model.startsWith("V") ||
                make.maker=="Mercedes-Benz" && model.startsWith("Actros") ||
                make.maker=="FAW" && (model.startsWith("J7") || model.startsWith("J6V"))
        }
        if(candidates.isEmpty())return@mapNotNull null
        val chosen=group.copy(exactModels=candidates)
        val years=candidates.flatMap{MiniVehicleSeriesCatalog.validYears(make.maker,it,MiniReadModels.years(make.maker,it))}
            .distinct().sortedDescending()
        val plans=years.associateWith{MiniDriverPlan.candidates(make,chosen,it)}.filterValues{it.isNotEmpty()}
        if(plans.isEmpty())null else DriverFamily(chosen,plans)
    }

@Composable
private fun MiniDriverPicker(search:MiniDriverSearch){
    var maker by remember{mutableStateOf<TruckCandidate?>(null)}
    var family by remember{mutableStateOf<DriverFamily?>(null)}
    var year by remember{mutableStateOf<Int?>(null)}
    val make=maker
    val series=family
    var query by remember(make,series,year){mutableStateOf("")}
    val families by produceState<List<DriverFamily>?>(null,make){
        value=null
        if(make!=null)value=withContext(Dispatchers.Default){driverFamilies(make)}
    }
    fun back(){
        when{
            year!=null->{year=null;if(series?.plans?.size==1)family=null}
            series!=null->family=null
            make!=null->maker=null
            else->search.page=MiniSearchPage.KIND
        }
    }
    fun selectYear(group:DriverFamily,y:Int){
        val options=group.plans.getValue(y)
        if(options.size==1)search.select(options.single()) else year=y
    }
    val title=when{
        make==null->"Выберите марку"
        series==null->make.maker+" · модель"
        year==null->series.group.title+" · год выпуска"
        else->"Выберите исполнение"
    }
    MiniFullscreenDialog(title,{back()},showConnection=false){
        Column(Modifier.weight(1f).fillMaxWidth().padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            if(series==null)OutlinedTextField(query,{query=it.take(60)},modifier=Modifier.fillMaxWidth(),
                singleLine=true,label={Text(if(make==null)"Поиск марки" else "Поиск модели")})
            val brands=remember{
                MiniTruckPicker.candidates.filter{item->
                    item.maker in setOf("Mack","Volvo","Mercedes-Benz","FAW") ||
                        miniCatalogMakeAvailable(MiniReadBranch.OEM,item) || miniCatalogMakeAvailable(MiniReadBranch.NETWORK,item)
                }
            }
            LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(6.dp)){
                when{
                    make==null->{
                        val visible=brands.filter{miniMakeTerms(it.maker).contains(query.trim(),true)}
                        if(visible.isEmpty())item{Text("Нет подходящей марки")}
                        items(visible,key={it.maker}){item->MiniGuidedChoiceRow(item.maker){maker=item}}
                    }
                    series==null->{
                        val visible=families?.filter{MiniVehicleSeriesCatalog.matches(it.group,query)}
                        if(visible==null)item{LinearProgressIndicator(Modifier.fillMaxWidth())}
                        else if(visible.isEmpty())item{Text("Для этой модели пока нет однозначного подключения. Обратитесь к мастеру.")}
                        else items(visible,key={it.group.id}){row->
                            val only=row.plans.keys.singleOrNull()
                            MiniGuidedChoiceRow(row.group.title+(only?.let{" · "+it} ?: "")){
                                family=row
                                if(only!=null)selectYear(row,only)
                            }
                        }
                    }
                    year==null->items(series.plans.keys.toList()){y->
                        MiniGuidedChoiceRow(y.toString()){selectYear(series,y)}
                    }
                    else->items(series.plans[year ?: -1].orEmpty()){plan->
                        val v=requireNotNull(plan.truck)
                        val label=v.model.replace(" · J1939 CAN2","").replace(" · штатный OBD J1939 напрямую"," · штатный разъём")
                            .replace(" · OBD13 напрямую"," · штатный 16-контактный разъём")
                        MiniGuidedChoiceRow(label){search.select(plan)}
                    }
                }
            }
        }
    }
}

@Composable
private fun MiniDriverReview(plan:MiniDriverPlan,search:MiniDriverSearch,available:Boolean,ready:Boolean,
    adapterKey:String?,connect:()->Unit,cancel:()->Unit,begin:(MiniDriverPlan,Boolean)->Unit){
    var confirmed by remember(plan,available,ready,adapterKey){mutableStateOf(false)}
    var extra by remember(plan,available,ready,adapterKey){mutableStateOf(false)}
    var showSetup by remember(plan){mutableStateOf(false)}
    val v=plan.truck
    if(search.showResult && v!=null){
        val blocks=search.rows.takeIf{it.isNotEmpty()}?.let{MiniBlockSnapshot(it,previous=false,notice=search.notice)}
        val report=search.reports.joinToString("\n\n"){it.first+"\n"+it.second}
        MiniGuidedResultDialog(v,MiniReadBranch.AUTO,search.running,search.notice,search.notice+"\n"+report,
            {search.showResult=false},cancel,blocks){
            if(blocks!=null)search.reports.filter{it.first=="Двигатель и выбросы"}.forEach{WorkshopReport(it.second)}
        }
        return
    }
    MiniScrollableDialog("Автоматический поиск",{
        search.page=if(v==null)MiniSearchPage.TRAILER else MiniSearchPage.TRUCK
    },canClose=!search.running,showConnection=false){
        val photo=remember(plan){miniSeriesPhoto(plan.title)}
        if(photo!=null)MiniSeriesImage(photo,Modifier.fillMaxWidth().height(128.dp))
        Text(plan.title,style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
        if(search.notice.isNotBlank())Text(search.notice)
        if(v==null)search.reports.forEach{WorkshopReport(it.second)}
        if(search.running){
            LinearProgressIndicator(Modifier.fillMaxWidth())
            OutlinedButton(onClick=cancel){Text("Остановить чтение")}
        }else{
            val count=plan.primary.size
            if(count>1)Text("Проверим блоки по очереди · "+count)
            if(!ready || adapterKey==null){
                Button(onClick=connect,enabled=available,modifier=Modifier.fillMaxWidth()){Text("Подключить адаптер")}
            }else{
                Text(miniReadSafety,style=MaterialTheme.typography.bodyMedium)
                if(plan.requirement.isNotBlank())Text(plan.requirement,style=MaterialTheme.typography.bodySmall)
                if(plan.extra.isNotEmpty()){
                    Row(verticalAlignment=Alignment.CenterVertically){
                        Checkbox(extra,{extra=it;confirmed=false},enabled=available)
                        Text("Подтверждаю совместимость дополнительного подключения")
                    }
                    Text(plan.additionalCheck,style=MaterialTheme.typography.bodySmall)
                }
                Row(verticalAlignment=Alignment.CenterVertically){
                    Checkbox(confirmed,{confirmed=it},enabled=available)
                    Text("Машина, разъём, питание и кабель соответствуют описанию")
                }
                Button(onClick={if(confirmed && available){confirmed=false;begin(plan,extra)}},
                    enabled=confirmed && available,modifier=Modifier.fillMaxWidth().heightIn(min=56.dp)){
                    Text(if(plan.primary.singleOrNull()==MiniDriverStep.Trailer(true))"Проверить связь"
                        else if(v==null)"Читать прицеп" else "Читать машину")
                }
                if(count>1){
                    TextButton(onClick={showSetup=!showSetup}){Text("Какие блоки проверим")}
                    if(showSetup)Text(plan.steps(extra).joinToString("\n"){it.title})
                }
            }
        }
    }
}
