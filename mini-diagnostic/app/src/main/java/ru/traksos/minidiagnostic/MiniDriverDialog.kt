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
                    if(!master)Text(if(BuildConfig.MINI_API_URL.isBlank())
                        "Только для мастеров. В этой сборке нет подключения к серверу для проверки роли."
                        else "Только для мастеров. Для проверки роли нужны вход в кабинет и интернет.",
                        style=MaterialTheme.typography.bodySmall,modifier=Modifier.padding(top=8.dp))
                }
            }
        }
        MiniSearchPage.KIND->MiniScrollableDialog("Автоматический поиск",{search.page=MiniSearchPage.HOME},showConnection=false){
            MiniGuidedChoiceRow("Грузовик",available){
                search.picker=DriverPickerState()
                search.page=MiniSearchPage.TRUCK
            }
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

internal class DriverPickerState{
    var maker by mutableStateOf<TruckCandidate?>(null)
    var family by mutableStateOf<DriverFamily?>(null)
    var year by mutableStateOf<Int?>(null)
}

internal data class DriverFamily(val group:MiniVehicleSeries,val plans:Map<Int,List<MiniDriverPlan>>)

internal fun driverFamilies(make:TruckCandidate):List<DriverFamily> =
    MiniVehicleSeriesCatalog.groups(make.maker,make.families).mapNotNull{group->
        val candidates=group.exactModels.filter{model->
            MiniObdApplications.hasModel(make.maker,model) ||
                miniCatalogModelAvailable(MiniReadBranch.OEM,make.maker,model) ||
                miniCatalogModelAvailable(MiniReadBranch.NETWORK,make.maker,model) ||
                make.maker=="Mack" || make.maker=="Volvo" && model.startsWith("V") ||
                make.maker=="Mercedes-Benz" && model.startsWith("Actros") ||
                make.maker=="FAW" && (model.startsWith("J7") || model.startsWith("J6V"))
        }
        if(candidates.isEmpty())return@mapNotNull null
        val chosen=group.copy(exactModels=candidates)
        val years=candidates.flatMap{MiniObdApplications.years(make.maker,it)}
            .distinct().sortedDescending()
        val plans=years.associateWith{MiniDriverPlan.candidates(make,chosen,it)}.filterValues{it.isNotEmpty()}
        if(plans.isEmpty())null else DriverFamily(chosen,plans)
    }

/** Filter by executable plans off the UI thread, not just by catalogue presence. */
internal val miniDriverIndex by lazy {
    MiniTruckPicker.candidates.mapNotNull{original->
        val item=MiniObdApplications.driverChoice(original)
        if(MiniObdApplications.hasMake(item.maker) || item.maker in setOf("Mack","Volvo","Mercedes-Benz","FAW") ||
            miniCatalogMakeAvailable(MiniReadBranch.OEM,item) || miniCatalogMakeAvailable(MiniReadBranch.NETWORK,item))
            driverFamilies(item).takeIf{it.isNotEmpty()}?.let{item to it}
        else null
    }.toMap()
}

@Composable
private fun MiniDriverPicker(search:MiniDriverSearch){
    val picker=search.picker
    val make=picker.maker
    val series=picker.family
    val year=picker.year
    var query by remember(make,series,year){mutableStateOf("")}
    val index by produceState<Map<TruckCandidate,List<DriverFamily>>?>(null){
        value=withContext(Dispatchers.Default){miniDriverIndex}
    }
    val families=make?.let{index?.get(it)}
    fun back(){
        when{
            year!=null->{picker.year=null;if(series?.plans?.size==1)picker.family=null}
            series!=null->picker.family=null
            make!=null->picker.maker=null
            else->search.page=MiniSearchPage.KIND
        }
    }
    fun selectYear(group:DriverFamily,y:Int){
        val options=group.plans.getValue(y)
        if(options.size==1)search.select(options.single()) else picker.year=y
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
            val brands=index?.keys.orEmpty()
            LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(6.dp)){
                when{
                    index==null->item{LinearProgressIndicator(Modifier.fillMaxWidth())}
                    make==null->{
                        val visible=brands.filter{miniMakeTerms(it.maker).contains(query.trim(),true)}
                        if(visible.isEmpty())item{Text("Нет подходящей марки")}
                        items(visible,key={it.maker}){item->MiniGuidedChoiceRow(item.maker){picker.maker=item}}
                    }
                    series==null->{
                        val visible=families?.filter{MiniVehicleSeriesCatalog.matches(it.group,query)}
                        if(make.maker=="Isuzu"){
                            item(key="ISUZU_WITHOUT_YEAR"){
                                MiniGuidedChoiceRow("Модель или год неизвестны"){
                                    search.select(MiniDriverPlan.isuzu())
                                }
                            }
                            item(key="ISUZU_DLC_NOTE"){
                                Text(MiniIsuzuField.warning,style=MaterialTheme.typography.bodySmall)
                            }
                        }
                        if(visible==null)item{LinearProgressIndicator(Modifier.fillMaxWidth())}
                        else if(visible.isEmpty())item{Text("Подходящих моделей нет. Попробуйте другое название.")}
                        else items(visible,key={it.group.id}){row->
                            val only=row.plans.keys.singleOrNull()
                            MiniGuidedChoiceRow(row.group.title+(only?.let{" · "+it} ?: "")){
                                if(only==null || row.plans.getValue(only).size>1)picker.family=row
                                if(only!=null)selectYear(row,only)
                            }
                        }
                    }
                    year==null->items(series.plans.keys.toList()){y->
                        MiniGuidedChoiceRow(y.toString()){selectYear(series,y)}
                    }
                    else->items(series.plans[year].orEmpty()){plan->
                        MiniGuidedChoiceRow(plan.modelLabel){search.select(plan)}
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
        search.page=if(v==null && !plan.isuzuWithoutYear)MiniSearchPage.TRAILER else MiniSearchPage.TRUCK
    },canClose=!search.running,showConnection=false){
        val photo=remember(plan){miniSeriesPhoto(plan.title)}
        if(photo!=null)MiniSeriesImage(photo,Modifier.fillMaxWidth().height(128.dp))
        Text(plan.title,style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
        if(search.notice.isNotBlank())Text(search.notice)
        if(v==null)search.reports.forEach{WorkshopReport(it.second)}
        if(plan.isuzuWithoutYear){
            if(search.showResult && !search.running)
                Text(MiniIsuzuField.reportHelp,style=MaterialTheme.typography.bodyMedium)
            if(!search.running){
                if(!ready || adapterKey==null)Text(plan.requirement,style=MaterialTheme.typography.bodyMedium)
                Text(MiniIsuzuField.warning,style=MaterialTheme.typography.bodySmall)
            }
        }
        if(search.running){
            LinearProgressIndicator(Modifier.fillMaxWidth())
            OutlinedButton(onClick=cancel){Text("Остановить чтение")}
        }else{
            val count=plan.primary.size
            if(count>1)Text("Проверим блоки по очереди · "+count)
            if(!ready || adapterKey==null){
                v?.let{MiniObdApplications.find(it)}?.let{application->
                    Text(application.equipment,style=MaterialTheme.typography.bodyMedium)
                    Text("Пробное чтение общих ошибок двигателя. Сначала сверьте исполнение по документам машины.",
                        style=MaterialTheme.typography.bodySmall)
                }
                if(v!=null && MiniIsuzuField.fieldProfile(v)!=null){
                    Text(plan.requirement)
                    Text(plan.additionalCheck,style=MaterialTheme.typography.bodySmall)
                }
                Button(onClick=connect,enabled=available,modifier=Modifier.fillMaxWidth()){Text("Подключить адаптер")}
            }else{
                Text(miniReadSafety,style=MaterialTheme.typography.bodyMedium)
                if(plan.requirement.isNotBlank())Text(plan.requirement,style=MaterialTheme.typography.bodySmall)
                if(plan.extra.isNotEmpty()){
                    Row(verticalAlignment=Alignment.CenterVertically){
                        Checkbox(extra,{extra=it;confirmed=false},enabled=available)
                        Text(if(plan.extra.first() is MiniDriverStep.Engine)"Проверить также ошибки двигателя" else "Проверить также вторую сеть машины")
                    }
                    Text(plan.additionalCheck,style=MaterialTheme.typography.bodySmall)
                }
                Row(verticalAlignment=Alignment.CenterVertically){
                    Checkbox(confirmed,{confirmed=it},enabled=available)
                    Text(if(plan.isuzuWithoutYear || (v?.make=="Isuzu" && extra))
                        "По схеме проверил OBD CAN на 6/14, питание и прямой кабель. Разрешаю автопоиск."
                        else "Проверил исполнение, разъём, питание и кабель по схеме")
                }
                Button(onClick={if(confirmed && available){confirmed=false;begin(plan,extra)}},
                    enabled=confirmed && available,modifier=Modifier.fillMaxWidth().heightIn(min=56.dp)){
                    Text(if(plan.primary.singleOrNull()==MiniDriverStep.Trailer(true))"Проверить связь"
                        else if(plan.isuzuWithoutYear)"Читать двигатель"
                        else if(v==null)"Читать прицеп"
                        else if(v.make=="Isuzu" && !extra && plan.primary.singleOrNull() is MiniDriverStep.Field)
                            "Проверить связь" else "Читать машину")
                }
                if(count>1 || extra){
                    TextButton(onClick={showSetup=!showSetup}){Text("Какие блоки проверим")}
                    if(showSetup)Text(plan.steps(extra).joinToString("\n"){it.title})
                }
            }
        }
    }
}
