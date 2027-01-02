package ru.traksos.minidiagnostic

import android.content.Context
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

internal data class MiniGarageCard(val owner:String,val trailer:Boolean,val vehicle:MiniGarageVehicle){
    val label get()=listOfNotNull(if(trailer)"Прицеп" else null,vehicle.brand,vehicle.model,
        vehicle.year?.toString(),vehicle.plate).filter{it.isNotBlank()}.joinToString(" · ")
}

internal fun miniMakeKey(make:String)=when(val key=make.lowercase().filter{it.isLetterOrDigit()}){
    "мерседес","мерседесбенц","mercedes"->"mercedesbenz"
    "рено","renault"->"renaulttrucks"
    "вольво"->"volvo"
    "скания"->"scania"
    "даф"->"daf"
    "ман"->"man"
    "исузу"->"isuzu"
    "kamaz"->"камаз"
    else->key
}
// A free-form search alias (e.g. "4HK1") is not a garage series key.
private fun isuzuFamily(model:String):MiniFieldKind? = when(model.trim().lowercase()){
    "elf","n series",MiniFieldKind.ELF.model.lowercase() -> MiniFieldKind.ELF
    "forward","f series",MiniFieldKind.FORWARD.model.lowercase() -> MiniFieldKind.FORWARD
    "giga" -> MiniFieldKind.GIGA
    else -> null
}

internal fun miniMatches(card:MiniGarageCard,plan:MiniDriverPlan):Boolean {
    if(plan.standard!=null)return false
    if(plan.udsGroup!=null || plan.isManK3)return !card.trailer && MiniProtocolGuide.matches(card.vehicle,plan)
    val scope=MiniScope.from(plan)
    if(card.trailer||scope.trailer)return card.trailer==scope.trailer
    if(miniMakeKey(card.vehicle.brand)!=miniMakeKey(scope.make))return false
    if(scope.make=="Isuzu"){
        val saved=isuzuFamily(card.vehicle.model)
        val chosen=plan.fieldKind ?: isuzuFamily(scope.model)
        if(saved!=null && chosen!=null && saved!=chosen)return false
    }
    val year=card.vehicle.year ?: return true
    // The F-Series HD OBD profile has a known range but no synthetic vehicle year.
    if(plan.isFNetwork)return year in 2022..2023
    return plan.truck?.span==null && (scope.year==null || year==scope.year)
}

// Build the field choices first. TK4-24 is independent of the N-series engine
// entries, so filtering the engine index by garage year would lose the ABS.
internal fun MiniFieldKind.pickerChoices(brand:TruckCandidate,card:MiniGarageCard?):List<Pair<String,MiniDriverPlan>> {
    if(brand.maker!=make)return emptyList()
    return choices(miniDriverIndex[brand].orEmpty()).filter{card==null || miniMatches(card,it.second)}
}

// An exact N/F series badge can match just one dated profile while the
// separate, conditional engine procedure remains available. Ask which one.
internal fun miniGarageField(brand:TruckCandidate,card:MiniGarageCard):MiniFieldKind? {
    if(brand.maker!="Isuzu")return null
    return isuzuFamily(card.vehicle.model)?.takeIf{it.pickerChoices(brand,card).size>1}
}
internal fun miniShortKey(plan:MiniDriverPlan):String{
    val scope=MiniScope.from(plan)
    return listOf(scope.profile,scope.year,plan.isTk4,plan.isFNetwork,plan.chassisOnly,
        plan.fieldKind?.name,plan.block?.scaniaAddress,if(plan.pgrSeven)"PGR7" else plan.block?.title).joinToString("|")
}
private fun marks(c:Context)=c.getSharedPreferences("mini_favorites_v1",Context.MODE_PRIVATE)
private fun slot(c:Context)="profiles-"+MiniPrivateHistory.account(c)
private fun shortcuts(c:Context)=marks(c).getStringSet(slot(c),emptySet()).orEmpty().toSet()
private fun allPlans():Sequence<MiniDriverPlan> = sequence {
    yieldAll(MiniUdsAuto.plans.values)
    yield(MiniDriverPlan.manK3)
    yield(MiniJ1587Auto.full)
    yieldAll(MiniJ1587Auto.plans)
    yield(MiniDriverPlan.trailer(false));yield(MiniDriverPlan.trailer(true))
    for(brand in MiniFieldKind.brands(miniDriverIndex.keys)){
        val groups=miniDriverIndex[brand].orEmpty()
        val models=MiniFieldKind.models(brand.maker)
        if(models.isEmpty())for(group in groups){
            for(plans in group.exact.values)yieldAll(plans)
            for(row in group.ranges+group.badges.values.flatten())if(row.years.first!=row.years.last)yieldAll(row.plans)
        }
        else for(model in models)for(choice in model.choices(groups))yield(choice.second)
    }
}
private fun resolveMarks(keys:Set<String>):List<MiniDriverPlan>{
    if(keys.isEmpty())return emptyList()
    val prefixes=keys.map{it.substringBefore('|')}.toSet()
    return allPlans().filter{MiniScope.from(it).profile in prefixes}.flatMap{p->
        sequenceOf(p)+listOfNotNull(p.standaloneChassis(),p.scaniaSeven(),p.eight()?.let{p.onlyBlock(it)})+
            p.blocks().mapNotNull{p.onlyBlock(it)}
    }.filter{miniShortKey(it) in keys}.distinct().groupBy{miniShortKey(it)}
        .values.mapNotNull{it.singleOrNull()?.takeIf{plan->plan.current()}}.sortedBy{it.title}
}

@Composable
internal fun MiniMark(plan:MiniDriverPlan,available:Boolean,search:MiniDriverSearch){
    val c=LocalContext.current
    val owner=slot(c)
    val key=remember(plan){miniShortKey(plan)}
    var saved by remember(owner,key){mutableStateOf(key in shortcuts(c))}
    TextButton(onClick={
        if(slot(c)==owner){
            val list=shortcuts(c)
            marks(c).edit().putStringSet(owner,if(saved)list-key else list+key).apply()
            saved=!saved
            search.tap(MiniTap.FAVORITE)
        }
    },enabled=available,modifier=Modifier.heightIn(min=48.dp)){
        Text(if(saved)"★ Убрать из избранного" else "☆ В избранное")
    }
}

@Composable
internal fun MiniGaragePicker(search:MiniDriverSearch,available:Boolean,master:Boolean,
    openVolvo:(MiniSelectedRead)->Unit={}){
    var routes by remember(master){mutableStateOf(false)}
    var byUds by remember(master){mutableStateOf(false)}
    if(master && byUds){
        MiniUdsPicker(search,available){byUds=false}
        return
    }
    var byJ1587 by remember(master){mutableStateOf(false)}
    if(master && byJ1587){
        var query by remember{mutableStateOf("")}
        val groups=MiniJ1587Auto.plans
        val choices=remember(query){
            val term=query.trim()
            if(term.isBlank())listOf(MiniJ1587Auto.full)+groups else groups.flatMap{group->
                group.blocks().filter{it.title.contains(term,true)}.mapNotNull{group.onlyBlock(it)}
            }
        }
        MiniFullscreenDialog("Блоки по J1708 / J1587",{byJ1587=false},showConnection=false){
            Column(Modifier.weight(1f).fillMaxWidth().padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                Text("Выберите группу для автоматического опроса или найдите один блок по названию или номеру MID.")
                OutlinedTextField(query,{query=it.take(60)},singleLine=true,modifier=Modifier.fillMaxWidth(),
                    label={Text("Например, 137 или тормоза")})
                if(choices.isEmpty())Text("Совпадений нет. Попробуйте другой номер или часть названия.")
                LazyColumn(Modifier.weight(1f).fillMaxWidth(),verticalArrangement=Arrangement.spacedBy(6.dp)){
                    items(choices){plan->
                        val name=plan.block?.title ?: (requireNotNull(plan.standard).title+" · "+plan.primary.size)
                        MiniGuidedChoiceRow(name,available){
                            search.garage=null
                            search.direct=true
                            search.tap(if(plan.block==null)MiniTap.PROFILE else MiniTap.BLOCK)
                            search.select(plan)
                        }
                    }
                }
            }
        }
        return
    }
    val browser=search.browser
    if(browser!=null){
        MiniRoutePicker(search,browser,available,master,openVolvo)
        return
    }
    val c=LocalContext.current.applicationContext
    val owner=MiniPrivateHistory.account(c)
    val worker=rememberCoroutineScope()
    var reload by remember{mutableIntStateOf(0)}
    var loading by remember(owner){mutableStateOf(owner.isNotBlank())}
    var cards by remember(owner){mutableStateOf(emptyList<MiniGarageCard>())}
    var error by remember(owner){mutableStateOf(false)}
    var choosing by remember{mutableStateOf(false)}
    var note by remember{mutableStateOf("")}
    var query by remember{mutableStateOf("")}
    val favorites by produceState(emptyList<MiniDriverPlan>(),owner){
        value=withContext(Dispatchers.Default){resolveMarks(shortcuts(c))}
    }
    LaunchedEffect(owner,reload){
        if(search.trail==null && MiniJourneys.enabled(c,owner))search.trail=MiniTrace().apply{add(MiniTap.AUTO)}
        if(owner.isBlank())return@LaunchedEffect
        loading=true;error=false
        val requests=listOf(VehicleKind.TRUCK,VehicleKind.TRAILER).map{kind->
            async(Dispatchers.IO){runCatching{MiniPrivateHistory.garage(c,kind).map{MiniGarageCard(owner,kind==VehicleKind.TRAILER,it)}}}
        }
        val results=requests.map{it.await()}
        if(owner==MiniPrivateHistory.account(c)){
            cards=results.flatMap{it.getOrDefault(emptyList())}
            error=results.any{it.isFailure}
        }
        loading=false
    }
    val ready=available&&!choosing
    fun open(card:MiniGarageCard){
        search.garage=card
        search.tap(MiniTap.GARAGE)
        if(card.trailer){search.page=MiniSearchPage.TRAILER;return}
        choosing=true
        worker.launch{
            try{
                val (make,exact,field)=withContext(Dispatchers.Default){
                    val match=MiniProtocolGuide.brands(MiniDriverSockets.index.keys).singleOrNull{
                        miniMakeKey(it.maker)==miniMakeKey(card.vehicle.brand)
                    }
                    val v=card.vehicle
                    val family=match?.let{miniGarageField(it,card)}
                    val plan=if(match==null||family!=null||v.year==null||v.model.isBlank())null else
                        MiniDriverSockets.index[match].orEmpty().asSequence().flatMap{it.exact[v.year].orEmpty()}
                            .filter{p->p.truck?.let{it.make==match.maker && it.exactYear==v.year &&
                            it.model.equals(v.model.trim(),true)}==true}.distinct().singleOrNull()
                    val clarify=match!=null && MiniProtocolGuide.additional(match.maker,"").any{miniMatches(card,it)}
                    Triple(match,plan?.takeIf{!clarify && it.current()},family)
                }
                if(owner!=MiniPrivateHistory.account(c) || search.page!=MiniSearchPage.KIND)return@launch
                when{
                    make==null->{note="Для этой марки пока нет плана чтения. Карточка осталась в гараже.";search.garage=null}
                    exact!=null->{search.direct=true;search.select(exact)}
                    else->{search.picker=DriverPickerState().apply{maker=make;model=field};search.page=MiniSearchPage.TRUCK}
                }
            }finally{choosing=false}
        }
    }
    MiniFullscreenDialog("Автоматический поиск",{search.home()},canClose=ready,showConnection=false){
        LazyColumn(Modifier.weight(1f).fillMaxWidth().padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            if(owner.isNotEmpty()){
                item{MiniSettingsHeading("Мои машины")}
                if(loading||choosing)item{LinearProgressIndicator(Modifier.fillMaxWidth())}
                if(error)item{
                    Text("Гараж загружен не полностью. Избранное и каталог доступны без сети.")
                    TextButton(onClick={reload++},enabled=!loading&&ready){Text("Обновить гараж")}
                }
                if(!loading&&!error&&cards.isEmpty())item{Text("Добавьте технику в гараж TrakSOS или выберите её ниже.")}
                if(cards.size>4)item{OutlinedTextField(query,{query=it.take(60)},singleLine=true,
                    label={Text("Модель или госномер")},modifier=Modifier.fillMaxWidth())}
                val filtered=cards.filter{it.label.contains(query.trim(),true)}
                if(cards.size>4&&filtered.isEmpty())item{Text("В гараже совпадений нет")}
                items(filtered,key={it.vehicle.id+it.trailer}){card->
                    MiniGuidedChoiceRow(card.label,ready){open(card)}
                }
                if(note.isNotEmpty())item{Text(note,color=MaterialTheme.colorScheme.error)}
            }
            val allowed=favorites.filter{master || !it.manualReviewOnly()}
            if(allowed.isNotEmpty()){
                item{MiniSettingsHeading("Избранное")}
                items(allowed){plan->MiniGuidedChoiceRow(MiniProtocolGuide.title(plan),ready){
                    search.garage=null;search.direct=true;search.tap(MiniTap.FAVORITE);search.select(plan)
                }}
            }
            item{MiniSettingsHeading("Вся техника")}
            item{MiniGuidedChoiceRow("Грузовик",ready){
                search.garage=null;search.direct=false;search.tap(MiniTap.TRUCK)
                search.picker=DriverPickerState();search.page=MiniSearchPage.TRUCK
            }}
            item{MiniGuidedChoiceRow("Прицеп / полуприцеп",ready){
                search.garage=null;search.direct=false;search.tap(MiniTap.TRAILER);search.page=MiniSearchPage.TRAILER
            }}
            item{MiniGuidedChoiceRow(if(master)"Все модели и маршруты" else "Справка по другим моделям",ready){
                search.garage=null
                search.browser=MiniRouteBrowser()
            }}
            if(master){
                item{WorkshopDisclosure("Выбор сети и блока",routes,ready){routes=!routes}}
            }
            if(master && routes){
                item{MiniGuidedChoiceRow("Блоки по UDS и WWH-OBD",ready){byUds=true}}
                item{MiniGuidedChoiceRow("Блоки по J1708 / J1587",ready){byJ1587=true}}
                item{MiniGuidedChoiceRow("MAN TGX · K-line X200",ready){
                    search.garage=null;search.direct=true;search.tuning=true;search.select(MiniDriverPlan.manK3)
                }}
                item{MiniGuidedChoiceRow("Грузовик по схеме шасси",ready){
                    search.garage=null;search.direct=false;search.tap(MiniTap.TRUCK)
                    search.picker=DriverPickerState(byDiagram=true);search.page=MiniSearchPage.TRUCK
                }}
                item{MiniGuidedChoiceRow("Поиск по двигателю и ЭБУ",ready){
                    search.garage=null;search.direct=false;search.tap(MiniTap.TRUCK)
                    search.picker=DriverPickerState(byDiagram=true,byEngine=true);search.page=MiniSearchPage.TRUCK
                }}
            }
        }
    }
}
