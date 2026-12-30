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
    "вольво"->"volvo"
    "скания"->"scania"
    "даф"->"daf"
    "ман"->"man"
    "исузу"->"isuzu"
    "kamaz"->"камаз"
    else->key
}
internal fun miniMatches(card:MiniGarageCard,plan:MiniDriverPlan):Boolean {
    val scope=MiniScope.from(plan)
    if(card.trailer||scope.trailer)return card.trailer==scope.trailer
    return miniMakeKey(card.vehicle.brand)==miniMakeKey(scope.make) &&
        (card.vehicle.year==null||scope.year==null||card.vehicle.year==scope.year)
}
internal fun miniShortKey(plan:MiniDriverPlan):String{
    val scope=MiniScope.from(plan)
    return listOf(scope.profile,scope.year,plan.isTk4,plan.isFNetwork,plan.chassisOnly,
        plan.fieldKind?.name,plan.block?.scaniaAddress,plan.block?.title).joinToString("|")+
        if(plan.pgrSeven)"|PGR7" else ""
}
private fun marks(c:Context)=c.getSharedPreferences("mini_favorites_v1",Context.MODE_PRIVATE)
private fun slot(c:Context)="profiles-"+MiniPrivateHistory.account(c)
private fun shortcuts(c:Context)=marks(c).getStringSet(slot(c),emptySet()).orEmpty().toSet()
private fun allPlans():Sequence<MiniDriverPlan> = sequence {
    yield(MiniDriverPlan.trailer(false));yield(MiniDriverPlan.trailer(true))
    for(brand in MiniFieldKind.brands(miniDriverIndex.keys)){
        val groups=miniDriverIndex[brand].orEmpty()
        val models=MiniFieldKind.models(brand.maker)
        if(models.isEmpty())for(group in groups)for(plans in group.plans.values)yieldAll(plans)
        else for(model in models)for(choice in model.choices(groups))yield(choice.second)
    }
}
internal fun resolveMarks(keys:Set<String>):List<MiniDriverPlan>{
    if(keys.isEmpty())return emptyList()
    val prefixes=keys.map{it.substringBefore('|')}.toSet()
    return allPlans().filter{MiniScope.from(it).profile in prefixes}.flatMap{p->
        sequenceOf(p)+listOfNotNull(p.standaloneChassis(),p.scaniaSeven())+p.blocks().mapNotNull{p.onlyBlock(it)}
    }.filter{miniShortKey(it) in keys}.distinct().groupBy{miniShortKey(it)}
        .values.mapNotNull{it.singleOrNull()?.takeIf{plan->plan.current()}}.sortedBy{it.title}
}

@Composable
internal fun MiniMark(plan:MiniDriverPlan,available:Boolean,search:MiniDriverSearch){
    val c=LocalContext.current
    val owner=slot(c)
    val card=search.garage
    val key=remember(plan,card){miniBookmarkKey(plan,card)}
    var saved by remember(owner,key){mutableStateOf(key in shortcuts(c))}
    TextButton(onClick={
        if(slot(c)==owner && (card==null||card.owner==MiniPrivateHistory.account(c))){
            val list=shortcuts(c)
            marks(c).edit().putStringSet(owner,if(saved)list-key else list+key).apply()
            saved=!saved
            search.tap(MiniTap.FAVORITE)
        }
    },enabled=available,modifier=Modifier.heightIn(min=48.dp)){
        Text(if(saved)"★ Убрать из избранного" else if(card!=null)"☆ Запомнить для этой машины" else "☆ В избранное")
    }
}

@Composable
internal fun MiniGaragePicker(search:MiniDriverSearch,available:Boolean){
    val c=LocalContext.current.applicationContext
    val owner=MiniPrivateHistory.account(c)
    val worker=rememberCoroutineScope()
    var reload by remember{mutableIntStateOf(0)}
    var loading by remember(owner){mutableStateOf(owner.isNotBlank())}
    val kinds=listOf(VehicleKind.TRUCK,VehicleKind.TRAILER)
    var cards by remember(owner){mutableStateOf(kinds.flatMap{MiniPrivateHistory.driverCache(c,owner,it)})}
    var error by remember(owner){mutableStateOf(false)}
    var choosing by remember{mutableStateOf(false)}
    var note by remember{mutableStateOf("")}
    var query by remember(owner){mutableStateOf("")}
    var expanded by remember(owner){mutableStateOf(false)}
    var showAllMarks by remember(owner){mutableStateOf(false)}
    var orphan by remember(owner){mutableStateOf<MiniFavorite?>(null)}
    var keys by remember(owner){mutableStateOf(shortcuts(c))}
    val plans by produceState(emptyList<MiniDriverPlan>(),owner,keys){
        value=withContext(Dispatchers.Default){resolveMarks(keys.map(::miniFavoritePlan).toSet())}
    }
    val favorites by produceState(emptyList<MiniFavorite>(),owner,keys,plans,cards){
        value=withContext(Dispatchers.Default){miniResolveFavorites(keys,plans,cards,owner)}
    }
    LaunchedEffect(owner,reload){
        if(search.trail==null && MiniJourneys.enabled(c,owner))search.trail=MiniTrace().apply{add(MiniTap.AUTO)}
        if(owner.isBlank())return@LaunchedEffect
        loading=true;error=false
        val requests=kinds.map{kind->
            async(Dispatchers.IO){MiniPrivateHistory.driverGarage(c,owner,kind)}
        }
        val results=requests.map{it.await()}
        cards=if(owner==MiniPrivateHistory.account(c))results.flatMap{it.rows} else emptyList()
        error=results.any{it.offline}
        loading=false
    }
    val ready=available&&!choosing
    fun current(card:MiniGarageCard):Boolean{
        if(card.owner==owner && MiniPrivateHistory.driverCardCurrent(c,card))return true
        note="Обновите гараж и выберите машину заново."
        error=true
        return false
    }
    fun open(card:MiniGarageCard){
        if(!current(card))return
        search.garage=card
        search.tap(MiniTap.GARAGE)
        if(card.trailer){search.page=MiniSearchPage.TRAILER;return}
        choosing=true
        worker.launch{
            try{
                val (make,exact)=withContext(Dispatchers.Default){
                    val match=MiniFieldKind.brands(miniDriverIndex.keys).singleOrNull{
                        miniMakeKey(it.maker)==miniMakeKey(card.vehicle.brand)
                    }
                    val v=card.vehicle
                    val plan=if(match==null||v.year==null||v.model.isBlank())null else
                        allPlans().filter{p->p.truck?.let{it.make==match.maker && it.year==v.year &&
                            it.model.equals(v.model.trim(),true)}==true}.distinct().singleOrNull()
                    match to plan?.takeIf{it.current()}
                }
                if(owner!=MiniPrivateHistory.account(c) || search.page!=MiniSearchPage.KIND || !current(card))return@launch
                when{
                    make==null->{note="Для этой марки пока нет плана чтения. Карточка осталась в гараже.";search.garage=null}
                    exact!=null->{search.direct=true;search.select(exact)}
                    else->{search.picker=DriverPickerState().apply{maker=make};search.page=MiniSearchPage.TRUCK}
                }
            }finally{choosing=false}
        }
    }
    fun use(mark:MiniFavorite,card:MiniGarageCard?){
        if(owner!=MiniPrivateHistory.account(c) || mark.saved !in keys || !mark.plan.current())return
        if(card!=null && (!current(card) || miniBookmarkKey(mark.plan,card)!=mark.saved))return
        search.garage=card
        search.direct=true
        search.tap(MiniTap.FAVORITE)
        search.select(mark.plan)
        if(card==null && mark.bound)search.notice="Профиль без машины. Отчёт не будет привязан к гаражу."
    }
    orphan?.let{mark->
        AlertDialog(onDismissRequest={orphan=null},title={Text("Машина не подтверждена")},
            text={Text("Не удалось подтвердить карточку для «"+mark.plan.title+"». Можно открыть профиль без привязки. Отчёт останется в общей истории кабинета.")},
            confirmButton={TextButton(onClick={orphan=null;use(mark,null)}){Text("Без привязки")}},
            dismissButton={
                Column{
                    TextButton(onClick={orphan=null;reload++}){Text("Обновить гараж")}
                    TextButton(onClick={
                        if(MiniPrivateHistory.account(c)==owner){
                            keys=shortcuts(c)-mark.saved
                            marks(c).edit().putStringSet("profiles-"+owner,keys).apply()
                        }
                        orphan=null
                    }){Text("Убрать закладку")}
                    TextButton(onClick={orphan=null}){Text("Отмена")}
                }
            })
    }
    MiniFullscreenDialog("Автоматический поиск",{search.home()},canClose=ready,showConnection=false){
        LazyColumn(Modifier.weight(1f).fillMaxWidth().padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            if(owner.isNotEmpty()){
                item{MiniSettingsHeading("Мои машины")}
                if(loading||choosing)item{LinearProgressIndicator(Modifier.fillMaxWidth())}
                if(error)item{
                    Text(if(cards.isEmpty())"Гараж недоступен. Избранное и каталог можно открыть без сети."
                        else "Не удалось обновить весь гараж. Сверьте машину перед чтением.")
                    TextButton(onClick={reload++},enabled=!loading&&ready){Text("Обновить гараж")}
                }
                if(!loading&&!error&&cards.isEmpty())item{Text("Добавьте технику в гараж TrakSOS или выберите её ниже.")}
                if(cards.size>4)item{OutlinedTextField(query,{query=it.take(60)},singleLine=true,
                    label={Text("Модель или госномер")},modifier=Modifier.fillMaxWidth())}
                val filter=if(cards.size>4)query.trim() else ""
                val filtered=if(filter.isEmpty())cards else cards.filter{it.label.contains(filter,true)}
                if(cards.size>4&&filtered.isEmpty())item{Text("В гараже совпадений нет")}
                items(if(expanded || filter.isNotEmpty())filtered else filtered.take(4),key={it.vehicle.id+it.trailer}){card->
                    MiniGuidedChoiceRow(card.label,ready){open(card)}
                }
                if(filter.isEmpty() && cards.size>4)item{
                    TextButton(onClick={expanded=!expanded},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                        Text(if(expanded)"Свернуть список" else "Все мои машины · "+cards.size)
                    }
                }
                if(note.isNotEmpty())item{Text(note,color=MaterialTheme.colorScheme.error)}
            }
            if(favorites.isNotEmpty()){
                item{MiniSettingsHeading("Избранное")}
                items(if(showAllMarks)favorites else favorites.take(4),key={it.saved}){mark->
                    val label=when{
                        mark.card!=null->mark.plan.title+" · "+mark.card.vehicle.plate.ifBlank{"Из гаража"}
                        !mark.bound->mark.plan.title
                        loading->mark.plan.title+" · проверяем машину"
                        else->mark.plan.title+" · уточнить машину"
                    }
                    MiniGuidedChoiceRow(label,ready&&(!mark.bound || !loading || mark.card!=null)){
                        if(mark.bound && mark.card==null)orphan=mark else use(mark,mark.card)
                    }
                }
                if(favorites.size>4)item{
                    TextButton(onClick={showAllMarks=!showAllMarks},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                        Text(if(showAllMarks)"Свернуть избранное" else "Все закладки · "+favorites.size)
                    }
                }
            }
            item{MiniSettingsHeading("Вся техника")}
            item{MiniGuidedChoiceRow("Грузовик",ready){
                search.garage=null;search.direct=false;search.tap(MiniTap.TRUCK)
                search.picker=DriverPickerState();search.page=MiniSearchPage.TRUCK
            }}
            item{MiniGuidedChoiceRow("Прицеп / полуприцеп",ready){
                search.garage=null;search.direct=false;search.tap(MiniTap.TRAILER);search.page=MiniSearchPage.TRAILER
            }}
        }
    }
}
