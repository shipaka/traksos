package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.Alignment
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

/** The UI preference cannot authorize a physical route. Keep the existing
 * route resolver and reject a plan that would silently switch reading modes. */
internal enum class MiniReadBranch(val title:String,val detail:String) {
    AUTO("Автоматически","Фирменный профиль или подтверждённая сеть"),
    OEM("Фирменное чтение","Ошибки доступных блоков по профилям производителя"),
    NETWORK("SAE J1939","Ошибки ответивших блоков на подтверждённых сетях");

    fun permits(plan:MiniAutoRead):Boolean=when(plan){
        is MiniAutoRead.Blocked -> true
        is MiniAutoRead.Network -> this!=OEM
        is MiniAutoRead.Direct,is MiniAutoRead.Link -> this!=NETWORK
    }

    fun resolve(vehicle:MiniSelectedRead,target:AddressedFaultProfile?,confirmed:List<CdpJ1939Route>,
                preferred:CdpJ1939Route?,checkOnly:Boolean):MiniAutoRead{
        // Screen history is not proof for the one-shot service dialog. The
        // generic planner below accepts independently verified transports.
        if(target==null && !checkOnly && MiniServiceEvidence.find(vehicle)!=null)
            return MiniAutoRead.Blocked("NO_VERIFIED_ROUTE")
        // If both independent routes exist, an explicit network selection
        // wins over the automatic resolver\'s default addressed priority.
        if(this==NETWORK && target==null && !checkOnly && vehicle.system==null && confirmed.isNotEmpty()){
            return MiniAutoRead.networkPlan(vehicle,confirmed,preferred)
        }
        val plan=MiniAutoRead.resolve(vehicle,target,confirmed,preferred,checkOnly)
        return if(permits(plan))plan else MiniAutoRead.Blocked("READ_MODE_MISMATCH")
    }
}

/** Presentation only; each independent reading mode remains one explicit action. */
internal fun miniReadBranchRows(columns:Int):List<List<MiniReadBranch>> =
    if(columns<2)MiniReadBranch.entries.map{listOf(it)}
    else listOf(listOf(MiniReadBranch.AUTO),listOf(MiniReadBranch.OEM,MiniReadBranch.NETWORK))

@Composable
private fun MiniReadBranchButton(option:MiniReadBranch,selected:Boolean,enabled:Boolean,
    modifier:Modifier,onClick:()->Unit){
    val padding=PaddingValues(horizontal=10.dp,vertical=8.dp)
    if(selected)FilledTonalButton(onClick=onClick,enabled=enabled,modifier=modifier.heightIn(min=48.dp),
        contentPadding=padding){Text("✓ "+option.title,textAlign=androidx.compose.ui.text.style.TextAlign.Center)}
    else OutlinedButton(onClick=onClick,enabled=enabled,modifier=modifier.heightIn(min=48.dp),
        contentPadding=padding){Text(option.title,textAlign=androidx.compose.ui.text.style.TextAlign.Center)}
}

@Composable
internal fun MiniReadBranchPicker(branch:MiniReadBranch,enabled:Boolean,onGeneric:(()->Unit)?=null,onSelect:(MiniReadBranch)->Unit){
    Column(Modifier.fillMaxWidth(),verticalArrangement=Arrangement.spacedBy(4.dp)){
        Text("Способ диагностики",style=MaterialTheme.typography.titleMedium)
        miniReadBranchRows(miniAdaptiveColumns()).forEach{options->
            Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                options.forEach{option->
                    MiniReadBranchButton(option,option==branch,enabled,Modifier.weight(1f).fillMaxHeight()){
                        onSelect(option)
                    }
                }
            }
        }
        Text(branch.detail,style=MaterialTheme.typography.bodySmall)
        onGeneric?.let{open->
            // No-vehicle network entry is visually secondary and distinct from
            // the SAE vehicle catalog; the callback and safety gate are unchanged.
            OutlinedButton(onClick=open,enabled=enabled,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp),
                contentPadding=PaddingValues(horizontal=10.dp,vertical=8.dp)){
                Text(MiniGenericJ1939.title,textAlign=androidx.compose.ui.text.style.TextAlign.Center)
            }
            Text("Поиск ответивших блоков на явно подтверждённых линиях, без выбора машины.",
                style=MaterialTheme.typography.bodySmall)
        }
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
            "19" -> "Климат"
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

/** Browse independently of the current vehicle; exact model/year selection
 * commits metadata only, never begins a diagnostic session. */
@Composable
internal fun MiniReadCatalog(branch:MiniReadBranch,close:()->Unit,onGeneric:(()->Unit)?=null,
    guided:Boolean=false,initial:MiniSelectedRead?=null,select:(MiniSelectedRead)->Unit){
    var showSpecialEquipment by rememberSaveable(branch){mutableStateOf(false)}
    var make by rememberSaveable(branch){mutableStateOf<String?>(initial?.make)}
    var resume by rememberSaveable(branch){mutableStateOf(initial!=null)}
    val maker=MiniTruckPicker.candidates.firstOrNull{it.maker==make}
    var query by remember{mutableStateOf("")}
    var limit by remember(query){mutableIntStateOf(32)}
    if(maker!=null){
        MiniSeriesSelectionDialog(maker,branch,
            initialModel=initial?.model?.takeIf{resume},initialYear=initial?.year?.takeIf{resume},
            guided=guided,resumeAtSelection=resume,onClose={make=null;resume=false}){model,year->
            // Commit the original catalog key, not the presentation group.
            MiniSelectedRead.truck(VehicleKind.TRUCK,maker,model,year,null)?.let(select)
        }
    }else if(guided)MiniFullscreenDialog("Выберите марку",close,showConnection=false){
        Column(Modifier.weight(1f).fillMaxWidth().padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            MiniDiagnosticGapsButton()
            OutlinedTextField(query,{query=it.take(60)},singleLine=true,modifier=Modifier.fillMaxWidth(),label={Text("Поиск марки")})
            val rows=remember(query,branch){MiniTruckPicker.candidates.filter{miniMakeTerms(it.maker).contains(query.trim(),ignoreCase=true)}
                .sortedByDescending{miniCatalogMakeAvailable(branch,it)}}
            LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(6.dp)){
                if(rows.isEmpty())item{Text("Нет совпадений")}
                items(rows,key={it.maker}){item->
                    MiniGuidedChoiceRow(item.maker,miniCatalogMakeAvailable(branch,item)){make=item.maker;resume=false}
                }
            }
        }
    }else MiniFullscreenDialog(branch.title,close,showConnection=true){
        Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),
            verticalArrangement=Arrangement.spacedBy(8.dp)){
            TextButton(onClick=close){Text("‹ Назад")}
            Text("Марка грузовика",style=MaterialTheme.typography.headlineSmall)
            if(branch!=MiniReadBranch.OEM)onGeneric?.let{open->
                OutlinedButton(onClick=open,modifier=Modifier.fillMaxWidth().heightIn(min=52.dp)){Text(MiniGenericJ1939.title)}
            }
            if(branch!=MiniReadBranch.OEM)OutlinedButton(onClick={showSpecialEquipment=true},modifier=Modifier.fillMaxWidth()){Text("Справка: спецтехника")}
            MiniDiagnosticGapsButton()
            OutlinedTextField(query,{query=it.take(60)},singleLine=true,modifier=Modifier.fillMaxWidth(),label={Text("Поиск марки")})
            val rows=MiniTruckPicker.candidates.filter{miniMakeTerms(it.maker).contains(query.trim(),ignoreCase=true)}
            val eligible=remember(rows,branch){rows.associate{it.maker to miniCatalogMakeAvailable(branch,it)}}
            val ordered=rows.sortedByDescending{eligible[it.maker]==true}
            ordered.take(limit).forEach{item->
                OutlinedCard(onClick={make=item.maker},enabled=eligible[item.maker]==true,modifier=Modifier.fillMaxWidth()){
                    Row(Modifier.fillMaxWidth().heightIn(min=52.dp).padding(horizontal=14.dp,vertical=9.dp),verticalAlignment=Alignment.CenterVertically){
                        Column(Modifier.weight(1f)){
                            Text(item.maker,fontWeight=FontWeight.SemiBold)
                            Text(if(eligible[item.maker]!=true)"Пока нет подключения" else if(branch==MiniReadBranch.NETWORK && item.maker=="Scania")"SAE · эксперимент, сверить схему" else if(branch==MiniReadBranch.NETWORK)"Подключение / пилотные профили" else "Есть профиль подключения",style=MaterialTheme.typography.bodySmall)
                        }
                        Text(if(eligible[item.maker]==true)"›" else "—")
                    }
                }
            }
            if(ordered.size>limit)OutlinedButton(onClick={limit+=32},modifier=Modifier.fillMaxWidth()){Text("Ещё марки")}
        }
    }
    if(showSpecialEquipment)MiniSpecialEquipmentDialog{showSpecialEquipment=false}
}

@Composable
internal fun MiniOemBlockCards(vehicle:MiniSelectedRead,enabled:Boolean,onAddress:(AddressedFaultProfile)->Unit,onScania:(String)->Unit,
    inlineIndex:Boolean=true,results:MiniBlockSnapshot?=null){
    val profiles=vehicle.addressedProfiles()
    val scania=MiniScaniaRead.supported(vehicle)
    var selected by remember(vehicle){mutableStateOf<String?>(null)}
    val choices=profiles.map{it.name to it.screenName}+
        (if(scania)ScaniaS6.addresses().map{("S6_"+it) to ScaniaS6.candidateTitle(it)} else emptyList())
    var blocksOpen by remember(vehicle,inlineIndex){mutableStateOf(!inlineIndex)}
    if(choices.isEmpty()){
        Text("Отдельные блоки",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
        Text("Нет подключённых профилей этой комплектации.",style=MaterialTheme.typography.bodySmall)
    }else{
        // Browsing is available offline; only the individual read controls
        // retain the original adapter/operation admission.
        if(inlineIndex)WorkshopDisclosure("Отдельные блоки · "+choices.size,blocksOpen){blocksOpen=!blocksOpen}
        if(!enabled)Text("Подключите адаптер для чтения отдельных блоков.",style=MaterialTheme.typography.bodySmall)
    }
    val states=remember(results){
        results?.let{miniBlockBoard(it.rows,it.plan,null,false,it.previous,oldIds=it.oldIds).items.associateBy{item->item.id}}
    }
    if(blocksOpen)for((id,title) in choices){
        OutlinedCard(onClick={selected=id},enabled=enabled,modifier=Modifier.fillMaxWidth()){
            Column(Modifier.padding(horizontal=12.dp,vertical=8.dp)){
                val hint=miniEquipment(id)
                val category=when(hint?.kind){
                    MiniEquipmentKind.CORE -> "Основной блок"
                    MiniEquipmentKind.TRANSMISSION -> "Зависит от типа КПП"
                    MiniEquipmentKind.EQUIPMENT -> "По комплектации"
                    null -> null
                }
                val describe=hint!=null && (title.startsWith("По каталогу · ") || id=="S6_1E" || id=="S6_30" || id=="S6_17")
                if(describe)Text(hint!!.name,fontWeight=FontWeight.SemiBold)
                Text(title,fontWeight=if(describe)FontWeight.Normal else FontWeight.SemiBold,
                    style=if(describe)MaterialTheme.typography.bodySmall else MaterialTheme.typography.bodyLarge)
                if(category!=null)Text(if(id.startsWith("S6_"))category else listOfNotNull(category,hint?.mark?.takeIf{it.isNotBlank()}).joinToString(" · "),
                    style=MaterialTheme.typography.labelMedium,
                    color=if(hint?.kind==MiniEquipmentKind.CORE)MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
                val profile=profiles.firstOrNull{it.name==id}
                val state=states?.get(id)
                if(state!=null)MiniBlockStatus(state)
                else Text(if(profile!=null && !profile.canReadList)"Не проверен · только связь" else "Не проверен · чтение ошибок",
                    style=MaterialTheme.typography.bodySmall)
            }
        }
    }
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
                miniEquipment(id)?.let{hint->
                    Text(listOf(hint.name,hint.mark).filter{it.isNotBlank()}.joinToString(" · "),fontWeight=FontWeight.Bold)
                    if(hint.detail.isNotBlank())Text(hint.detail)
                    when(hint.kind){
                        MiniEquipmentKind.CORE -> Text("Основной блок. Если не удастся прочитать, проверьте связь отдельно.")
                        MiniEquipmentKind.TRANSMISSION -> Text("На машине с роботом важно прочитать подходящий вариант блока КПП.")
                        MiniEquipmentKind.EQUIPMENT -> Text("Проверьте, есть ли это оборудование в вашей комплектации.")
                    }
                }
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
        // A manual service check never establishes a vehicle-side route.
        if(MiniServiceEvidence.find(vehicle)!=null)return MiniNetworkCoverage.UNBOUND
        if(vehicle.make=="Scania")return if(MiniSelectedSae.scania(vehicle))MiniNetworkCoverage.CONFIRM else MiniNetworkCoverage.UNBOUND
        if(MiniSelectedSae.requiresDocumentConfirmation(vehicle))return MiniNetworkCoverage.CONFIRM
        if(MiniReadModels.routes(vehicle).isNotEmpty())return MiniNetworkCoverage.BOUND
        if(MiniAdditionalJ1939.requiresConfirmedDirect(vehicle) || MiniIncompleteProfiles.alternative(vehicle)!=null || MiniFirstRead.hasVariant(vehicle) ||
            MiniDocumentedRoute.offer(vehicle)!=null || MiniNinePinRead.offer(vehicle,false)!=null ||
            MiniNinePinRead.canSpecifyBus(vehicle,false) || MiniAutocomMatrix.dual(vehicle)!=null)
            return MiniNetworkCoverage.CONFIRM
        return MiniNetworkCoverage.UNBOUND
    }

    // Only the makes represented by the existing documented route families
    // are eligible; generic manual-line selection never establishes a binding.
    private val eligibleMakes=setOf("МАЗ","Scania","Volvo","Renault Trucks","Mack","КамАЗ","MAN","Freightliner",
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
// A field connection can be selected even when the full-list reader is unavailable.
// Keep the full-read coverage unchanged so link checks never count as DTC support.
private fun miniFieldChoice(make:String,model:String,year:Int?=null)=
    MiniConnectionCatalog.routes.any { r ->
        val p=r.profile
        r.primary && p.make==make && model in p.models && (year==null || year==p.year)
    }

internal fun miniCatalogMakeAvailable(branch:MiniReadBranch,make:TruckCandidate)=when(branch){
    MiniReadBranch.AUTO -> true
    MiniReadBranch.OEM -> MiniOemCoverageIndex.hasMake(make.maker) || make.families.any{miniFieldChoice(make.maker,it)}
    MiniReadBranch.NETWORK -> MiniNetworkCoverageIndex.hasMake(make.maker) ||
        make.families.any { MiniServiceEvidence.row(make.maker,it)!=null }
}
internal fun miniCatalogModelAvailable(branch:MiniReadBranch,make:String,model:String)=when(branch){
    MiniReadBranch.AUTO -> true
    MiniReadBranch.OEM -> MiniOemCoverageIndex.hasModel(make,model) || miniFieldChoice(make,model)
    MiniReadBranch.NETWORK -> MiniNetworkCoverageIndex.hasModel(make,model) || MiniServiceEvidence.row(make,model)!=null
}
internal fun miniCatalogYearAvailable(branch:MiniReadBranch,make:String,model:String,year:Int)=when(branch){
    MiniReadBranch.AUTO -> year in TruckReadChoice.years
    MiniReadBranch.OEM -> MiniOemCoverageIndex.status(make,model,year).usable || miniFieldChoice(make,model,year)
    MiniReadBranch.NETWORK -> MiniNetworkCoverageIndex.status(make,model,year)!=MiniNetworkCoverage.UNBOUND ||
        MiniServiceEvidence.row(make,model)?.years?.contains(year)==true
}
