package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

/** Navigation only. A page is not a read route or permission. */
internal enum class MiniGuidedPage { MODE, CHOICE, CATALOG, REVIEW, MORE, BLOCKS, DETAILS, TRAILER, RESULT }
internal fun miniGuidedModes()=listOf(MiniReadBranch.OEM,MiniReadBranch.NETWORK)
internal fun miniGuidedDirectEntry(from:MiniMobileTab,to:MiniMobileTab,step:MiniMobileStep,advanced:Boolean)=
    from!=to && to==MiniMobileTab.DIAGNOSTICS && step==MiniMobileStep.ADAPTER && !advanced
internal fun miniGuidedModeTitle(branch:MiniReadBranch)=when(branch){
    MiniReadBranch.OEM->"Фирменная диагностика"
    MiniReadBranch.NETWORK->"Универсальная SAE J1939"
    else->""
}
internal fun miniGuidedPrevious(page:MiniGuidedPage,kind:VehicleKind)=when(page){
    MiniGuidedPage.MODE->null
    MiniGuidedPage.CHOICE->MiniGuidedPage.MODE
    MiniGuidedPage.CATALOG,MiniGuidedPage.TRAILER->MiniGuidedPage.CHOICE
    MiniGuidedPage.REVIEW->MiniGuidedPage.CATALOG
    MiniGuidedPage.MORE,MiniGuidedPage.RESULT->MiniGuidedPage.REVIEW
    MiniGuidedPage.BLOCKS->MiniGuidedPage.MORE
    MiniGuidedPage.DETAILS->if(kind==VehicleKind.TRAILER)MiniGuidedPage.TRAILER else MiniGuidedPage.MORE
}
internal fun miniGuidedReadAllowed(branch:MiniReadBranch,vehicle:MiniSelectedRead?):Boolean=
    vehicle!=null && when(branch){
        MiniReadBranch.OEM->MiniOemCoverageIndex.status(vehicle.make,vehicle.model,vehicle.year).canReadAll
        MiniReadBranch.NETWORK->MiniNetworkCoverageIndex.status(vehicle.make,vehicle.model,vehicle.year)!=MiniNetworkCoverage.UNBOUND
        MiniReadBranch.AUTO->false
    }

/** A foreground, one-use continuation after the user confirmed safety.
 * Not saved across Activity recreation, not a route or cable permission.
 * An explicitly picked adapter can replace an earlier pinned address.
 */
internal data class MiniGuidedReadTicket(val vehicle:MiniSelectedRead,val branch:MiniReadBranch,
    val alias:String,val confirmedAtMs:Long,private val pinnedAddress:String?=null){
    @Volatile private var consumed=false
    @Synchronized fun consume():Boolean {
        if(consumed)return false
        consumed=true
        return true
    }
    fun validScope(current:MiniSelectedRead?,mode:MiniReadBranch,currentAlias:String,now:Long)=
        !consumed && vehicle==current && branch==mode && alias==currentAlias.trim() &&
        now-confirmedAtMs in 0L..180_000L && miniGuidedReadAllowed(mode,current)
    fun accepts(address:String?)=validAddress(address) && (pinnedAddress==null || pinnedAddress==address)
    fun explicitAdapter(address:String?)=address?.takeIf{validAddress(it)}?.let{copy(pinnedAddress=it)}
    companion object{
        private fun validAddress(value:String?)=value!=null &&
            value.matches(Regex("[0-9A-Fa-f]{2}(:[0-9A-Fa-f]{2}){5}")) &&
            value!="00:00:00:00:00:00" && value!="02:00:00:00:00:00"
    }
}
internal enum class MiniGuidedReadContinuation { WAIT, RETURN_TO_REVIEW, READ_ONCE, CANCEL }
internal fun miniGuidedContinuation(ticket:MiniGuidedReadTicket,current:MiniSelectedRead?,mode:MiniReadBranch,
    alias:String,now:Long,foreground:Boolean,externalPrompt:Boolean,tab:MiniMobileTab,
    step:MiniMobileStep,page:MiniGuidedPage,advanced:Boolean,adapterReady:Boolean,address:String?,
    busy:Boolean):MiniGuidedReadContinuation{
    if(!ticket.validScope(current,mode,alias,now) || tab!=MiniMobileTab.DIAGNOSTICS ||
        page!=MiniGuidedPage.REVIEW || advanced || step !in listOf(MiniMobileStep.ADAPTER,MiniMobileStep.VEHICLE))
        return MiniGuidedReadContinuation.CANCEL
    if(!foreground)return if(externalPrompt)MiniGuidedReadContinuation.WAIT else MiniGuidedReadContinuation.CANCEL
    if(externalPrompt || busy)return MiniGuidedReadContinuation.WAIT
    if(!adapterReady || !ticket.accepts(address))return if(step==MiniMobileStep.ADAPTER)
        MiniGuidedReadContinuation.WAIT else MiniGuidedReadContinuation.CANCEL
    return if(step==MiniMobileStep.ADAPTER)MiniGuidedReadContinuation.RETURN_TO_REVIEW else MiniGuidedReadContinuation.READ_ONCE
}
internal enum class MiniGuidedConnectAction { TYPE, PERMISSION, PAIR, PICK, WAIT }
internal fun miniGuidedConnectAction(autocom:Boolean,permitted:Boolean,health:MiniBluetoothHealth,
    havePaired:Boolean,ready:Boolean)=when{
    !autocom->MiniGuidedConnectAction.TYPE
    !permitted->MiniGuidedConnectAction.PERMISSION
    health==MiniBluetoothHealth.OFF || !havePaired&&!ready->MiniGuidedConnectAction.PAIR
    ready->MiniGuidedConnectAction.WAIT
    else->MiniGuidedConnectAction.PICK
}
internal fun miniGuidedYears(rows:List<MiniSeriesYear>)=rows.sortedByDescending{it.available}

/** Result presentation, not a read permission. A live-session token is
 * assigned only when an actual selected J1939 attempt allocates its snapshot
 * buffer. A blocked/new attempt has no token, so old samples cannot appear
 * as current merely because make/model/year and branch match. */
internal fun miniSelectedAttemptBranch(mode:String,fallback:MiniReadBranch)=when(mode){
    "j1939pilot"->MiniReadBranch.NETWORK
    "scaniaS6","mp3snapshot"->MiniReadBranch.OEM
    else->fallback
}
internal fun miniSelectedNetworkSnapshotVisible(current:MiniSelectedRead?,live:MiniSelectedRead?,
    alias:String,liveAlias:String,currentBranch:MiniReadBranch,originBranch:MiniReadBranch,
    selectedSession:Long?,liveSession:Long,generic:Boolean,hasData:Boolean,exactScope:Boolean):Boolean=
    current!=null && live!=null &&
        (if(exactScope)current==live else current.make==live.make&&current.model==live.model&&current.year==live.year) &&
        alias.trim()==liveAlias && currentBranch!=MiniReadBranch.OEM && originBranch==MiniReadBranch.NETWORK &&
        selectedSession!=null && selectedSession==liveSession && liveSession>0L && !generic && hasData

@Composable
internal fun MiniGuidedChoiceRow(title:String,enabled:Boolean=true,selected:Boolean=false,onClick:()->Unit){
    OutlinedCard(onClick=onClick,enabled=enabled,modifier=Modifier.fillMaxWidth()){
        Row(Modifier.fillMaxWidth().heightIn(min=56.dp).padding(horizontal=16.dp,vertical=10.dp),
            verticalAlignment=Alignment.CenterVertically){
            Column(Modifier.weight(1f)){
                Text(title,style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Medium)
                if(!enabled)Text("Пока недоступно",style=MaterialTheme.typography.bodySmall)
            }
            Text(if(selected)"✓" else if(enabled)"›" else "—")
        }
    }
}

@Composable
internal fun MiniGuidedModesDialog(enabled:Boolean,close:()->Unit,choose:(MiniReadBranch)->Unit){
    MiniFullscreenDialog("Диагностика",close,canClose=enabled){
        Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(20.dp),
            verticalArrangement=Arrangement.spacedBy(14.dp)){
            for(branch in miniGuidedModes())MiniGuidedChoiceRow(miniGuidedModeTitle(branch),enabled){choose(branch)}
        }
    }
}

@Composable
internal fun MiniGuidedBranchDialog(branch:MiniReadBranch,enabled:Boolean,close:()->Unit,
    truck:()->Unit,trailer:()->Unit,generic:()->Unit){
    MiniFullscreenDialog(miniGuidedModeTitle(branch),close,canClose=enabled){
        Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(20.dp),
            verticalArrangement=Arrangement.spacedBy(12.dp)){
            if(branch==MiniReadBranch.OEM){
                MiniGuidedChoiceRow("Грузовик",enabled,onClick=truck)
                MiniGuidedChoiceRow("Прицеп / полуприцеп",enabled,onClick=trailer)
            }else if(branch==MiniReadBranch.NETWORK){
                MiniGuidedChoiceRow("По марке и модели",enabled,onClick=truck)
                MiniGuidedChoiceRow("Без марки и модели",enabled,onClick=generic)
            }
        }
    }
}

@Composable
internal fun MiniGuidedReviewDialog(vehicle:MiniSelectedRead,branch:MiniReadBranch,enabled:Boolean,
    readAllowed:Boolean,linkReady:Boolean,message:String,close:()->Unit,read:()->Unit,more:()->Unit){
    // One-use confirmation keyed to exact vehicle, mode and current admission.
    // The existing resolver rechecks its own guards again in the callback.
    var confirm by remember(vehicle,branch,enabled,readAllowed,linkReady){mutableStateOf(false)}
    MiniFullscreenDialog("Проверка машины",close,canClose=enabled){
        Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(20.dp),
            verticalArrangement=Arrangement.spacedBy(12.dp)){
            OutlinedCard(Modifier.fillMaxWidth()){
                Column(Modifier.fillMaxWidth().padding(16.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                    Text(vehicle.label,style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.SemiBold)
                    Text(miniGuidedModeTitle(branch),style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            Button(onClick={confirm=true},enabled=enabled&&readAllowed,modifier=Modifier.fillMaxWidth().heightIn(min=56.dp)){
                Text("Читать машину",style=MaterialTheme.typography.titleMedium)
            }
            if(!readAllowed)Text("Общее чтение пока недоступно.",style=MaterialTheme.typography.bodySmall)
            if(message.isNotBlank())Text(message,style=MaterialTheme.typography.bodySmall)
            TextButton(onClick=more,enabled=enabled){Text("Дополнительно",color=MaterialTheme.colorScheme.onSurfaceVariant)}
        }
    }
    if(confirm && enabled && readAllowed)AlertDialog(onDismissRequest={confirm=false},
        title={Text("Перед чтением")},
        text={Text(miniReadSafety)},
        confirmButton={Button(onClick={if(confirm&&enabled&&readAllowed){confirm=false;read()}}){Text("Начать чтение")}},
        dismissButton={TextButton(onClick={confirm=false}){Text("Отмена")}})
}

@Composable
internal fun MiniGuidedMoreDialog(branch:MiniReadBranch,enabled:Boolean,hasResult:Boolean,close:()->Unit,
    blocks:()->Unit,details:()->Unit,result:()->Unit){
    MiniScrollableDialog("Дополнительно",close,canClose=enabled,showConnection=false){
        if(branch==MiniReadBranch.OEM)MiniGuidedChoiceRow("Отдельные блоки",enabled,onClick=blocks)
        if(hasResult)MiniGuidedChoiceRow("Последний результат",enabled,onClick=result)
        MiniGuidedChoiceRow("Настройки подключения",enabled,onClick=details)
    }
}

@Composable
internal fun MiniGuidedConnectDialog(vehicle:MiniSelectedRead,action:MiniGuidedConnectAction,
    close:()->Unit,permission:()->Unit,pair:()->Unit,pick:()->Unit,type:()->Unit){
    MiniScrollableDialog("Подключение адаптера",close,showConnection=false){
        Text(vehicle.label,style=MaterialTheme.typography.titleSmall)
        val label=when(action){
            MiniGuidedConnectAction.TYPE->"Выбрать адаптер"
            MiniGuidedConnectAction.PERMISSION->"Разрешить Bluetooth"
            MiniGuidedConnectAction.PAIR->"Открыть Bluetooth"
            MiniGuidedConnectAction.PICK->"Выбрать адаптер"
            MiniGuidedConnectAction.WAIT->""
        }
        if(action==MiniGuidedConnectAction.WAIT){Text("Подключаемся…");LinearProgressIndicator(Modifier.fillMaxWidth())}
        else {
            if(action==MiniGuidedConnectAction.PAIR)Text("Включите Bluetooth и выполните сопряжение.",style=MaterialTheme.typography.bodyMedium)
            Button(onClick=when(action){
                MiniGuidedConnectAction.TYPE->type
                MiniGuidedConnectAction.PERMISSION->permission
                MiniGuidedConnectAction.PAIR->pair
                MiniGuidedConnectAction.PICK->pick
                MiniGuidedConnectAction.WAIT->({})
            },modifier=Modifier.fillMaxWidth().heightIn(min=56.dp)){Text(label)}
        }
    }
}

@Composable
internal fun MiniGuidedBlocksDialog(vehicle:MiniSelectedRead,enabled:Boolean,close:()->Unit,
    onAddress:(AddressedFaultProfile)->Unit,onScania:(String)->Unit){
    MiniScrollableDialog("Блоки машины",close,canClose=true,showConnection=false){
        Text(vehicle.label,style=MaterialTheme.typography.titleSmall)
        MiniOemBlockCards(vehicle,enabled,onAddress,onScania,inlineIndex=false)
    }
}

internal enum class MiniGuidedTrailerAction(val mode:String,val info:Boolean,val title:String){
    KNORR_READ("knorrTebs",false,"Knorr TEBS · читать ошибки"),
    KNORR_ID("knorrTebs",true,"Knorr TEBS · идентификатор"),
    WABCO_LINK("wabcoTebs",false,"WABCO TEBS E · проверить связь");
    val confirmTitle get()=if(info)"Прочитать идентификатор" else if(mode=="wabcoTebs")"Проверить связь" else "Читать прицеп"
}
@Composable
internal fun MiniGuidedTrailerDialog(available:Boolean,scanReady:Boolean,adapterKey:String?,
    busy:Boolean,status:String,report:String,close:()->Unit,details:()->Unit,connect:()->Unit,
    blocked:(String)->Unit,read:(MiniGuidedTrailerAction)->Unit,cancel:()->Unit){
    var pending by remember(available,scanReady,adapterKey){mutableStateOf<MiniGuidedTrailerAction?>(null)}
    MiniScrollableDialog("Прицеп / полуприцеп",close,canClose=!busy,showConnection=false){
        for(action in MiniGuidedTrailerAction.entries)MiniGuidedChoiceRow(action.title,available){
            if(scanReady)pending=action else blocked(action.mode)
        }
        if(busy){Text(status);LinearProgressIndicator(Modifier.fillMaxWidth());OutlinedButton(onClick=cancel){Text("Остановить чтение")}}
        if(!busy && report.isNotBlank())WorkshopReport(report)
        if(!scanReady)TextButton(onClick=connect,enabled=available){Text("Подключить адаптер")}
        TextButton(onClick=details,enabled=available){Text("Дополнительно")}
    }
    pending?.let{action->
        if(available && scanReady)AlertDialog(onDismissRequest={pending=null},title={Text(action.title)},
            text={Text("Подтвердите выбранный блок и совместимый адаптер ISO 7638 для ISO 11992. "+
                (if(action.info)"Только идентификатор, без запроса ошибок. " else if(action.mode=="wabcoTebs")"Только связь и запись ответа в журнал. Ошибки не считываются. " else "Только чтение. ")+miniReadSafety)},
            confirmButton={Button(onClick={if(pending==action&&available&&scanReady){pending=null;read(action)}}){Text(action.confirmTitle)}},
            dismissButton={TextButton(onClick={pending=null}){Text("Отмена")}})
    }
}
@Composable
internal fun MiniGuidedResultDialog(vehicle:MiniSelectedRead,busy:Boolean,status:String,report:String,
    close:()->Unit,cancel:()->Unit,parameters:@Composable ()->Unit){
    MiniScrollableDialog("Результат чтения",close,canClose=!busy,showConnection=false){
        Text(vehicle.label,style=MaterialTheme.typography.titleSmall)
        if(busy){Text(status);LinearProgressIndicator(Modifier.fillMaxWidth());OutlinedButton(onClick=cancel){Text("Остановить чтение")}}
        else if(report.isNotBlank()){Text("Последняя попытка · не активное соединение",style=MaterialTheme.typography.bodySmall);WorkshopReport(report)}
        else Text("Данные ЭБУ пока не получены.")
        parameters()
    }
}

/** One composable dispatches pages outside the already large diagnostic host.
 * No callback is invoked from composition: user action is required. */
@Composable
internal fun MiniGuidedClientFlow(page:MiniGuidedPage,branch:MiniReadBranch,vehicle:MiniSelectedRead?,
    resume:Boolean,enabled:Boolean,linkReady:Boolean,hasResult:Boolean,blockReady:Boolean,readMessage:String,
    trailerBusy:Boolean,trailerStatus:String,trailerReport:String,adapterKey:String?,
    resultBusy:Boolean,resultStatus:String,resultReport:String,
    close:()->Unit,back:()->Unit,mode:(MiniReadBranch)->Unit,truck:()->Unit,trailer:()->Unit,
    generic:()->Unit,select:(MiniSelectedRead)->Unit,read:()->Unit,connect:()->Unit,more:()->Unit,blocks:()->Unit,details:()->Unit,result:()->Unit,
    onAddress:(AddressedFaultProfile)->Unit,onScania:(String)->Unit,blockedTrailer:(String)->Unit,
    readTrailer:(MiniGuidedTrailerAction)->Unit,cancel:()->Unit,parameters:@Composable ()->Unit){
    when(page){
        MiniGuidedPage.MODE->MiniGuidedModesDialog(enabled,close,mode)
        MiniGuidedPage.CHOICE->MiniGuidedBranchDialog(branch,enabled,back,truck,trailer,generic)
        MiniGuidedPage.CATALOG->MiniReadCatalog(branch,back,guided=true,initial=vehicle.takeIf{resume},select=select)
        MiniGuidedPage.REVIEW->if(vehicle!=null)MiniGuidedReviewDialog(vehicle,branch,enabled,
            miniGuidedReadAllowed(branch,vehicle),linkReady,readMessage,back,read,more)
            else MiniGuidedModesDialog(enabled,close,mode)
        MiniGuidedPage.MORE->MiniGuidedMoreDialog(branch,enabled,hasResult,back,blocks,details,result)
        MiniGuidedPage.BLOCKS->if(vehicle!=null&&branch==MiniReadBranch.OEM)
            MiniGuidedBlocksDialog(vehicle,blockReady,back,onAddress,onScania)
        MiniGuidedPage.TRAILER->MiniGuidedTrailerDialog(enabled,linkReady,adapterKey,trailerBusy,trailerStatus,trailerReport,
            back,details,connect,blockedTrailer,readTrailer,cancel)
        MiniGuidedPage.RESULT->if(vehicle!=null)MiniGuidedResultDialog(vehicle,resultBusy,resultStatus,resultReport,back,cancel,parameters)
        MiniGuidedPage.DETAILS->Unit
    }
}
