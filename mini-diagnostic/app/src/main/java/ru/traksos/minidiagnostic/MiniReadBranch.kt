package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.Alignment
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

/** The UI preference cannot authorize a physical route. Keep the existing
 * route resolver and reject a plan that would silently switch reading modes. */
internal enum class MiniReadBranch(val title:String,val detail:String) {
    AUTO("Автоматически","Фирменный профиль или подтверждённая сеть"),
    OEM("Фирменное чтение","Ошибки доступных блоков по профилям производителя"),
    NETWORK("J1939","Ошибки ответивших блоков на подтверждённых сетях");

    fun permits(plan:MiniAutoRead):Boolean=when(plan){
        is MiniAutoRead.Blocked -> true
        is MiniAutoRead.Network -> this!=OEM
        is MiniAutoRead.Direct,is MiniAutoRead.Link -> this!=NETWORK
    }

    fun resolve(vehicle:MiniSelectedRead,target:AddressedFaultProfile?,confirmed:List<CdpJ1939Route>,
                preferred:CdpJ1939Route?,checkOnly:Boolean):MiniAutoRead{
        // If both independent routes exist, an explicit network selection
        // wins over the automatic resolver\'s default addressed priority.
        if(this==NETWORK && target==null && !checkOnly && vehicle.system==null && confirmed.isNotEmpty()){
            val routes=linkedSetOf<CdpJ1939Route>()
            if(preferred!=null && preferred in confirmed)routes.add(preferred)
            routes.addAll(confirmed)
            return MiniAutoRead.Network(routes)
        }
        val plan=MiniAutoRead.resolve(vehicle,target,confirmed,preferred,checkOnly)
        return if(permits(plan))plan else MiniAutoRead.Blocked("READ_MODE_MISMATCH")
    }
}

@Composable
internal fun MiniReadBranchPicker(branch:MiniReadBranch,enabled:Boolean,onGeneric:(()->Unit)?=null,onSelect:(MiniReadBranch)->Unit){
    Text("Способ диагностики",style=MaterialTheme.typography.titleMedium)
    MiniReadBranch.entries.forEach{option->
        if(option==branch)FilledTonalButton(onClick={onSelect(option)},enabled=enabled,
            modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("✓ "+option.title)}
        else OutlinedButton(onClick={onSelect(option)},enabled=enabled,
            modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(option.title)}
    }
    Text(branch.detail,style=MaterialTheme.typography.bodySmall)
    onGeneric?.let{open->
        OutlinedButton(onClick=open,enabled=enabled,modifier=Modifier.fillMaxWidth().heightIn(min=52.dp)){
            Text(MiniGenericJ1939.title)
        }
        Text("Поиск ответивших блоков на явно подтверждённых линиях, без выбора машины.",
            style=MaterialTheme.typography.bodySmall)
    }
}

/** The grouping is presentation only. The block key remains the complete
 * route and source address; never merge different ECUs with the same title. */
internal fun MiniScanBlock.readSourceLabel():String {
    if(id.startsWith("S6_"))return "Фирменное · ЭБУ "+id.removePrefix("S6_")
    val route=CdpJ1939Route.entries.firstOrNull{id.startsWith(it.name+"/")}
    if(route!=null)return "J1939 · "+route.label+" · адрес "+id.substringAfter('/')
    return "Блок · "+id
}

internal fun MiniScanBlock.readGroup():String {
    val profile=AddressedFaultProfile.entries.firstOrNull{it.name==id}
    if(profile!=null)return when(profile){
        AddressedFaultProfile.FR -> TruckSystem.VEHICLE_CONTROL.title
        AddressedFaultProfile.GM -> TruckSystem.BODY.title
        AddressedFaultProfile.EAPU -> "Обработка воздуха"
        else -> if(profile.catalogSystem==TruckSystem.UNKNOWN)"Прочие блоки" else profile.catalogSystem.title
    }
    if(id.startsWith("S6_")){
        if(title.startsWith("ЭБУ "))return "Неопознанные блоки"
        return when(id.removePrefix("S6_")){
            "00" -> TruckSystem.ENGINE.title
            "0B" -> TruckSystem.BRAKES.title
            "17" -> TruckSystem.INSTRUMENTS.title
            "2F" -> TruckSystem.SUSPENSION.title
            "30" -> "Обработка воздуха"
            "1E" -> "Видимость"
            "27" -> "Координатор"
            else -> "Прочие блоки"
        }
    }
    networkSystem?.let{return if(it==TruckSystem.UNKNOWN)"Неопознанные блоки" else it.title}
    return "Неопознанные блоки"
}
internal fun miniReadGroups(rows:List<MiniScanBlock>):Map<String,List<MiniScanBlock>> =
    rows.groupBy{it.readGroup()}


/** Present the actual already bound route, not the number of catalog names.
 * Multiple model/year choices reuse exactly the same implementation. */
internal data class MiniOemCoverage(val listCount:Int,val linkCount:Int,val scaniaAddresses:Int){
    val usable get()=listCount>0 || linkCount>0 || scaniaAddresses>0
    val canReadAll get()=listCount>0 || scaniaAddresses>0
    val label get()=when {
        scaniaAddresses>0 -> "Пробное чтение · до $scaniaAddresses адресов"
        listCount>0 -> "Чтение · $listCount блоков"+if(linkCount>0)" · связь ещё с $linkCount" else ""
        linkCount>0 -> "Только проверка связи · $linkCount"
        else -> "Нет привязанного фирменного профиля"
    }
}
internal object MiniOemCoverageIndex {
    fun status(make:String,model:String,year:Int):MiniOemCoverage{
        val profiles=AddressedVehicle.profiles(make,model,year)
        return MiniOemCoverage(profiles.count{it.canReadList},profiles.count{!it.canReadList},
            if(ScaniaS6.supports(make,model,year))ScaniaS6.routeCount() else 0)
    }
    private val known by lazy{
        TruckCatalog.candidates.filter{it.maker=="Scania" || AddressedVehicle.entries.any{v->v.make==it.maker}}
            .associate{make->make.maker to make.families.filter{model->
                TruckReadChoice.years.any{year->status(make.maker,model,year).usable}
            }.toSet()}
    }
    fun hasMake(make:String)=known[make].orEmpty().isNotEmpty()
    fun hasModel(make:String,model:String)=model in known[make].orEmpty()
}

/** Reuse the existing model -> ECU references as candidate family keys.
 * A name match is NOT an ECU identity or permission to send a command.
 * Keep the original scope/source on every binding; never collapse C3/C32,
 * CV44 and CV44+DNOX, or generic EDC7 into one physical route. */
internal object MiniSharedEcuCandidates {
    data class Group(val key:String,val references:List<TruckFamilyReference>)
    private val variant=Regex("^(?:BOSCH)?(EDC[0-9]{1,2}[A-Z]{1,3}[0-9]{1,3}(?:\\+DNOX)?)(?:\\(.*\\))?$")
    internal fun key(name:String):String? =
        variant.matchEntire(name.uppercase(java.util.Locale.ROOT).replace(Regex("\\s+"),""))?.groupValues?.get(1)
    val groups by lazy {
        TruckFamilyReferenceCatalog.entries.asSequence()
            .filter{it.type==TruckReferenceType.CONTROL_UNIT_NAME && it.system==TruckSystem.ENGINE && it.families.isNotEmpty()}
            .mapNotNull{reference->key(reference.name)?.let{it to reference}}
            .groupBy({it.first},{it.second})
            .filterValues{rows->rows.map{it.maker}.distinct().size>1}
            .map{(key,rows)->Group(key,rows)}
            .sortedBy{it.key}
    }
    fun forModel(make:String,model:String)=groups.filter{group->
        group.references.any{it.maker==make && model in it.families}
    }
}


internal enum class MiniReadCatalogPage {
    BRAND, MODEL, YEAR;
    fun previous():MiniReadCatalogPage?=when(this){
        BRAND -> null
        MODEL -> BRAND
        YEAR -> MODEL
    }
}

@Composable
private fun MiniReadTiles(items:List<String>,subtitle:(String)->String={""},available:(String)->Boolean={true},choose:(String)->Unit){
    val columns=if(LocalDensity.current.fontScale>1.3f)1 else 2
    for(chunk in items.chunked(columns)){
        Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(8.dp)){
            for(item in chunk){
                OutlinedCard(onClick={choose(item)},enabled=available(item),modifier=Modifier.weight(1f).fillMaxHeight()){
                    Column(Modifier.fillMaxWidth().heightIn(min=64.dp).padding(10.dp),
                        verticalArrangement=Arrangement.spacedBy(4.dp),horizontalAlignment=Alignment.CenterHorizontally){
                        Text(item,fontWeight=FontWeight.SemiBold,textAlign=androidx.compose.ui.text.style.TextAlign.Center,
                            color=if(available(item))MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha=.45f))
                        val note=subtitle(item)
                        if(note.isNotBlank())Text(note,style=MaterialTheme.typography.bodySmall,textAlign=androidx.compose.ui.text.style.TextAlign.Center)
                    }
                }
            }
            repeat(columns-chunk.size){Spacer(Modifier.weight(1f))}
        }
    }
}

/** Browse independently of the current vehicle. Only a year choice commits
 * metadata; it never begins a diagnostic session. */
@Composable
internal fun MiniReadCatalog(branch:MiniReadBranch,close:()->Unit,onGeneric:(()->Unit)?=null,select:(MiniSelectedRead)->Unit){
    var showSpecialEquipment by rememberSaveable(branch){mutableStateOf(false)}
    var page by rememberSaveable(branch){mutableStateOf(MiniReadCatalogPage.BRAND)}
    var make by rememberSaveable(branch){mutableStateOf<String?>(null)}
    var model by rememberSaveable(branch){mutableStateOf<String?>(null)}
    val maker=TruckCatalog.candidates.firstOrNull{it.maker==make}
    var query by remember(page,make,model){mutableStateOf("")}
    var limit by remember(page,query,make,model){mutableIntStateOf(32)}
    fun previous(){val parent=page.previous();if(parent==null)close() else page=parent}
    MiniFullscreenDialog(branch.title,{previous()},showConnection=true){
        key(page,make,model){
            Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),
                verticalArrangement=Arrangement.spacedBy(8.dp)){
                TextButton(onClick={previous()}){Text("‹ Назад")}
                Text(when(page){MiniReadCatalogPage.BRAND->"Марка грузовика";MiniReadCatalogPage.MODEL->"Модель · "+make.orEmpty();MiniReadCatalogPage.YEAR->"Год выпуска · "+model.orEmpty()},style=MaterialTheme.typography.headlineSmall)
                when(page){
                    MiniReadCatalogPage.BRAND -> {
                        if(branch!=MiniReadBranch.OEM)onGeneric?.let{open->
                            OutlinedButton(onClick=open,modifier=Modifier.fillMaxWidth().heightIn(min=52.dp)){
                                Text(MiniGenericJ1939.title)
                            }
                        }
                        if(branch!=MiniReadBranch.OEM)OutlinedButton(onClick={showSpecialEquipment=true},modifier=Modifier.fillMaxWidth()){Text("Справка: спецтехника")}
                        OutlinedTextField(query,{query=it.take(60)},singleLine=true,modifier=Modifier.fillMaxWidth(),label={Text("Поиск марки")})
                        val rows=TruckCatalog.candidates.filter{it.maker.contains(query.trim(),ignoreCase=true)}
                        val eligible=remember(rows,branch){rows.associate{it.maker to miniCatalogMakeAvailable(branch,it)}}
                        val ordered=rows.sortedByDescending{eligible[it.maker]==true}
                        MiniReadTiles(ordered.take(limit).map{it.maker},subtitle={name->
                            if(eligible[name]==true)"Есть профиль подключения" else "Пока нет подключения"
                        },available={eligible[it]==true}){name->make=name;model=null;page=MiniReadCatalogPage.MODEL}
                        if(ordered.size>limit)OutlinedButton(onClick={limit+=32},modifier=Modifier.fillMaxWidth()){Text("Ещё марки")}
                    }
                    MiniReadCatalogPage.MODEL -> {
                        OutlinedTextField(query,{query=it.take(80)},singleLine=true,modifier=Modifier.fillMaxWidth(),label={Text("Поиск модели")})
                        val rows=maker?.families.orEmpty().filter{it.contains(query.trim(),ignoreCase=true)}
                        val eligible=remember(rows,make,branch){rows.associateWith{miniCatalogModelAvailable(branch,make.orEmpty(),it)}}
                        val ordered=rows.sortedByDescending{eligible[it]==true}
                        MiniReadTiles(ordered.take(limit),subtitle={name->
                            if(branch==MiniReadBranch.NETWORK && MiniPilotJ1939.pilot(make,name))"Пилот · проверить комплектацию"
                            else if(eligible[name]==true)"Есть профиль"
                            else if(branch==MiniReadBranch.NETWORK)MiniPilotJ1939.reference(make,name) ?: "Пока нет подключения"
                            else "Пока нет подключения"
                        },available={eligible[it]==true}){name->model=name;page=MiniReadCatalogPage.YEAR}
                        if(ordered.size>limit)OutlinedButton(onClick={limit+=32},modifier=Modifier.fillMaxWidth()){Text("Ещё модели")}
                    }
                    MiniReadCatalogPage.YEAR -> {
                        val years=MiniReadModels.years(make,model)
                        MiniReadTiles(years.map{it.toString()},subtitle={year->
                            if(branch==MiniReadBranch.OEM)MiniOemCoverageIndex.status(make.orEmpty(),model.orEmpty(),year.toInt()).label
                            else if(MiniPilotJ1939.pilot(make,model) && MiniNetworkCoverageIndex.status(make.orEmpty(),model.orEmpty(),year.toInt())==MiniNetworkCoverage.CONFIRM)
                                "Пилот · подтвердить комплектацию и кабель"
                            else MiniNetworkCoverageIndex.status(make.orEmpty(),model.orEmpty(),year.toInt()).label
                        },available={miniCatalogYearAvailable(branch,make.orEmpty(),model.orEmpty(),it.toInt())}){year->MiniSelectedRead.truck(VehicleKind.TRUCK,maker,model,year.toInt(),null)?.let(select)}
                    }
                }
            }
        }
    }
    if(showSpecialEquipment)MiniSpecialEquipmentDialog{showSpecialEquipment=false}
}

@Composable
internal fun MiniOemBlockCards(vehicle:MiniSelectedRead,enabled:Boolean,onAddress:(AddressedFaultProfile)->Unit,onScania:(String)->Unit){
    val profiles=vehicle.addressedProfiles()
    val scania=MiniScaniaRead.supported(vehicle)
    var selected by remember(vehicle){mutableStateOf<String?>(null)}
    Text("Отдельные блоки",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
    val choices=profiles.map{it.name to it.screenName}+
        (if(scania)ScaniaS6.addresses().map{("S6_"+it) to ScaniaS6.candidateTitle(it)} else emptyList())
    for((id,title) in choices){
        OutlinedCard(onClick={selected=id},enabled=enabled,modifier=Modifier.fillMaxWidth()){
            Column(Modifier.padding(12.dp)){
                Text(title,fontWeight=FontWeight.SemiBold)
                val profile=profiles.firstOrNull{it.name==id}
                Text(if(profile!=null && !profile.canReadList)"Только связь" else "Чтение ошибок",style=MaterialTheme.typography.bodySmall)
            }
        }
    }
    if(choices.isEmpty())Text("Нет подключённых профилей этой комплектации.",style=MaterialTheme.typography.bodySmall)
    val references=remember(vehicle){MiniModelCoverageIndex.forTruck(vehicle.make,vehicle.model).named.filter{it.type==TruckReferenceType.CONTROL_UNIT_NAME}}
    var show by remember(vehicle){mutableStateOf(false)}
    if(references.isNotEmpty()){
        TextButton(onClick={show=!show}){Text(if(show)"Скрыть остальные блоки" else "Остальные блоки по каталогу ("+references.size+")")}
        if(show)references.groupBy{it.system}.forEach{(system,rows)->
            Text(system.title,style=MaterialTheme.typography.titleSmall)
            rows.distinctBy{it.name}.forEach{ref->
                OutlinedButton(onClick={},enabled=false,modifier=Modifier.fillMaxWidth()){Text(ref.name+" · чтение не привязано")}
            }
        }
    }
    selected?.let{id->
        val title=choices.firstOrNull{it.first==id}?.second
        if(title!=null)AlertDialog(onDismissRequest={selected=null},title={Text(title)},text={
            Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
                Text(vehicle.label)
                Text(miniReadSafety,style=MaterialTheme.typography.bodySmall)
                if(id=="S6_00")Text("Вариант EMS определяется по ответу ЭБУ. Название модели или мощность двигателя не заменяют идентификацию.")
                OutlinedButton(onClick={},enabled=false,modifier=Modifier.fillMaxWidth()){Text("Удалить ошибки")}
                OutlinedButton(onClick={},enabled=false,modifier=Modifier.fillMaxWidth()){Text("Параметры")}
            }
        },confirmButton={Button(enabled=enabled,onClick={
            selected=null
            val profile=profiles.firstOrNull{it.name==id}
            if(profile!=null)onAddress(profile) else if(scania && id.startsWith("S6_"))onScania(id.removePrefix("S6_"))
        }){Text(if(profiles.firstOrNull{it.name==id}?.canReadList==false)"Проверить связь" else "Читать ошибки")}},
            dismissButton={TextButton(onClick={selected=null}){Text("Отмена")}})
    }
}


/** Catalog availability is an offer, not consent or proof of ECU response.
 * Unbound models stay visible but inactive in the explicit reading branches.
 * The existing technical/manual route setup remains separate. */
internal enum class MiniNetworkCoverage(val label:String){
    BOUND("Подключение по профилю"),
    CONFIRM("Уточнить комплектацию и кабель"),
    UNBOUND("Подключение не определено")
}
internal object MiniNetworkCoverageIndex {
    fun status(make:String,model:String,year:Int):MiniNetworkCoverage{
        val vehicle=MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,year,null)
            ?: return MiniNetworkCoverage.UNBOUND
        if(MiniReadModels.routes(vehicle).isNotEmpty())return MiniNetworkCoverage.BOUND
        if(MiniAdditionalJ1939.requiresConfirmedDirect(vehicle) || MiniIncompleteProfiles.alternative(vehicle)!=null || MiniFirstRead.hasVariant(vehicle) ||
            MiniDocumentedRoute.offer(vehicle)!=null || MiniNinePinRead.offer(vehicle,false)!=null ||
            MiniNinePinRead.canSpecifyBus(vehicle,false) || MiniAutocomMatrix.dual(vehicle)!=null)
            return MiniNetworkCoverage.CONFIRM
        return MiniNetworkCoverage.UNBOUND
    }

    // Only the makes represented by the existing documented route families
    // are eligible; generic manual-line selection never establishes a binding.
    private val eligibleMakes=setOf("Volvo","Renault Trucks","Mack","КамАЗ","MAN","Freightliner",
        "Kenworth","Peterbilt","International","Shacman","ГАЗ","Isuzu","Урал","FAW","SITRAK")
    private val known by lazy {
        TruckCatalog.candidates.filter{it.maker in eligibleMakes}.associate{make->
            make.maker to make.families.filter{model->
                MiniReadModels.years(make.maker,model).any{year->
                    status(make.maker,model,year)!=MiniNetworkCoverage.UNBOUND
                }
            }.toSet()
        }
    }
    fun hasMake(make:String)=known[make].orEmpty().isNotEmpty()
    fun hasModel(make:String,model:String)=model in known[make].orEmpty()
}
internal fun miniCatalogMakeAvailable(branch:MiniReadBranch,make:TruckCandidate)=when(branch){
    MiniReadBranch.AUTO -> true
    MiniReadBranch.OEM -> MiniOemCoverageIndex.hasMake(make.maker)
    MiniReadBranch.NETWORK -> MiniNetworkCoverageIndex.hasMake(make.maker)
}
internal fun miniCatalogModelAvailable(branch:MiniReadBranch,make:String,model:String)=when(branch){
    MiniReadBranch.AUTO -> true
    MiniReadBranch.OEM -> MiniOemCoverageIndex.hasModel(make,model)
    MiniReadBranch.NETWORK -> MiniNetworkCoverageIndex.hasModel(make,model)
}
internal fun miniCatalogYearAvailable(branch:MiniReadBranch,make:String,model:String,year:Int)=when(branch){
    MiniReadBranch.AUTO -> year in TruckReadChoice.years
    MiniReadBranch.OEM -> MiniOemCoverageIndex.status(make,model,year).usable
    MiniReadBranch.NETWORK -> MiniNetworkCoverageIndex.status(make,model,year)!=MiniNetworkCoverage.UNBOUND
}
