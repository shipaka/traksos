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
    networkSystem?.let{return if(it==TruckSystem.UNKNOWN)"Неопознанные блоки" else it.title}
    val profile=AddressedFaultProfile.values().firstOrNull{it.name==id}
    if(profile!=null)return if(profile.catalogSystem==TruckSystem.UNKNOWN)"Прочие блоки" else profile.catalogSystem.title
    if(id.startsWith("S6_") && !title.startsWith("ЭБУ ")){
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
    return "Неопознанные блоки"
}
internal fun miniReadGroups(rows:List<MiniScanBlock>):Map<String,List<MiniScanBlock>> =
    rows.groupBy{it.readGroup()}
