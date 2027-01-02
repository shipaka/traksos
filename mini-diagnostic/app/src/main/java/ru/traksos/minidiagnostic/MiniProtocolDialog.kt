package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp

@Composable
private fun MiniCableCheck(label:String,on:Boolean,enabled:Boolean,change:(Boolean)->Unit){
    Row(Modifier.fillMaxWidth().heightIn(min=52.dp).toggleable(on,enabled,Role.Checkbox,change),
        horizontalArrangement=Arrangement.spacedBy(12.dp),verticalAlignment=Alignment.CenterVertically){
        Checkbox(on,null,enabled=enabled)
        Text(label,style=MaterialTheme.typography.bodyMedium)
    }
}

@Composable
internal fun MiniAutoReview(plan:MiniDriverPlan,search:MiniDriverSearch,available:Boolean,
    ready:Boolean,adapterKey:String?,master:Boolean,connect:()->Unit,begin:(MiniDriverPlan,Boolean)->Unit){
    var checked by remember(plan,available,ready,adapterKey,master){mutableStateOf(false)}
    var dual by remember(plan,available,ready,adapterKey,master){mutableStateOf(false)}
    val round=remember(plan){MiniChassisLinks.find(plan.truck)?.round==true && plan.extra.isNotEmpty()}
    val extra=remember(plan,dual){MiniProtocolGuide.includeExtra(plan,dual)}
    val first=plan.primary.first()
    val linkOnly=first==MiniDriverStep.Trailer(true) ||
        first is MiniDriverStep.Field && MiniFh4Read.key(first.profile)==null && MiniConnectionCatalog.route(first.profile).diagnostic.list==null
    val caption=when{
        plan.udsGroup?.key==MiniUdsRenault.DTI8 -> "Проверим только двигатель DTi 8. Для чтения ошибок нужен ответ блока A14."
        plan.udsGroup?.key==MiniUdsRenault.D_ACM -> "Проверим только блок очистки выхлопа A174. Сначала проверим ответ блока."
        linkOnly -> "Проверим связь с блоком. Чтение ошибок для этого варианта пока недоступно."
        first is MiniDriverStep.Engine && first.profile==MiniObdVehicle.YMZ_AUTO -> "Mini проверит, какие ошибки двигателя доступны. Список зависит от ответа машины."
        first is MiniDriverStep.Engine && !extra || plan.udsGroup?.wwh==true -> "Проверим двигатель и систему снижения выбросов."
        plan.discoversNetwork -> "Проверим активные ошибки у блоков, которые ответят."
        plan.isTk4 -> "Проверим ошибки тормозной системы."
        else -> "Mini по очереди проверит доступные блоки и покажет, какие из них ответили."
    }
    Text(caption,style=MaterialTheme.typography.bodyMedium)
    if(plan.udsGroup!=null || extra && plan.selectableExtra().isNotEmpty())
        Text("Пробное чтение. Часть адресов определена по каталогу.",style=MaterialTheme.typography.bodySmall)
    Text("Подключение",style=MaterialTheme.typography.titleMedium)
    Text(remember(plan){MiniProtocolGuide.cable(plan)},style=MaterialTheme.typography.bodyMedium)
    if(plan.fieldKind!=null && first is MiniDriverStep.Engine)
        Text(MiniProtocolGuide.plain(plan.fieldKind.warning),color=MaterialTheme.colorScheme.error)
    if(round)MiniCableCheck("У меня двухканальный переходник с отдельными парами C/D → 6/14 и F/G → 3/11",dual,available){
        dual=it
        checked=false
    }
    if(extra && plan.extra.first() is MiniDriverStep.Network && !round)
        Text("Для второго этапа нужен прямой кабель с двумя независимыми парами 6/14 и 3/11. Сверьте обе пары по схеме машины.",
            style=MaterialTheme.typography.bodySmall)
    if(extra && plan.extra.first() is MiniDriverStep.Engine)
        Text("Для дополнительной проверки двигателя нужны контакты 6/14 штатной колодки и прямой кабель.",
            style=MaterialTheme.typography.bodySmall)
    if(search.notice.isNotBlank() && search.reports.isEmpty())Text(search.notice,color=MaterialTheme.colorScheme.error)
    if(!ready || adapterKey==null){
        Button(onClick={search.tap(MiniTap.CONNECT);connect()},enabled=available,modifier=Modifier.fillMaxWidth().heightIn(min=52.dp)){
            Text("Подключить адаптер")
        }
    }else{
        Text(miniReadSafety,style=MaterialTheme.typography.bodyMedium)
        val approval=if(plan.udsGroup?.key==MiniUdsRenault.DTI8)
            "Сверил двигатель DTi 8, схему X43, контакты 6/14, прямой кабель, питание и массу. Разрешаю чтение A14."
        else if(plan.udsGroup?.key==MiniUdsRenault.D_ACM)
            "По схеме машины проверил X43, контакты 6/14, прямой кабель, питание и массу. Разрешаю чтение A174."
        else "Сверил исполнение, разъём, кабель, питание и массу. Разрешаю чтение."
        MiniCableCheck(approval,checked,available){checked=it}
        Button(onClick={
            if(checked && available && !search.running && search.selected==plan && plan.permitted(false)){
                checked=false
                search.tap(MiniTap.CONFIRM)
                if(extra)search.tap(MiniTap.EXTRA)
                begin(plan,extra)
            }
        },enabled=available && checked,modifier=Modifier.fillMaxWidth().heightIn(min=56.dp)){
            Text(if(linkOnly)"Проверить связь" else if(first is MiniDriverStep.Trailer)"Читать прицеп" else "Читать машину")
        }
    }
    if(master)OutlinedButton(onClick={search.tuning=true},enabled=available,modifier=Modifier.fillMaxWidth()){
        Text("Ручной поиск")
    }
    if(plan.socket==null)MiniMark(plan,available,search)
}

@Composable
internal fun MiniProtocolPanel(plan:MiniDriverPlan,search:MiniDriverSearch,available:Boolean){
    val groups=remember(plan){plan.steps(true).groupBy(MiniProtocolGuide::info)}
    Text("Протокол и скорость",style=MaterialTheme.typography.titleMedium)
    for((link,steps) in groups){
        var expanded by remember(plan,link){mutableStateOf(false)}
        OutlinedCard(Modifier.fillMaxWidth()){
            Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                Text(link.summary,style=MaterialTheme.typography.titleSmall)
                Text(link.pins+" · "+if(steps.size==1)steps.first().title else "Адресов в плане · "+steps.size,
                    style=MaterialTheme.typography.bodyMedium)
                TextButton(onClick={expanded=!expanded}){Text(if(expanded)"Свернуть" else "Как это работает")}
                if(expanded){
                    Text(link.help,style=MaterialTheme.typography.bodyMedium)
                    if(plan.isVolvo && plan.truck!=null)Text(MiniVolvoRead.wiring(plan.truck))
                    if(steps.size==1){
                        val step=steps.first()
                        val address=when(step){
                            is MiniDriverStep.Uds -> step.target.tx+" → "+step.target.rx
                            is MiniDriverStep.Man -> "Адрес "+step.profile.address
                            is MiniDriverStep.Volvo -> Routes15.get(step.key).open
                            is MiniDriverStep.Address -> step.profile.opening
                            MiniDriverStep.Scania -> plan.block?.scaniaAddress?.let{ScaniaS6.openingForAddress(it)}
                            else -> null
                        }
                        if(address!=null)Text(address,style=MaterialTheme.typography.bodySmall)
                    }
                }
            }
        }
    }
    val rates=remember(plan){MiniDriverSockets.rateChoices(plan)}
    if(rates.isNotEmpty()){
        Text("Режим чтения · скорость J1939 в кбит/с",style=MaterialTheme.typography.bodyMedium)
        rates.chunked(if(rates.size==4)2 else 3).forEach{pair->
            Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
            pair.forEach{option->
                FilterChip(selected=option==plan,onClick={if(option!=plan && option.permitted(true)){
                    search.tap(MiniTap.ALTERNATIVE)
                    search.select(option)
                }},enabled=available,label={Text(if(option.socket?.obdOnly==true)"OBD" else option.socket?.manual?.kbps?.let{if(rates.size==4)"J1939 · $it" else it.toString()} ?: "Авто")})
            }
            }
        }
    }
}
