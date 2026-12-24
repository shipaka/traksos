package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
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
internal fun MiniReadBranchPicker(branch:MiniReadBranch,enabled:Boolean,onSelect:(MiniReadBranch)->Unit){
    Text("Способ диагностики",style=MaterialTheme.typography.titleMedium)
    MiniReadBranch.entries.forEach{option->
        if(option==branch)FilledTonalButton(onClick={onSelect(option)},enabled=enabled,
            modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("✓ "+option.title)}
        else OutlinedButton(onClick={onSelect(option)},enabled=enabled,
            modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(option.title)}
    }
    Text(branch.detail,style=MaterialTheme.typography.bodySmall)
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
