package ru.traksos.minidiagnostic

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.drawscope.Stroke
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

/** Decorative line illustrations are procedural, not vehicle pictures or state indicators. */
private enum class GuidedGlyph { OEM, NETWORK }

@Composable
private fun GuidedModeGlyph(glyph:GuidedGlyph,enabled:Boolean){
    val scheme=MaterialTheme.colorScheme
    val ink=if(enabled)scheme.primary else scheme.onSurfaceVariant.copy(alpha=.55f)
    val shape=RoundedCornerShape(13.dp)
    Canvas(Modifier.size(46.dp)
        .background(Brush.linearGradient(listOf(ink.copy(alpha=.15f),ink.copy(alpha=.035f))),shape)
        .padding(9.dp)){
        val w=size.width
        val h=size.height
        val stroke=1.8.dp.toPx()
        fun line(x0:Float,y0:Float,x1:Float,y1:Float)=drawLine(ink,
            Offset(w*x0,h*y0),Offset(w*x1,h*y1),stroke,StrokeCap.Round)
        when(glyph){
            GuidedGlyph.OEM->{
                drawRoundRect(ink,Offset(w*.25f,h*.25f),Size(w*.5f,h*.5f),
                    CornerRadius(w*.09f),style=Stroke(stroke))
                for(p in listOf(.34f,.5f,.66f)){
                    line(p,.10f,p,.25f);line(p,.75f,p,.90f)
                    line(.10f,p,.25f,p);line(.75f,p,.90f,p)
                }
                drawRoundRect(ink,Offset(w*.40f,h*.40f),Size(w*.20f,h*.20f),
                    CornerRadius(w*.035f),style=Stroke(stroke))
            }
            GuidedGlyph.NETWORK->{
                val radius=w*.105f
                val points=listOf(Offset(w*.5f,h*.16f),Offset(w*.18f,h*.66f),
                    Offset(w*.82f,h*.66f),Offset(w*.5f,h*.85f))
                line(.5f,.28f,.22f,.55f);line(.5f,.28f,.78f,.55f)
                line(.29f,.66f,.71f,.66f);line(.26f,.72f,.42f,.80f);line(.74f,.72f,.58f,.80f)
                points.forEach{drawCircle(ink,radius,it,style=Stroke(stroke))}
            }
        }
    }
}

/** Very low contrast ambient illumination; no animation, image, or extra semantics. */
private fun Modifier.guidedAmbient(accent:Color)=drawBehind {
    if(size.width>0f)drawRect(Brush.radialGradient(
        colors=listOf(accent.copy(alpha=.085f),Color.Transparent),
        center=Offset(size.width*.85f,size.height*.08f),radius=size.width*1.1f))
}

@Composable
private fun GuidedStyledRow(title:String,enabled:Boolean,selected:Boolean=false,glyph:GuidedGlyph?=null,
    onClick:()->Unit){
    val scheme=MaterialTheme.colorScheme
    val expanded=glyph!=null
    val shape=RoundedCornerShape(if(expanded)18.dp else 12.dp)
    val lead=when{
        !enabled->scheme.surfaceVariant.copy(alpha=.5f).compositeOver(scheme.surface)
        selected||expanded->scheme.primary.copy(alpha=if(selected).13f else .08f).compositeOver(scheme.surfaceVariant)
        else->scheme.surfaceVariant
    }
    val tail=scheme.surface.copy(alpha=if(expanded).6f else .24f).compositeOver(lead)
    val border=when{
        !enabled->scheme.outlineVariant.copy(alpha=.32f)
        selected->scheme.primary.copy(alpha=.85f)
        expanded->scheme.primary.copy(alpha=.34f)
        else->scheme.outlineVariant.copy(alpha=.82f)
    }
    Surface(onClick=onClick,enabled=enabled,shape=shape,color=Color.Transparent,
        contentColor=scheme.onSurface,border=BorderStroke(1.dp,border),modifier=Modifier.fillMaxWidth()){
        Row(Modifier.fillMaxWidth().background(Brush.horizontalGradient(listOf(lead,tail)),shape)
            .heightIn(min=if(expanded)84.dp else 56.dp)
            .padding(horizontal=14.dp,vertical=if(expanded)15.dp else 10.dp),
            verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)){
            if(glyph!=null)GuidedModeGlyph(glyph,enabled)
            Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(2.dp)){
                Text(title,style=MaterialTheme.typography.titleMedium,
                    fontWeight=if(expanded||selected)FontWeight.SemiBold else FontWeight.Medium,
                    color=if(enabled)scheme.onSurface else scheme.onSurfaceVariant.copy(alpha=.75f))
                if(!enabled)Text("Пока недоступно",style=MaterialTheme.typography.bodySmall,
                    color=scheme.onSurfaceVariant)
            }
            Text(if(selected)"✓" else if(enabled)"›" else "—",
                style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Medium,
                color=if(enabled)scheme.primary else scheme.onSurfaceVariant.copy(alpha=.6f))
        }
    }
}

@Composable
internal fun MiniGuidedChoiceRow(title:String,enabled:Boolean=true,selected:Boolean=false,onClick:()->Unit){
    GuidedStyledRow(title,enabled,selected,onClick=onClick)
}

@Composable
internal fun MiniGuidedModesDialog(enabled:Boolean,close:()->Unit,choose:(MiniReadBranch)->Unit){
    MiniFullscreenDialog("Диагностика",close,canClose=enabled){
        Column(Modifier.weight(1f).fillMaxWidth().guidedAmbient(MaterialTheme.colorScheme.primary)
            .verticalScroll(rememberScrollState()).padding(horizontal=16.dp,vertical=20.dp),
            verticalArrangement=Arrangement.spacedBy(12.dp)){
            for(branch in miniGuidedModes())GuidedStyledRow(miniGuidedModeTitle(branch),enabled,
                glyph=if(branch==MiniReadBranch.OEM)GuidedGlyph.OEM else GuidedGlyph.NETWORK){choose(branch)}
        }
    }
}

@Composable
internal fun MiniGuidedBranchDialog(branch:MiniReadBranch,enabled:Boolean,close:()->Unit,
    truck:()->Unit,trailer:()->Unit,generic:()->Unit){
    MiniFullscreenDialog(miniGuidedModeTitle(branch),close,canClose=enabled){
        Column(Modifier.weight(1f).fillMaxWidth().guidedAmbient(MaterialTheme.colorScheme.primary)
            .verticalScroll(rememberScrollState()).padding(horizontal=16.dp,vertical=20.dp),
            verticalArrangement=Arrangement.spacedBy(10.dp)){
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
        val scheme=MaterialTheme.colorScheme
        val cardShape=RoundedCornerShape(18.dp)
        Column(Modifier.weight(1f).fillMaxWidth().guidedAmbient(scheme.primary)
            .verticalScroll(rememberScrollState()).padding(horizontal=16.dp,vertical=20.dp),
            verticalArrangement=Arrangement.spacedBy(12.dp)){
            Surface(shape=cardShape,color=Color.Transparent,border=BorderStroke(1.dp,scheme.outlineVariant),
                modifier=Modifier.fillMaxWidth()){
                Column(Modifier.fillMaxWidth().background(Brush.horizontalGradient(listOf(
                    scheme.primary.copy(alpha=.075f).compositeOver(scheme.surfaceVariant),scheme.surfaceVariant)),cardShape)
                    .padding(18.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
                    Box(Modifier.width(34.dp).height(3.dp).background(scheme.primary,RoundedCornerShape(2.dp)))
                    Text(vehicle.label,style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.SemiBold)
                    Text(miniGuidedModeTitle(branch),style=MaterialTheme.typography.bodyMedium,color=scheme.onSurfaceVariant)
                }
            }
            Button(onClick={confirm=true},enabled=enabled&&readAllowed,shape=RoundedCornerShape(14.dp),
                modifier=Modifier.fillMaxWidth().heightIn(min=56.dp),contentPadding=PaddingValues(horizontal=18.dp,vertical=12.dp)){
                Text("Читать машину",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.SemiBold)
            }
            if(!readAllowed)Text("Общее чтение пока недоступно.",style=MaterialTheme.typography.bodySmall)
            if(message.isNotBlank())Text(message,style=MaterialTheme.typography.bodySmall)
            TextButton(onClick=more,enabled=enabled,modifier=Modifier.align(Alignment.CenterHorizontally)
                .heightIn(min=48.dp)){Text("Дополнительно",color=scheme.onSurfaceVariant)}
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
