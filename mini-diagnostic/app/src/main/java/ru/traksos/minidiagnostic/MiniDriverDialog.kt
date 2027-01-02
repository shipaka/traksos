package ru.traksos.minidiagnostic

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.launch
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.toggleable
import androidx.compose.ui.semantics.Role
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
    openVolvo:(MiniSelectedRead)->Unit={},begin:(MiniDriverPlan,Boolean)->Unit){
    val c=LocalContext.current
    fun newTrail(action:MiniTap){
        search.trail=if(MiniJourneys.enabled(c,MiniPrivateHistory.account(c)))MiniTrace() else null
        search.tap(action)
    }
    when(search.page){
        MiniSearchPage.HOME->MiniFullscreenDialog("Диагностика",exit,canClose=available,showConnection=false){
            BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()){
                val layout=miniGuidedHeroLayout(maxHeight.value,maxWidth.value,LocalDensity.current.fontScale)
                Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
                    verticalArrangement=Arrangement.Center){
                    GuidedModePanel("Автоматический поиск",GuidedHeroArtKind.SCAN,layout,available){
                        newTrail(MiniTap.AUTO);search.catalog()
                    }
                    if(master){
                        Spacer(Modifier.height(layout.gap.dp))
                        GuidedModePanel("Ручной поиск",GuidedHeroArtKind.NETWORK,layout,available){
                            newTrail(MiniTap.MANUAL);search.page=MiniSearchPage.MANUAL
                        }
                    }else Text("Выберите свою машину или найдите её по марке. Перед чтением Mini попросит проверить подключение.",
                        style=MaterialTheme.typography.bodyMedium,modifier=Modifier.padding(top=16.dp))
                }
            }
        }
        MiniSearchPage.KIND->MiniGaragePicker(search,available,master,openVolvo)
        MiniSearchPage.TRAILER->MiniScrollableDialog("Система прицепа",{search.catalog()},showConnection=false){
            search.garage?.let{Text(it.label)}
            listOf(false,true).forEach{wabco->
                val plan=MiniDriverPlan.trailer(wabco)
                MiniGuidedChoiceRow(plan.title,available){search.select(plan)}
            }
        }
        MiniSearchPage.TRUCK->if(search.picker.byDiagram && !master) {
            MiniScrollableDialog("Выбор сети",{search.page=MiniSearchPage.KIND},showConnection=false){
                Text("Для выбора сети по схеме нужен доступ мастера.")
            }
        } else MiniDriverPicker(search,master)
        MiniSearchPage.REVIEW->search.selected?.let{plan->
            MiniDriverReview(plan,search,available,ready,adapterKey,connect,cancel,begin,master)
        }
        MiniSearchPage.MANUAL->Unit
    }
}

internal class DriverPickerState(val byDiagram:Boolean=false,val byEngine:Boolean=false){
    var engineQuery by mutableStateOf("")
    var maker by mutableStateOf<TruckCandidate?>(null)
    var family by mutableStateOf<DriverFamily?>(null)
    var model by mutableStateOf<MiniFieldKind?>(null)
    var year by mutableStateOf<Int?>(null)
}

internal data class DriverFamily(val group:MiniVehicleSeries,val plans:Map<Int,List<MiniDriverPlan>>,
                               val exact:Map<Int,List<MiniDriverPlan>> = plans) {
    val ranges by lazy { MiniDriverRanges.rows(this) }
    val badges by lazy { MiniDriverRanges.badges(this) }
}

internal fun driverFamilies(make:TruckCandidate):List<DriverFamily> =
    MiniVehicleSeriesCatalog.groups(make.maker,make.families).mapNotNull{group->
        val candidates=group.exactModels.filter{model->
            make.maker=="Scania" && model==MiniChassisExpansion.s620 ||
            MiniSupplierRoutes.hasModel(make.maker,model) ||
                MiniCumminsApplications.hasModel(make.maker,model) ||
                MiniChassisLinks.lookup(make.maker,model) != null ||
                MiniObdApplications.hasModel(make.maker,model) ||
                miniCatalogModelAvailable(MiniReadBranch.OEM,make.maker,model) ||
                miniCatalogModelAvailable(MiniReadBranch.NETWORK,make.maker,model) ||
                make.maker=="Mack" || make.maker=="Volvo" && model.startsWith("V") ||
                make.maker=="Mercedes-Benz" && model.startsWith("Actros") ||
                make.maker=="FAW" && (model.startsWith("J7") || model.startsWith("J6V"))
        }
        if(candidates.isEmpty())return@mapNotNull null
        val chosen=group.copy(exactModels=candidates)
        val years=candidates.flatMap{MiniCumminsApplications.years(make.maker,it)}
            .distinct().sortedDescending()
        val exact=years.associateWith{MiniDriverPlan.exactCandidates(make,chosen,it)}.filterValues{it.isNotEmpty()}
        val plans=exact.mapValues{(_,all)->all.distinctBy(MiniDriverRanges::path)}
        if(plans.isEmpty())null else DriverFamily(chosen,plans,exact)
    }

/** Filter by executable plans off the UI thread, not just by catalogue presence. */
internal val miniDriverIndex by lazy {
    // Some light commercial makes only have a certified application.
    // Preserve the raw historical catalogue and its exclusions.
    val existing=MiniTruckPicker.candidates
    val extra=MiniObdApplications.applications.map{it.make}.distinct().filter{make->
        existing.none{it.maker==make}
    }.map{TruckCandidate(it,emptyList())}
    (existing+extra).mapNotNull{original->
        val item=MiniSupplierRoutes.expand(MiniCumminsApplications.expand(MiniChassisLinks.expand(MiniObdApplications.driverChoice(original))))
        if(item.families.any{MiniSupplierRoutes.hasModel(item.maker,it)} || item.maker=="КамАЗ" || MiniChassisLinks.profiles.any { it.make == item.maker } || MiniObdApplications.hasMake(item.maker) || item.maker in setOf("Mack","Volvo","Mercedes-Benz","FAW") ||
            miniCatalogMakeAvailable(MiniReadBranch.OEM,item) || miniCatalogMakeAvailable(MiniReadBranch.NETWORK,item))
            driverFamilies(item).takeIf{it.isNotEmpty()}?.let{item to it}
        else null
    }.toMap()
}

@Composable
private fun MiniDriverPicker(search:MiniDriverSearch,master:Boolean){
    val garage=search.garage
    val picker=search.picker
    if(picker.byEngine && picker.family==null) {
        MiniEngineLookupDialog(picker,master){search.catalog()}
        return
    }
    val make=picker.maker
    val series=picker.family
    val model=picker.model
    val year=picker.year
    var query by remember(make,series,year,model){mutableStateOf("")}
    val diagram=picker.byDiagram
    val index by produceState<Map<TruckCandidate,List<DriverFamily>>?>(null,diagram){
        value=withContext(Dispatchers.Default){
            if(diagram) MiniEngineDiagram.index else MiniDriverSockets.index
        }
    }
    val families=remember(make,index,garage){
        val source=make?.let{index?.get(it) ?: if(index!=null)emptyList() else null}
        val y=garage?.vehicle?.year
        if(y==null)source else source?.mapNotNull{row->row.plans[y]?.let{row.copy(plans=mapOf(y to it),exact=mapOf(y to row.exact.getValue(y)))}}
    }
    val fieldOptions=remember(make,index,garage,diagram){
        if(make==null || index==null || diagram)emptyMap()
        else MiniFieldKind.models(make.maker).associateWith{it.pickerChoices(make,garage)}
    }
    fun chooseRange(row:MiniDriverRanges.Row){
        search.tap(MiniTap.MODEL)
        if(row.plans.size==1)search.select(row.plans.single())
        else {
            picker.family=DriverFamily(row.series,mapOf(row.years.last to row.plans))
            picker.year=row.years.last
        }
    }
    fun back(){
        search.tap(MiniTap.BACK)
        when{
            model!=null->picker.model=null
            year!=null->{picker.year=null;if(series?.plans?.size==1)picker.family=null}
            series!=null->picker.family=null
            make!=null && garage==null->picker.maker=null
            else->search.catalog()
        }
    }
    fun selectYear(group:DriverFamily,y:Int){
        search.tap(MiniTap.YEAR)
        val options=group.plans.getValue(y)
        if(options.size==1)search.select(options.single()) else picker.year=y
    }
    val title=when{
        make==null->"Выберите марку"
        model!=null->model.model+" · исполнение"
        series==null->make.maker+" · модель"
        !diagram->MiniProtocolGuide.plain(series.group.title)+" · исполнение"
        year==null->series.group.title+" · год выпуска"
        diagram->"Выберите сеть по схеме"
        else->"Выберите исполнение"
    }
    MiniFullscreenDialog(title,{back()},showConnection=false){
        Column(Modifier.weight(1f).fillMaxWidth().padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            if(series==null && model==null)OutlinedTextField(query,{query=it.take(60)},modifier=Modifier.fillMaxWidth(),
                singleLine=true,label={Text(if(make==null)"Поиск марки" else "Поиск модели")})
            val selectionHints:@Composable ()->Unit={
            if(garage!=null){
                Text("Из гаража · "+garage.label,style=MaterialTheme.typography.titleSmall)
                Text("Уточните исполнение по документам машины.",style=MaterialTheme.typography.bodySmall)
                if(search.notice.isNotBlank())Text(search.notice,color=MaterialTheme.colorScheme.error)
            }
            if(diagram) Text("Выберите один способ по схеме шасси. OBD читает ошибки двигателя, J1939 опрашивает выбранную сеть. Если протокол или разводка неизвестны, отмените опрос.",
                style=MaterialTheme.typography.bodySmall)
            }
            val brands=if(diagram)index?.keys.orEmpty().toList() else MiniProtocolGuide.brands(index?.keys.orEmpty())
            val uds=if(!diagram && make!=null && series==null && model==null && index!=null)
                MiniProtocolGuide.additional(make.maker,query).filter{garage==null || miniMatches(garage,it)} else emptyList()
            LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(6.dp)){
                if(garage!=null || diagram)item{selectionHints()}
                items(uds,key={it.udsGroup?.key ?: "MAN_X200"}){plan->
                    MiniGuidedChoiceRow(MiniAddressApplications.choice(plan,garage?.vehicle?.model ?: query)){
                        search.tap(MiniTap.MODEL)
                        search.select(plan)
                    }
                }
                when{
                    index==null->item{LinearProgressIndicator(Modifier.fillMaxWidth())}
                    make==null->{
                        val visible=brands.filter{MiniFieldKind.matchBrand(it.maker,query)}
                        if(visible.isEmpty())item{Text("Нет подходящей марки")}
                        items(visible,key={it.maker}){item->MiniGuidedChoiceRow(item.maker){search.tap(MiniTap.MAKE);picker.maker=item}}
                    }
                    model!=null->{
                        val options=fieldOptions[model].orEmpty()
                        if(options.isEmpty())item{Text("Для этой машины нет подходящего варианта чтения.")}
                        items(options,key={it.first}){choice->
                            MiniGuidedChoiceRow(MiniProtocolGuide.plain(choice.first)){search.select(choice.second)}
                        }
                    }
                    series==null && fieldOptions.isNotEmpty()->{
                        val models=fieldOptions.keys.filter{it.matches(query) && fieldOptions.getValue(it).isNotEmpty()}
                        val extraRows=MiniDriverRanges.visible(MiniProtocolGuide.extraFamilies(make?.maker,families.orEmpty()),query)
                        if(uds.isEmpty() && models.isEmpty() && extraRows.isEmpty())item{Text("Подходящих моделей нет. Попробуйте другое название.")}
                        items(models,key={it.name}){row->
                            MiniGuidedChoiceRow(row.model){
                                search.tap(MiniTap.MODEL)
                                val options=fieldOptions.getValue(row)
                                if(options.size==1)search.select(options.single().second)
                                else picker.model=row
                            }
                        }
                        items(extraRows,key={it.series.id+"/"+it.years.first}){row->
                            MiniGuidedChoiceRow(MiniProtocolGuide.label(row)){chooseRange(row)}
                        }
                    }
                    !diagram && series==null->{
                        val visible=families?.let{MiniDriverRanges.visible(it,query)}
                        if(visible==null)item{LinearProgressIndicator(Modifier.fillMaxWidth())}
                        else if(uds.isEmpty() && visible.isEmpty())item{Text("Для такого выбора пока нет автоматического чтения.")}
                        else {
                            item{Text("В одном диапазоне Mini проверяет машину одинаково. Точный год не нужен.",
                                style=MaterialTheme.typography.bodySmall)}
                            items(visible,key={it.series.id+"/"+it.years.first}){row->
                                MiniGuidedChoiceRow(MiniProtocolGuide.label(row)){chooseRange(row)}
                            }
                        }
                    }
                    series==null->{
                        val visible=families?.filter{MiniVehicleSeriesCatalog.matches(it.group,query)}
                        if(visible==null)item{LinearProgressIndicator(Modifier.fillMaxWidth())}
                        else if(visible.isEmpty())item{Text("Подходящих моделей нет. Попробуйте другое название.")}
                        else items(visible,key={it.group.id}){row->
                            val only=row.plans.keys.singleOrNull()
                            MiniGuidedChoiceRow(row.group.title+(only?.let{" · "+it} ?: "")){
                                search.tap(MiniTap.MODEL)
                                if(only==null || row.plans.getValue(only).size>1)picker.family=row
                                if(only!=null)selectYear(row,only)
                            }
                        }
                    }
                    year==null->items(series.plans.keys.toList()){y->
                        MiniGuidedChoiceRow(y.toString()){selectYear(series,y)}
                    }
                    else->items(series.plans[year].orEmpty()){plan->
                        MiniGuidedChoiceRow(if(diagram)plan.modelLabel else MiniProtocolGuide.plain(MiniDriverRanges.choiceLabel(plan))){search.select(plan)}
                    }
                }
            }
        }
    }
}

@Composable
private fun MiniDriverReview(plan:MiniDriverPlan,search:MiniDriverSearch,available:Boolean,ready:Boolean,
    adapterKey:String?,connect:()->Unit,cancel:()->Unit,begin:(MiniDriverPlan,Boolean)->Unit,master:Boolean){
    val app=LocalContext.current.applicationContext
    val owner=MiniPrivateHistory.account(app)
    var confirmed by remember(plan,available,ready,adapterKey,master){mutableStateOf(false)}
    val manual=search.manualPlan || search.picker.byDiagram || plan.manualReviewOnly()
    val workshop=master && (search.tuning || manual)
    val alternative=remember(plan){
        if(plan.block!=null && plan.socket?.mode==MiniDriverSockets.Mode.LEGACY)MiniDriverSockets.legacyGroup(plan) else
        if(plan.udsGroup!=null && plan.block!=null)MiniUdsAuto.plans[plan.udsGroup.key] else
        if(plan.isManK3 && plan.block!=null)MiniDriverPlan.manK3 else
        if(plan.standard!=null && plan.block!=null)MiniDriverPlan.standard(plan.standard) else
        if(plan.chassisOnly || plan.block!=null || plan.pgrSeven)plan.truck?.let{MiniDriverPlan.forTruck(it)} else plan.standaloneChassis()
    }
    val choices=remember(plan){plan.blocks()}
    val seven=remember(plan){plan.scaniaSeven()}
    var choose by remember(plan,master){mutableStateOf(false)}
    if(workshop && choose && !search.running && !search.showResult){
        MiniFullscreenDialog("Выберите блок",{choose=false},showConnection=false){
            LazyColumn(Modifier.weight(1f).fillMaxWidth().padding(16.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
                item{Text(plan.title)}
                items(choices){choice->
                    MiniGuidedChoiceRow(choice.title+" · "+MiniProtocolGuide.info(choice.step).summary){
                        plan.onlyBlock(choice)?.takeIf{it.current()}?.let{choose=false;search.tap(MiniTap.BLOCK);search.select(it)}
                    }
                }
            }
        }
        return
    }
    val paired=remember(plan){MiniProtocolSearch.paired(plan)}
    var extra by remember(plan,available,ready,adapterKey){mutableStateOf(paired)}
    var cableVerified by remember(plan,available,ready,adapterKey,master){mutableStateOf(false)}
    val novus=plan.fieldKind==MiniFieldKind.NOVUS
    val catalogOption=plan.extra.firstOrNull() is MiniDriverStep.Catalog500
    val catalog500=plan.block?.step is MiniDriverStep.Catalog500 || (catalogOption && extra)
    val fh4Option=plan.extra.firstOrNull() is MiniDriverStep.Volvo
    val fh4Extra=(plan.block?.step as? MiniDriverStep.Volvo)?.key?.startsWith("A")==true || (fh4Option && extra)
    val diagram=plan.diagram
    val scaniaAdapter=MiniDriverSockets.specialScania(plan)
    val cableReady=when {
        plan.requiresMaster -> master && cableVerified
        scaniaAdapter || novus || plan.udsGroup!=null || plan.standard!=null || plan.isManK3 || catalog500 || fh4Extra -> cableVerified
        else -> true
    }
    var showSetup by remember(plan){mutableStateOf(false)}
    val v=plan.truck
    LaunchedEffect(plan,owner){
        if(search.trail==null && !search.running && !search.showResult && MiniJourneys.enabled(app,owner)){
            search.trail=MiniTrace().apply{add(if(search.manualPlan)MiniTap.MANUAL else MiniTap.AUTO);add(MiniTap.PROFILE)}
        }
    }
    val visit=search.attempt
    val number=visit?.let{"Опрос "+it.id+" · "}.orEmpty()
    val exact=v?.let{MiniIsuzuField.fieldProfile(it)}!=null
    val network=remember(plan){MiniFieldNetwork.from(plan)}
    val guide=remember(plan){MiniFieldNetwork.guide(plan)}
    val directObd=network==null && (plan.fieldKind!=null || exact)
    if(search.running && !workshop){
        MiniScrollableDialog("Читаем машину",{},canClose=false,showConnection=false){
            Text(MiniProtocolGuide.title(plan),style=MaterialTheme.typography.titleLarge)
            LinearProgressIndicator(Modifier.fillMaxWidth())
            Text(if(search.total>1)"Проверка "+search.position+" из "+search.total else "Проверяем связь с блоками")
            Text("Не отключайте адаптер до завершения опроса.")
            OutlinedButton(onClick=cancel,modifier=Modifier.fillMaxWidth()){Text("Остановить чтение")}
        }
        return
    }
    if(search.showResult){
        val blocks=search.snapshot
        val comparisons=remember(plan,visit,search.rows){MiniFieldReadout.comparisons(plan,search.rows)}
        var compare by remember(plan,visit){mutableStateOf(false)}
        val links=remember(plan,visit,search.rows){MiniFieldReadout.communication(plan,search.rows)}
        val report=listOfNotNull(links,search.reports.joinToString("\n\n"){it.first+"\n"+it.second}).joinToString("\n\n")
        MiniGuidedResultDialog(if(!workshop)MiniProtocolGuide.title(plan) else if(plan.socket!=null || plan.requiresMaster || network!=null || v==null || plan.chassisOnly || plan.block!=null || plan.pgrSeven)plan.title else v.label,MiniReadBranch.AUTO,search.running,number+search.notice,number+search.notice+"\n"+report,
            {search.showResult=false},cancel,blocks,modeTitle=if(workshop)"Ручной поиск" else "Автоматический поиск"){
            if(!search.running && search.syncMessage.isNotBlank())Text(search.syncMessage)
            var details by remember(plan,visit){mutableStateOf(false)}
            if(!search.running && (MiniChassisLinks.find(v)!=null || diagram!=null || network!=null ||
                links!=null || comparisons.isNotEmpty() || guide!=null)){
                WorkshopDisclosure("Подробности проверки",details){details=!details}
            }
            if(details && !search.running) MiniChassisLinks.find(v)?.let { profile ->
                ChassisEvidencePanel(profile,search.rows)
            }
            if(details && diagram!=null && !search.running){
                var expanded by remember(plan,visit){mutableStateOf(false)}
                TextButton(onClick={expanded=!expanded}){
                    Text(if(expanded)"Скрыть ответы сети" else "Какие блоки ответили")
                }
                if(expanded)Text(MiniChassisServiceLines.answers(diagram.route,search.rows),
                    style=MaterialTheme.typography.bodySmall)
            }
            if(details && network!=null && !search.running && blocks!=null)
                Text(network.summary(search.rows),style=MaterialTheme.typography.bodyMedium)
            if(visit!=null && !search.running){
                if(details && links!=null)Text(links,style=MaterialTheme.typography.bodyMedium)
                if(details && comparisons.isNotEmpty()){
                    TextButton(onClick={compare=!compare}){Text(if(compare)"Скрыть справку" else
                        "Сверить коды по двигателю · "+comparisons.size)}
                    if(compare){
                        Text("Двигатель не определён. Сверьте исполнение по табличке машины.",
                            style=MaterialTheme.typography.bodySmall)
                        comparisons.forEach{Text(it,style=MaterialTheme.typography.bodyMedium)}
                    }
                }
                if(details && network==null && guide!=null)Text(guide,style=MaterialTheme.typography.bodySmall)
                MiniSaveFieldResult(plan,visit,search.rows)
            }
            if(!search.running)OutlinedButton(onClick={search.nextVehicle()},enabled=available,
                modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Следующая машина")}
        }
        return
    }
    MiniScrollableDialog(if(workshop)"Ручной поиск" else "Автоматический поиск",{
        search.tuning=false
        search.tap(MiniTap.BACK)
        search.trail?.let{trail->
            MiniJourneys.reviewClosed(app,owner,MiniScope.from(plan),trail.snapshot())
            search.trail=null
        }
        when {
            search.manualPlan->{search.manualPlan=false;search.page=MiniSearchPage.MANUAL}
            search.direct->search.catalog()
            else->search.page=if(plan.primary.first() is MiniDriverStep.Trailer)MiniSearchPage.TRAILER else MiniSearchPage.TRUCK
        }
    },canClose=!search.running,showConnection=false){
        val photo=remember(plan){miniSeriesPhoto(plan.title)}
        if(photo!=null)MiniSeriesImage(photo,Modifier.fillMaxWidth().height(128.dp))
        Text(if(workshop)plan.title else MiniProtocolGuide.title(plan),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
        search.garage?.let{Text("Отчёт будет в карточке · "+it.label,style=MaterialTheme.typography.bodyMedium)}
        if(!workshop && !search.showResult){
            if(manual){
                Text("Для ручной настройки нужен доступ мастера.")
            }else MiniAutoReview(plan,search,available,ready,adapterKey,master,connect,begin)
            return@MiniScrollableDialog
        }
        if(workshop && !search.running && !search.showResult){
            if(!manual)
                TextButton(onClick={search.tuning=false;confirmed=false;cableVerified=false}){Text("Вернуться к автоматическому поиску")}
            MiniProtocolPanel(plan,search,available)
        }
        if((plan.udsGroup!=null || plan.requiresMaster || plan.socket!=null) && master && !search.running && !search.showResult){
            var showCommands by remember(plan){mutableStateOf(false)}
            TextButton(onClick={showCommands=!showCommands}){
                Text(if(showCommands)"Скрыть команды" else "Команды чтения CDP+")
            }
            if(showCommands && (plan.udsGroup!=null || plan.isVolvo || plan.socket!=null)) Text(MiniRouteCatalog.explain(plan),style=MaterialTheme.typography.bodySmall)
            else if(showCommands){
                val route=if(plan.manualScania) {
                    val id=requireNotNull(plan.block?.scaniaAddress)
                    MiniReadCommands.Route("Scania · ЭБУ "+id+" · без идентификации",
                        listOf(ScaniaS6.openingForAddress(id),"*203","*608_17_FF_FF","*607"))
                }else plan.primary.singleOrNull()?.let{MiniReadCommands.routes(it).singleOrNull()}
                if(route==null)Text(MiniRouteCatalog.explain(plan),style=MaterialTheme.typography.bodySmall)
                else {
                    Text(route.label,style=MaterialTheme.typography.titleSmall)
                    Text(route.commands.joinToString("\n"),style=MaterialTheme.typography.bodySmall)
                }
                Text("Основные запросы плана. Выполнение зависит от ответов блока. Фактический обмен смотрите в журнале.",
                    style=MaterialTheme.typography.bodySmall)
            }
        }
        if(plan.socket==null&&!plan.requiresMaster&&!search.running&&!search.showResult)MiniMark(plan,available,search)
        if(search.syncMessage.isNotBlank())Text(search.syncMessage,style=MaterialTheme.typography.bodySmall)
        if(search.notice.isNotBlank())Text(number+search.notice)
        if(!search.running){
            if((plan.socket!=null || plan.requiresMaster || plan.fieldKind!=null || exact || network!=null || plan.isTk4) && (!ready || adapterKey==null))
                Text(plan.requirement,style=MaterialTheme.typography.bodyMedium)
            if(directObd)plan.fieldKind?.let{
                Text(it.warning,style=MaterialTheme.typography.bodyMedium,color=MaterialTheme.colorScheme.error)
            }
            if(guide!=null){
                Text(if(network==null)"КПП и тормоза в этот опрос не входят" else "Общий опрос блоков",
                    style=MaterialTheme.typography.titleSmall)
                if(search.showResult || network!=null || showSetup || !ready || adapterKey==null)Text(guide,style=MaterialTheme.typography.bodySmall)
            }
        }
        if(search.running){
            LinearProgressIndicator(Modifier.fillMaxWidth())
            OutlinedButton(onClick=cancel){Text("Остановить чтение")}
        }else{
            var expand by remember(plan){mutableStateOf(false)}
            if(expand && seven!=null){
                OutlinedButton(onClick={if(seven.current()){search.tap(MiniTap.ALTERNATIVE);search.select(seven)}},
                    enabled=available,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                    Text("Выбрать 7 блоков Scania")
                }
            }
            if(choices.isNotEmpty() || alternative!=null || seven!=null){
                TextButton(onClick={expand=!expand},enabled=available,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                    Text(if(expand)"Скрыть варианты" else "Изменить состав проверки")
                }
            }
            if(expand){
                plan.eight()?.let{eight->
                    OutlinedButton(onClick={plan.onlyBlock(eight)?.takeIf{it.current()}?.let{
                        search.tap(MiniTap.BLOCK);search.select(it)
                    }},enabled=available,modifier=Modifier.fillMaxWidth()){
                        Text("Только 8 блоков по записи")
                    }
                }
                val id=plan.block?.scaniaAddress
                if(master && id!=null && plan.block?.pass==ScaniaS6.Pass.TRUCK){
                    alternative?.directChoice(id)?.let{direct->
                        Text("Если блок не дал идентификацию, можно отдельно запросить ошибки по тому же адресу. "+
                            if(id in listOf("03","10","DC"))"Для этого адреса есть открытие канала, списка в записи нет."
                            else "Без идентификации автоматическая расшифровка отключена.",
                            style=MaterialTheme.typography.bodySmall)
                        OutlinedButton(onClick={alternative.onlyBlock(direct)?.takeIf{it.current()}?.let{
                            search.tap(MiniTap.ALTERNATIVE);search.select(it)
                        }},enabled=available,modifier=Modifier.fillMaxWidth()){
                            Text("Сразу запросить ошибки · "+id)
                        }
                    }
                }
            }
            if(expand && choices.isNotEmpty()){
                OutlinedButton(onClick={choose=true},enabled=available,modifier=Modifier.fillMaxWidth()){
                    Text("Выбрать один блок · "+choices.size)
                }
            }
            if(expand && alternative!=null){
                OutlinedButton(onClick={if(alternative.current()){search.tap(MiniTap.ALTERNATIVE);search.select(alternative)}},
                    enabled=available,modifier=Modifier.fillMaxWidth()){
                    Text(if(plan.chassisOnly || plan.block!=null || plan.pgrSeven)"Вернуть полный план" else "Выбрать только сеть шасси")
                }
            }
            val count=plan.steps(extra).size
            if(paired && extra){
                Text(if(plan.extra.first() is MiniDriverStep.Network)
                    "Сначала двигатель и выбросы, затем блоки на второй сети."
                    else "Сначала фирменный опрос, затем общие ошибки двигателя.")
                Text("Результаты двух проверок покажем отдельно.",style=MaterialTheme.typography.bodySmall)
            }else if(count>1)Text("Проверим блоки по очереди · "+count)
            if(!ready || adapterKey==null){
                MiniChassisLinks.find(v)?.let { ChassisEvidencePanel(it,null) }
                if(plan.udsGroup!=null || plan.standard!=null || plan.isManK3 || plan.chassisOnly || plan.block!=null || plan.pgrSeven)Text(plan.requirement,style=MaterialTheme.typography.bodySmall)
                else v?.let{MiniObdApplications.find(it)}?.let{application->
                    Text(application.equipment,style=MaterialTheme.typography.bodyMedium)
                    Text("Пробное чтение общих ошибок двигателя. Сначала сверьте исполнение по документам машины.",
                        style=MaterialTheme.typography.bodySmall)
                }
                Button(onClick={search.tap(MiniTap.CONNECT);connect()},enabled=available,modifier=Modifier.fillMaxWidth().heightIn(min=52.dp)){Text("Подключить адаптер")}
            }else{
                Text(miniReadSafety,style=MaterialTheme.typography.bodyMedium)
                if(plan.requirement.isNotBlank())Text(plan.requirement,style=MaterialTheme.typography.bodySmall)
                if(plan.extra.isNotEmpty()){
                    val split = MiniChassisLinks.find(v)?.round == true
                    if(split) Text("Сначала C/D. F/G включайте отдельно после проверки разводки двухканального переходника.",
                        style=MaterialTheme.typography.bodySmall)
                    Row(Modifier.fillMaxWidth().heightIn(min=52.dp)
                    .toggleable(value=extra,enabled=available,role=Role.Checkbox,onValueChange={extra=it;cableVerified=false;confirmed=false}),
                    verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)){
                    Checkbox(extra,null,enabled=available)
                        Text(if(fh4Option)"Дополнительно опросить 29 блоков Volvo по UDS" else if(catalogOption)"Дополнительно опросить 26 блоков Scania на 500 кбит/с" else if(split) "Проверить также F/G через 3/11" else if(plan.extra.first() is MiniDriverStep.Engine)"Проверить также ошибки двигателя" else "Проверить также вторую сеть машины")
                    }
                    if(extra)Text(plan.additionalCheck,style=MaterialTheme.typography.bodySmall)
                }
                if(plan.requiresMaster){
                    if(!master) Text("Доступ мастера истёк. Опрос недоступен.",color=MaterialTheme.colorScheme.error)
                    Row(Modifier.fillMaxWidth().heightIn(min=52.dp)
                        .toggleable(value=cableVerified,enabled=available && master,role=Role.Checkbox,
                            onValueChange={cableVerified=it;confirmed=false}),
                        verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)){
                        Checkbox(cableVerified,null,enabled=available && master)
                        Text(if(plan.manualScania)"Сверил адрес блока, питание и прямой кабель. Подтверждаю сеть Scania P/G/R на 6/14, 250 кбит/с."
                            else if(plan.isVolvo)"Сверил разводку J1708, исполнение машины и кабель Volvo для CDP+."
                            else if(scaniaAdapter)"Сверил круглую розетку Scania 16 (не K1) и J1939-73. Питание на 1, масса на 2, пара 5H/9L. Сверил скорость по схеме."
                            else if(plan.socket?.manual!=null)"Сверил кабель и скорость по схеме шасси · "+plan.socket.manual.label
                            else if(diagram==null)"Сверил ЭБУ и прямой кабель. Подтверждаю обычный OBD двигателя на 6/14, включая режимы 01, 03 и 07."
                            else if(diagram.vehicle.make=="Scania" && diagram.scope.startsWith("DOC_"))"Сверил поколение электросистемы, ЭБУ и переходник. Это не 9742B. На выбранной линии подтверждена диагностика J1939-73 · "+diagram.route.label
                            else "Сверил ЭБУ и кабель. Схема подтверждает сервисную J1939-73 с чтением ошибок на выбранной линии · "+diagram.route.label)
                    }
                }
                if((scaniaAdapter && !plan.requiresMaster) || novus || plan.udsGroup!=null || plan.standard!=null || plan.isManK3 || catalog500 || fh4Extra)Row(Modifier.fillMaxWidth().heightIn(min=52.dp)
                    .toggleable(value=cableVerified,enabled=available,role=Role.Checkbox,onValueChange={cableVerified=it;confirmed=false}),
                    verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)){
                    Checkbox(cableVerified,null,enabled=available)
                    Text(if(scaniaAdapter)"По схеме подтвердил круглую розетку Scania 16 (не K1 и не OBD). Питание на 1, масса на 2, диагностическая пара 5H/9L. Переходник подходит."
                        else if(plan.udsGroup!=null)"Сверил по схеме шасси диагностическую CAN 500 кбит/с и кабель CDP+."
                        else if(plan.isManK3)"Сверил разъём X200 на 16 контактов, K-линию на контакте 3 и кабель для MAN." else if(fh4Extra)"Сверил схему XA и диагностическую сеть Volvo на 6/14, 500 кбит/с." else if(catalog500)"Сверил оборудование, кабель и диагностическую сеть Scania S на 500 кбит/с."
                        else if(plan.standard!=null)"Сверил по схеме линию J1708 и подключил совместимый кабель CDP+."
                        else "По схеме проверил совместимость прямого кабеля. Это стандартный OBD с массой на 4/5 и питанием на 16.")
                }
                Row(Modifier.fillMaxWidth().heightIn(min=52.dp)
                    .toggleable(value=confirmed,enabled=available && cableReady,role=Role.Checkbox,onValueChange={confirmed=it}),
                    verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)){
                    Checkbox(confirmed,null,enabled=available && cableReady)
                    Text(if(plan.socket!=null)"Исполнение и кабель подходят. Питание проверено. Начать чтение."
                        else if(plan.manualScania)"Разрешаю один запрос списка ошибок без предварительного опознавания этого блока."
                        else if(plan.scaniaPass==ScaniaS6.Pass.EIGHT)"Проверил питание и сеть 6/14. Разрешаю чтение восьми блоков Scania."
                        else if(plan.udsGroup!=null || plan.isManK3 || catalog500 || fh4Extra)"Проверил питание и массы. Разрешаю пробное чтение по выбранным адресам."
                        else if(plan.standard!=null || plan.isVolvo)"Проверил питание и массы. Разрешаю последовательный опрос J1708 по списку ниже."
                        else if(plan.requiresMaster)"Проверил питание и массы. Разрешаю один опрос выбранной сети."
                        else if(plan.pgrSeven)"По схеме проверил прямой разъём 16 pin, питание и контакты 6/14. Разрешаю чтение семи блоков."
                        else if(plan.isTk4)"Сверил маркировку ABS TK4-24, разъём, питание и кабель. Разрешаю чтение ошибок."
                        else if(plan.chassisOnly)"Проверил по схеме питание, кабель и отдельную сеть шасси на 3/11 адаптера. Разрешаю один опрос."
                        else if(directObd)
                        "По схеме проверил OBD CAN на 6/14, питание и прямой кабель. Разрешаю автопоиск."
                        else if(extra && MiniChassisLinks.find(v)?.round == true)
                            "Проверил обе сети, питание и разводку C/D → 6/14, F/G → 3/11. Разрешаю оба опроса."
                        else if(paired && extra)"По схеме проверил исполнение, питание и кабель для обоих этапов. Разрешаю оба опроса."
                        else "Проверил исполнение, разъём, питание и кабель по схеме")
                }
                Button(onClick={if(confirmed && cableReady && available){confirmed=false;cableVerified=false;search.tap(MiniTap.CONFIRM);if(extra)search.tap(MiniTap.EXTRA);begin(plan,extra)}},
                    enabled=confirmed && cableReady && available,modifier=Modifier.fillMaxWidth().heightIn(min=56.dp)){
                    Text(if(plan.udsGroup?.wwh==true)"Читать ошибки выбросов по WWH-OBD"
                        else if(plan.udsGroup!=null)"Читать по UDS · "+plan.primary.size
                        else if(plan.isManK3)"Читать MAN по K-line · "+plan.primary.size
                        else if(plan.standard!=null)"Читать по J1708 · "+plan.primary.size
                        else if(plan.isVolvo)"Читать блоки Volvo · "+plan.primary.size
                        else if(plan.discoversNetwork)"Найти и прочитать активные ошибки"
                        else if(plan.engineDiagram!=null || plan.socket?.mode==MiniDriverSockets.Mode.ENGINE)"Читать ошибки двигателя" else if(plan.pgrSeven)"Читать 7 блоков"
                        else if(plan.scaniaPass==ScaniaS6.Pass.EIGHT)"Читать 8 блоков"
                        else if(plan.manualScania)"Запросить ошибки без ID"
                        else if(plan.block!=null)"Читать выбранный блок" else if(plan.chassisOnly)"Читать сеть шасси" else if(plan.isTk4)"Читать ABS"
                        else if(plan.primary.singleOrNull()==MiniDriverStep.Trailer(true))"Проверить связь"
                        else if(v==null && plan.fieldKind==null)"Читать прицеп" else "Читать машину")
                }
                if(MiniChassisLinks.find(v)!=null || count>1 || extra || (guide!=null && network==null && !search.showResult)){
                    TextButton(onClick={showSetup=!showSetup}){Text("Какие блоки проверим")}
                    if(showSetup) {
                        val profile = MiniChassisLinks.find(v)
                        if (profile == null) Text(plan.steps(extra).joinToString("\n"){it.title})
                        else {
                            Text(when {
                                plan.chassisOnly -> if(profile.round)"Только сеть F/G через 3/11" else "Только сеть шасси на 3/11"
                                profile.round && extra -> "Диагностическая сеть C/D и сеть автомобиля F/G"
                                profile.round -> "Только диагностическая сеть C/D"
                                extra -> "OBD двигателя на 6/14 и общая сеть на 3/11"
                                else -> "Только OBD двигателя на 6/14"
                            })
                            ChassisEvidencePanel(profile,null)
                        }
                    }
                }
            }
        }
    }
}

/** This writes the current, already visible result only at the driver's
 * request. The owner's separate ZIP and its authorization are unchanged. */
@Composable
private fun MiniSaveFieldResult(plan:MiniDriverPlan,visit:MiniFieldVisit,rows:List<MiniScanBlock>){
    val resolver=LocalContext.current.contentResolver
    val scope=rememberCoroutineScope()
    var message by remember(visit){mutableStateOf("")}
    var pending by remember(visit){mutableStateOf<List<MiniScanBlock>?>(null)}
    val save=rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("text/plain")){uri->
        val captured=pending
        if(uri==null || captured==null){
            pending=null
            message="Сохранение отменено."
        }else scope.launch{
            val ok=withContext(Dispatchers.IO){
                runCatching{
                    val text=MiniFieldReadout.resultText(plan,visit,captured)
                    requireNotNull(resolver.openOutputStream(uri,"wt")).bufferedWriter(Charsets.UTF_8).use{it.write(text)}
                }.isSuccess
            }
            message=if(ok)"Результат сохранён · "+visit.id else "Не удалось записать файл. Выберите другую папку."
            pending=null
        }
    }
    OutlinedButton(onClick={
        if(pending==null){
            pending=rows.toList()
            message=""
            runCatching{save.launch("TrakSOS-"+visit.id+".txt")}.onFailure{
                pending=null
                message="Не удалось открыть выбор файла. Сделайте снимок результата."
            }
        }
    },enabled=pending==null,modifier=Modifier.fillMaxWidth()){
        Text(if(pending==null)"Сохранить результат" else "Сохранение…")
    }
    Text(message.ifBlank{"Сохраните результат этой машины в TXT перед следующим опросом."},
        style=MaterialTheme.typography.bodySmall)
}

/** A reference and a record of actual sources remain distinct even if both
 * networks respond with the same SA. There is no path from input to a read. */
@Composable
private fun ChassisEvidencePanel(profile: MiniChassisLinks.Variant, rows: List<MiniScanBlock>?) {
    var expanded by remember(profile,rows == null) { mutableStateOf(false) }
    val observed = remember(profile,rows) { MiniChassisLinks.observed(profile,rows.orEmpty()) }
    val names = remember(profile) { MiniChassisLinks.addresses(profile) }
    val style = MaterialTheme.typography.bodySmall
    TextButton(onClick = { expanded = !expanded }) {
        Text(when {
            expanded -> "Скрыть сведения о сетях"
            rows == null -> "Подключение и адреса"
            else -> "Ответы J1939 по линиям · " + observed.size
        })
    }
    if (!expanded) return
    if (rows != null) {
        if (observed.isEmpty()) Text("Нет подтверждённых ответов J1939. Это не результат проверки всех блоков.",style=style)
        observed.forEach { Text(it,style=style) }
    } else {
        Text(profile.requirement,style=style)
        Text(profile.check,style=style)
    }
    Text("J1939 · активные DM1, при полноценном ответе — сохранённые DM2 и идентификация. Доступность зависит от блока.",style=style)
    if (names.isEmpty()) {
        Text("Для этой схемы подтверждены линии. Назначение блоков по адресам отдельно не проверено.",style=style)
        return
    }
    Text("Справочник шасси · " + (if(profile.round) "F/G" else "3/11"),style=MaterialTheme.typography.titleSmall)
    Text("Список возможных источников. По адресу нельзя подтвердить комплектацию.",style=style)
    names.forEach { (sa,title) -> Text("0x" + MiniKwpServices.hex(sa) + " · " + title,style=style) }
    if (MiniChassisLinks.messages(profile,0).isEmpty()) return
    if (65226 in MiniChassisLinks.messages(profile,0))
        Text("В таблице изготовителя DM1 указан у двигателя, SA 00. Для других адресов нужна запись.",style=style)
    var raw by remember(profile) { mutableStateOf("") }
    OutlinedTextField(raw,{ raw = it.take(16) },modifier=Modifier.fillMaxWidth(),singleLine=true,
        label={ Text("Сверить CAN ID · 8 HEX-цифр") })
    if (raw.isNotBlank()) {
        val id = raw.trim().takeIf { it.matches(Regex("[0-9A-Fa-f]{8}")) }?.toLongOrNull(16)
        val match = id?.let { MiniChassisLinks.source(profile,it) }
        Text(when {
            id == null || id > 0x1FFFFFFFL -> "Нужен 29-битный идентификатор."
            match == null -> "Такой пары PGN и SA в выбранной таблице нет."
            else -> "По справочнику · $match"
        },style=style)
    }
}

@Composable
internal fun ReadCommandPicker(make:String?,index:Map<TruckCandidate,List<DriverFamily>>?,
                              close:()->Unit,trailer:Boolean=false,select:(MiniDriverPlan)->Unit){
    var query by remember(make){mutableStateOf("")}
    var speed by remember{mutableStateOf<Int?>(null)}
    var pair by remember{mutableStateOf<String?>(null)}
    var menu by remember{mutableStateOf(false)}
    val entries by produceState<List<MiniReadCommands.Entry>?>(null,make,index,trailer){
        if(trailer)value=listOf(MiniReadCommands.trailer())
        else if(index!=null)value=withContext(Dispatchers.Default){MiniReadCommands.entries(make,index)}
    }
    MiniFullscreenDialog(make ?: "Команды чтения",close,showConnection=false){
        Column(Modifier.weight(1f).fillMaxWidth().padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            OutlinedTextField(query,{query=it.take(150)},singleLine=true,modifier=Modifier.fillMaxWidth(),
                label={Text("Модель, год, блок или команда CDP+")})
            Text("Выберите точное исполнение. Откроется выбранный план чтения. Совпадение команды не подтверждает совместимость кабеля и блока.",
                style=MaterialTheme.typography.bodySmall)
            if(!trailer){
                Row(horizontalArrangement=Arrangement.spacedBy(6.dp)){
                    listOf<Int?>(null,250,500).forEach{rate->
                        FilterChip(selected=speed==rate,onClick={speed=rate},label={Text(rate?.toString()?:"Все")})
                    }
                }
                Box{
                    OutlinedButton(onClick={menu=true},modifier=Modifier.fillMaxWidth()){
                        Text("CAN · "+(pair?:"любая пара")+" · "+(speed?.let{"$it кбит/с"}?:"любая скорость"))
                    }
                    DropdownMenu(menu,{menu=false}){
                        listOf(null,"6/14","3/11","11/12").forEach{pins->
                            DropdownMenuItem(text={Text(pins?:"Все пары")},onClick={pair=pins;menu=false})
                        }
                    }
                }
            }
            val source=entries
            if(source==null)LinearProgressIndicator(Modifier.fillMaxWidth())
            else key(query,source,speed,pair){
                val hits by produceState<List<MiniReadCommands.Hit>?>(null){
                    value=withContext(Dispatchers.Default){MiniReadCommands.find(miniFilterRoutes(source,speed,pair),query)}
                }
                val rows=hits
                if(rows==null)LinearProgressIndicator(Modifier.fillMaxWidth())
                else if(rows.isEmpty())Text("Подходящих планов чтения нет.")
                else {
                    Text("Планов чтения · "+rows.size)
                    LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(8.dp)){
                        items(rows){hit->
                            val isolated=remember(hit){MiniReadCommands.singleBlock(hit)}
                            OutlinedButton(onClick={select(isolated ?: hit.plan)},modifier=Modifier.fillMaxWidth()){
                                Column(Modifier.fillMaxWidth()){
                                    Text(hit.plan.title)
                                    Text(hit.route.label,style=MaterialTheme.typography.bodySmall)
                                    Text(hit.route.commands.joinToString("\n"),style=MaterialTheme.typography.bodySmall)
                                    val optional=hit.route.conditional
                                    if(optional.isNotEmpty()){
                                        val terms=query.trim().split(' ').filter{it.length>1}
                                        val matched=optional.filter{cmd->terms.any{cmd.contains(it,true)}}
                                        Text("По ответу блока · "+optional.size,style=MaterialTheme.typography.bodySmall)
                                        if(matched.isNotEmpty())Text(matched.joinToString("\n"),style=MaterialTheme.typography.bodySmall)
                                    }
                                    if(hit.count>1)Text("Ещё совпадений в плане · "+(hit.count-1))
                                    Text(if(isolated!=null)"К выбранному блоку" else "Перейти к плану")
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

internal fun miniFilterRoutes(entries:List<MiniReadCommands.Entry>,speed:Int?,pair:String?):List<MiniReadCommands.Entry>{
    if(speed==null && pair==null)return entries
    val commands=CdpJ1939Route.entries.filter{(speed==null||speed==it.kbps)&&(pair==null||pair==it.pins)}
        .map{it.initCommand}.toSet()
    return entries.mapNotNull{entry->
        val routes=entry.routes.filter{route->route.commands.any{it in commands}}
        if(routes.isEmpty())null else entry.copy(routes=routes)
    }
}
