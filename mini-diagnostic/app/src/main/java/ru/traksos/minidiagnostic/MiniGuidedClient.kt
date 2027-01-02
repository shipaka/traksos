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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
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
        MiniReadBranch.OEM->MiniConnectionCatalog.oem(vehicle)
        MiniReadBranch.NETWORK->MiniConnectionCatalog.network(vehicle)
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
/** Unsent generic SAE configuration, never a read ticket. The only resume
 * result is review; starting any diagnostic still requires the final button. */
internal data class MiniGenericAdapterDraft(
    val routes:List<CdpJ1939Route>,val stored:Boolean,val parameters:Boolean,
    val series:CdpJ1939ParameterRead?,val extra:ExtraSnapshot?,val groupOnly:Boolean
){
    fun canReturn(contextMatches:Boolean,adapterReady:Boolean,explicitReturn:Boolean)=
        contextMatches && adapterReady && explicitReturn
}
internal enum class MiniGenericStartAction { BLOCKED, CONNECT, CONFIRM }
internal fun miniGenericStartAction(routesAllowed:Boolean,adapterReady:Boolean,guided:Boolean)=when {
    !routesAllowed -> MiniGenericStartAction.BLOCKED
    adapterReady -> MiniGenericStartAction.CONFIRM
    guided -> MiniGenericStartAction.CONNECT
    else -> MiniGenericStartAction.BLOCKED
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

/** Presentation dimensions only: no route, entitlement or adapter state. */
internal data class MiniGuidedHeroLayout(val compact:Boolean,val panelHeight:Float,val panelArt:Float,
    val gap:Float,val reviewHeight:Float,val reviewArt:Float,val readHeight:Float)
internal fun miniGuidedHeroLayout(height:Float,width:Float,fontScale:Float):MiniGuidedHeroLayout{
    val h=height.coerceAtLeast(0f)
    val compact=width/fontScale.coerceAtLeast(1f)<250f || h<420f
    val panel=(h*.36f).coerceIn(if(compact)132f else 148f,if(compact)214f else 260f)
    val art=(panel*(if(compact).44f else .55f)).coerceIn(56f,if(compact)88f else 144f)
    val review=(h*.44f).coerceIn(if(compact)164f else 190f,if(compact)250f else 320f)
    return MiniGuidedHeroLayout(compact,panel,art,if(compact)12f else 16f,review,
        (review*.51f).coerceIn(72f,if(compact)122f else 170f),(h*.14f).coerceIn(60f,78f))
}

/** Static conceptual artwork. No model-specific vehicle, live values, or
 * connection/status inference are drawn. A decorative canvas adds no click target. */
internal enum class GuidedHeroArtKind { OEM, NETWORK, SCAN }

@Composable
private fun GuidedHeroArt(kind:GuidedHeroArtKind,height:Dp,enabled:Boolean=true){
    val scheme=MaterialTheme.colorScheme
    val ink=if(enabled)scheme.primary else scheme.onSurfaceVariant.copy(alpha=.55f)
    Canvas(Modifier.fillMaxWidth().height(height)){
        val w=size.width;val h=size.height;val cx=w*.5f;val cy=h*.5f
        val stroke=1.6.dp.toPx()
        val core=ink.copy(alpha=.92f);val trace=ink.copy(alpha=.40f)
        val faint=ink.copy(alpha=.16f)
        drawRect(Brush.radialGradient(listOf(ink.copy(alpha=.18f),ink.copy(alpha=.035f),Color.Transparent),
            center=Offset(cx,cy),radius=maxOf(w*.50f,h*.8f)))
        fun line(p:Offset,q:Offset,color:Color=trace,width:Float=stroke)=drawLine(color,p,q,width,StrokeCap.Round)
        fun path(points:List<Offset>,color:Color=trace){for(i in 0 until points.lastIndex)line(points[i],points[i+1],color)}
        fun at(x:Float,y:Float)=Offset(w*x,h*y)
        fun ring(p:Offset,r:Float,color:Color=core){
            drawCircle(color.copy(alpha=.15f),r*1.35f,p)
            drawCircle(color,r,p,style=Stroke(stroke))
        }
        // A faint printed grid behind the art gives depth without content.
        for(i in 1..5)line(at(i/6f,.12f),at(i/6f,.88f),faint.copy(alpha=.07f),.7.dp.toPx())
        for(y in listOf(.24f,.5f,.76f))line(at(.06f,y),at(.94f,y),faint.copy(alpha=.08f),.7.dp.toPx())
        when(kind){
            GuidedHeroArtKind.OEM->{
                val chip=h*.55f
                val x0=cx-chip*.5f;val y0=cy-chip*.5f
                val x1=cx+chip*.5f;val y1=cy+chip*.5f
                drawRoundRect(faint,Offset(x0-8.dp.toPx(),y0-8.dp.toPx()),
                    Size(chip+16.dp.toPx(),chip+16.dp.toPx()),CornerRadius(10.dp.toPx()),style=Stroke(stroke))
                drawRoundRect(core.copy(alpha=.10f),Offset(x0,y0),Size(chip,chip),CornerRadius(7.dp.toPx()))
                drawRoundRect(core,Offset(x0,y0),Size(chip,chip),CornerRadius(7.dp.toPx()),style=Stroke(stroke*1.35f))
                val die=chip*.38f
                drawRoundRect(core,Offset(cx-die*.5f,cy-die*.5f),Size(die,die),
                    CornerRadius(4.dp.toPx()),style=Stroke(stroke))
                for((i,step) in listOf(-.24f,0f,.24f).withIndex()){
                    val y=cy+step*chip;val x=cx+step*chip
                    val lead=chip*.20f;val reach=if(i==1)w*.10f else w*.17f
                    val edgeY=if(i==0)y-h*.10f else if(i==2)y+h*.10f else y
                    path(listOf(Offset(x0,y),Offset(x0-lead,y),Offset(x0-lead-w*.07f,edgeY),Offset(reach,edgeY)))
                    path(listOf(Offset(x1,y),Offset(x1+lead,y),Offset(x1+lead+w*.07f,edgeY),Offset(w-reach,edgeY)))
                    ring(Offset(reach,edgeY),3.dp.toPx(),trace);ring(Offset(w-reach,edgeY),3.dp.toPx(),trace)
                    line(Offset(x,y0),Offset(x,y0-lead),core);line(Offset(x,y1),Offset(x,y1+lead),core)
                }
            }
            GuidedHeroArtKind.NETWORK->{
                val nodes=listOf(at(.12f,.29f),at(.25f,.76f),at(.50f,.17f),at(.75f,.76f),at(.88f,.29f))
                val hub=at(.5f,.52f)
                for(n in nodes)line(n,hub,trace)
                path(listOf(nodes[0],at(.30f,.29f),nodes[2],at(.70f,.29f),nodes[4]),color=faint)
                path(listOf(nodes[1],at(.37f,.85f),at(.63f,.85f),nodes[3]),color=faint)
                drawCircle(faint,h*.24f,hub,style=Stroke(stroke))
                ring(hub,h*.105f)
                drawCircle(core,h*.035f,hub)
                for((i,n) in nodes.withIndex()){
                    ring(n,h*(if(i==2).065f else .052f))
                    drawCircle(core,h*.018f,n)
                }
            }
            GuidedHeroArtKind.SCAN->{
                val scanW=minOf(w*.66f,h*1.75f);val scanH=h*.68f
                val l=cx-scanW*.5f;val r=cx+scanW*.5f;val t=cy-scanH*.5f;val b=cy+scanH*.5f
                val k=minOf(scanW,scanH)*.24f
                path(listOf(Offset(l,t+k),Offset(l,t),Offset(l+k,t)),color=core)
                path(listOf(Offset(r-k,t),Offset(r,t),Offset(r,t+k)),color=core)
                path(listOf(Offset(l,b-k),Offset(l,b),Offset(l+k,b)),color=core)
                path(listOf(Offset(r-k,b),Offset(r,b),Offset(r,b-k)),color=core)
                drawRoundRect(faint,Offset(l+k*.5f,t+k*.5f),Size(scanW-k,scanH-k),
                    CornerRadius(8.dp.toPx()),style=Stroke(stroke))
                val hub=Offset(cx,cy)
                ring(hub,scanH*.19f)
                drawRoundRect(core,Offset(cx-scanH*.075f,cy-scanH*.075f),
                    Size(scanH*.15f,scanH*.15f),CornerRadius(2.dp.toPx()),style=Stroke(stroke))
                for(i in -1..1){
                    val y=cy+i*scanH*.18f
                    path(listOf(Offset(l+scanW*.12f,y),Offset(cx-scanW*.12f,y)),color=trace)
                    path(listOf(Offset(cx+scanW*.12f,y),Offset(r-scanW*.12f,y)),color=trace)
                }
            }
        }
    }
}

/** Very low contrast ambient illumination; no animation, image, or extra semantics. */
private fun Modifier.guidedAmbient(accent:Color)=drawBehind {
    if(size.width>0f)drawRect(Brush.radialGradient(
        colors=listOf(accent.copy(alpha=.09f),Color.Transparent),
        center=Offset(size.width*.72f,size.height*.40f),radius=size.width*1.18f))
}

@Composable
private fun GuidedArrow(){
    val color=MaterialTheme.colorScheme.primary
    Canvas(Modifier.size(34.dp).background(color.copy(alpha=.10f),RoundedCornerShape(12.dp)).padding(9.dp)){
        val w=size.width;val h=size.height;val stroke=1.8.dp.toPx()
        drawLine(color,Offset(w*.30f,h*.20f),Offset(w*.66f,h*.5f),stroke,StrokeCap.Round)
        drawLine(color,Offset(w*.66f,h*.5f),Offset(w*.30f,h*.80f),stroke,StrokeCap.Round)
    }
}

@Composable
internal fun GuidedModePanel(title:String,kind:GuidedHeroArtKind,layout:MiniGuidedHeroLayout,
    enabled:Boolean,onClick:()->Unit){
    val scheme=MaterialTheme.colorScheme
    val shape=RoundedCornerShape(23.dp)
    val lead=scheme.primary.copy(alpha=if(enabled).105f else .018f).compositeOver(scheme.surfaceVariant)
    val tail=scheme.surface.copy(alpha=.66f).compositeOver(lead)
    val border=if(enabled)scheme.primary.copy(alpha=.42f) else scheme.outlineVariant
    Surface(onClick=onClick,enabled=enabled,shape=shape,color=Color.Transparent,
        contentColor=scheme.onSurface,border=BorderStroke(1.dp,border),modifier=Modifier.fillMaxWidth()){
        Column(Modifier.fillMaxWidth().heightIn(min=layout.panelHeight.dp)
            .background(Brush.verticalGradient(listOf(lead,tail)),shape)
            .padding(horizontal=16.dp,vertical=12.dp),verticalArrangement=Arrangement.SpaceBetween){
            GuidedHeroArt(kind,layout.panelArt.dp,enabled)
            Row(Modifier.fillMaxWidth().padding(top=8.dp),verticalAlignment=Alignment.CenterVertically,
                horizontalArrangement=Arrangement.spacedBy(12.dp)){
                Text(title,modifier=Modifier.weight(1f),
                    style=if(layout.compact)MaterialTheme.typography.titleMedium else MaterialTheme.typography.titleLarge,
                    fontWeight=FontWeight.SemiBold,color=if(enabled)scheme.onSurface else scheme.onSurfaceVariant)
                if(enabled)GuidedArrow()
            }
        }
    }
}

@Composable
private fun GuidedStyledRow(title:String,enabled:Boolean,selected:Boolean=false,minimumHeight:Dp=56.dp,
    onClick:()->Unit){
    val scheme=MaterialTheme.colorScheme
    val shape=RoundedCornerShape(12.dp)
    val lead=when{
        !enabled->scheme.surfaceVariant.copy(alpha=.5f).compositeOver(scheme.surface)
        selected->scheme.primary.copy(alpha=.13f).compositeOver(scheme.surfaceVariant)
        else->scheme.surfaceVariant
    }
    val tail=scheme.surface.copy(alpha=.24f).compositeOver(lead)
    val border=when{
        !enabled->scheme.outlineVariant.copy(alpha=.32f)
        selected->scheme.primary.copy(alpha=.85f)
        else->scheme.outlineVariant.copy(alpha=.82f)
    }
    Surface(onClick=onClick,enabled=enabled,shape=shape,color=Color.Transparent,
        contentColor=scheme.onSurface,border=BorderStroke(1.dp,border),modifier=Modifier.fillMaxWidth()){
        Row(Modifier.fillMaxWidth().background(Brush.horizontalGradient(listOf(lead,tail)),shape)
            .heightIn(min=minimumHeight).padding(horizontal=14.dp,vertical=10.dp),
            verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)){
            Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(2.dp)){
                Text(title,style=MaterialTheme.typography.titleMedium,
                    fontWeight=if(selected)FontWeight.SemiBold else FontWeight.Medium,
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
internal fun MiniGuidedModesDialog(enabled:Boolean,close:()->Unit,choose:(MiniReadBranch)->Unit,obd:(()->Unit)?=null,command:((MiniDriverPlan)->Unit)?=null){
    var tool by remember{mutableStateOf("")}
    var showTools by remember{mutableStateOf(false)}
    if(tool=="profiles"){MiniProfileBrowser(""){tool=""};return}
    if(command!=null && tool.isNotEmpty()){
        val index by produceState<Map<TruckCandidate,List<DriverFamily>>?>(null){
            value=kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Default){miniDriverIndex}
        }
        ReadCommandPicker(null,index,{tool=""},trailer=tool=="trailer"){plan->
            if(enabled && plan.current()){tool="";command(plan)}
        }
        return
    }
    MiniFullscreenDialog("Ручной поиск",close,canClose=enabled){
        BoxWithConstraints(Modifier.weight(1f).fillMaxWidth().guidedAmbient(MaterialTheme.colorScheme.primary)){
            val layout=miniGuidedHeroLayout(maxHeight.value,maxWidth.value,LocalDensity.current.fontScale)
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal=16.dp,vertical=12.dp),
                verticalArrangement=Arrangement.Center){
                miniGuidedModes().forEachIndexed{index,branch->
                    if(index>0)Spacer(Modifier.height(layout.gap.dp))
                    GuidedModePanel(miniGuidedModeTitle(branch),
                        if(branch==MiniReadBranch.OEM)GuidedHeroArtKind.OEM else GuidedHeroArtKind.NETWORK,
                        layout,enabled){choose(branch)}
                }
                if(obd!=null){
                    Spacer(Modifier.height(layout.gap.dp))
                    MiniGuidedChoiceRow("OBD · ISO 15765-4 · ошибки двигателя",enabled,onClick=obd)
                }
                if(command!=null){
                    Spacer(Modifier.height(12.dp))
                    WorkshopDisclosure("Команды и справочники",showTools,enabled){showTools=!showTools}
                }
                if(command!=null && showTools){
                    MiniSettingsAction("Скорость, контакты и команды","CAN 250 / 500 кбит/с · поиск плана CDP+",enabled){tool="truck"}
                    MiniSettingsAction("Команды прицепа","Knorr TEBS",enabled){tool="trailer"}
                    MiniSettingsAction("Справочник блоков","Профили и разбор журнала",enabled){tool="profiles"}
                }
            }
        }
    }
}

@Composable
internal fun MiniGuidedBranchDialog(branch:MiniReadBranch,enabled:Boolean,close:()->Unit,
    truck:()->Unit,trailer:()->Unit,generic:()->Unit,bench:((MiniSelectedRead)->Unit)?=null){
    var showBench by remember(branch){mutableStateOf(false)}
    if(branch==MiniReadBranch.OEM && showBench && bench!=null){
        val choices=remember{MercedesCanCatalog.benchChoices.groupBy{it.model}}
        var model by remember{mutableStateOf<String?>(null)}
        MiniFullscreenDialog("Изолированный стенд Mercedes-Benz",{
            if(model==null)showBench=false else model=null
        },canClose=enabled){
            Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),
                verticalArrangement=Arrangement.spacedBy(10.dp)){
                Text("Только для снятого блока на отдельном жгуте. Не подключайте к автомобилю.")
                val name=model
                if(name==null){
                    choices.keys.forEach{item->GuidedStyledRow(item,enabled){model=item}}
                }else{
                    Text(name,style=MaterialTheme.typography.titleLarge)
                    choices[name].orEmpty().sortedByDescending{it.year}.forEach{item->
                        GuidedStyledRow(item.year.toString(),enabled){if(enabled)bench(item)}
                    }
                }
            }
        }
        return
    }
    MiniFullscreenDialog(miniGuidedModeTitle(branch),close,canClose=enabled){
        Column(Modifier.weight(1f).fillMaxWidth().guidedAmbient(MaterialTheme.colorScheme.primary)
            .verticalScroll(rememberScrollState()).padding(horizontal=16.dp,vertical=20.dp),
            verticalArrangement=Arrangement.Center){
            if(branch==MiniReadBranch.OEM){
                GuidedStyledRow("Грузовик",enabled,minimumHeight=76.dp,onClick=truck)
                Spacer(Modifier.height(12.dp))
                GuidedStyledRow("Прицеп / полуприцеп",enabled,minimumHeight=76.dp,onClick=trailer)
                if(bench!=null){
                    Spacer(Modifier.height(12.dp))
                    GuidedStyledRow("Mercedes-Benz · изолированный стенд CAN",enabled){showBench=true}
                }
            }else if(branch==MiniReadBranch.NETWORK){
                GuidedStyledRow("По марке и модели",enabled,minimumHeight=76.dp,onClick=truck)
                Spacer(Modifier.height(12.dp))
                GuidedStyledRow("Без марки и модели",enabled,minimumHeight=76.dp,onClick=generic)
            }
        }
    }
}

@Composable
internal fun MiniGuidedReviewDialog(vehicle:MiniSelectedRead,branch:MiniReadBranch,enabled:Boolean,
    readAllowed:Boolean,linkReady:Boolean,message:String,close:()->Unit,read:()->Unit,more:()->Unit,blocks:()->Unit,obd:((MiniSelectedRead?)->Unit)?=null,
    manualOem:@Composable ()->Unit={}){
    // One-use confirmation keyed to exact vehicle, mode and current admission.
    // The existing resolver rechecks its own guards again in the callback.
    var confirm by remember(vehicle,branch,enabled,readAllowed,linkReady){mutableStateOf(false)}
    MiniFullscreenDialog("Проверка машины",close,canClose=enabled){
        val scheme=MaterialTheme.colorScheme
        val cardShape=RoundedCornerShape(23.dp)
        val buttonShape=RoundedCornerShape(18.dp)
        BoxWithConstraints(Modifier.weight(1f).fillMaxWidth().guidedAmbient(scheme.primary)){
            val layout=miniGuidedHeroLayout(maxHeight.value,maxWidth.value,LocalDensity.current.fontScale)
            val readEnabled=enabled&&readAllowed
            val readBrush=if(readEnabled)Brush.horizontalGradient(listOf(
                scheme.onPrimaryContainer.copy(alpha=.26f).compositeOver(scheme.primary),
                scheme.primary,scheme.primary.copy(alpha=.94f).compositeOver(scheme.onPrimary)))
                else Brush.horizontalGradient(listOf(scheme.surfaceVariant,scheme.surfaceVariant))
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal=16.dp,vertical=12.dp),
                verticalArrangement=Arrangement.Center,horizontalAlignment=Alignment.CenterHorizontally){
                Surface(shape=cardShape,color=Color.Transparent,border=BorderStroke(1.dp,scheme.outlineVariant),
                    modifier=Modifier.fillMaxWidth()){
                    Column(Modifier.fillMaxWidth().heightIn(min=layout.reviewHeight.dp)
                        .background(Brush.verticalGradient(listOf(
                            scheme.primary.copy(alpha=.08f).compositeOver(scheme.surfaceVariant),
                            scheme.surfaceVariant)),cardShape).padding(18.dp),
                        verticalArrangement=Arrangement.SpaceBetween){
                        val seriesPhoto=remember(vehicle){miniSeriesPhoto(vehicle.label)}
                        if(seriesPhoto!=null)MiniSeriesImage(seriesPhoto,Modifier.fillMaxWidth().height(layout.reviewArt.dp))
                        else GuidedHeroArt(GuidedHeroArtKind.SCAN,layout.reviewArt.dp)
                        Column(Modifier.fillMaxWidth(),verticalArrangement=Arrangement.spacedBy(6.dp)){
                            Box(Modifier.width(34.dp).height(3.dp).background(scheme.primary,RoundedCornerShape(2.dp)))
                            Text(vehicle.label,style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.SemiBold)
                            Text(miniGuidedModeTitle(branch),style=MaterialTheme.typography.bodyMedium,color=scheme.onSurfaceVariant)
                        }
                    }
                }
                Spacer(Modifier.height(layout.gap.dp))
                val volvoChoice=branch==MiniReadBranch.OEM && MiniVolvoRead.offered(vehicle.make,vehicle.model,vehicle.year)
                if(volvoChoice || (branch==MiniReadBranch.OEM && ActrosGmRead.offered(vehicle)))manualOem()
                if(!volvoChoice || readAllowed)Button(onClick={if(branch==MiniReadBranch.OEM && MiniConnectionCatalog.fieldOnly(vehicle) && linkReady)read() else confirm=true},enabled=readEnabled,shape=buttonShape,
                    colors=ButtonDefaults.buttonColors(containerColor=Color.Transparent,contentColor=scheme.onPrimary,
                        disabledContainerColor=Color.Transparent,disabledContentColor=scheme.onSurface.copy(alpha=.48f)),
                    modifier=Modifier.fillMaxWidth().heightIn(min=layout.readHeight.dp).clip(buttonShape)
                        .background(readBrush,buttonShape),contentPadding=PaddingValues(horizontal=18.dp,vertical=14.dp)){
                    Text(if(volvoChoice && MiniConnectionCatalog.fieldOnly(vehicle))"Проверить связь с блоком"
                        else if(branch==MiniReadBranch.OEM && MiniConnectionCatalog.fieldOnly(vehicle))"Выбрать блок"
                        else if(branch==MiniReadBranch.OEM)"Читать всю машину" else "Читать машину",
                        style=if(layout.compact)MaterialTheme.typography.titleMedium else MaterialTheme.typography.titleLarge,
                        fontWeight=FontWeight.SemiBold)
                }
                if(branch==MiniReadBranch.OEM && !volvoChoice){
                    Spacer(Modifier.height(10.dp))
                    OutlinedButton(onClick=blocks,enabled=enabled,shape=buttonShape,
                        border=BorderStroke(1.dp,scheme.primary),modifier=Modifier.fillMaxWidth().heightIn(min=58.dp)){
                        Text("Выбрать блок",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
                    }
                }
                if(obd!=null && MiniObdVehicle.offer(vehicle)!=null){
                    OutlinedButton(onClick={obd(vehicle)},enabled=enabled,modifier=Modifier.fillMaxWidth().heightIn(min=50.dp)){
                        Text("Прочитать общие ошибки OBD")
                    }
                }
                if(!readAllowed && !volvoChoice)Text((if(branch==MiniReadBranch.OEM)MiniConnectionCatalog.reason(vehicle) else null) ?: "Общее чтение пока недоступно.",style=MaterialTheme.typography.bodySmall)
                if(message.isNotBlank())Text(message,style=MaterialTheme.typography.bodySmall)
                Spacer(Modifier.height(8.dp))
                TextButton(onClick=more,enabled=enabled,modifier=Modifier.heightIn(min=48.dp)){
                    Text("Дополнительно",color=scheme.onSurfaceVariant)
                }
            }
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
    onAddress:(AddressedFaultProfile)->Unit,onScania:(String)->Unit,results:MiniBlockSnapshot?,connect:()->Unit,
    canConnect:Boolean){
    MiniScrollableDialog("Блоки машины",close,canClose=true,showConnection=false){
        MiniBlockLink(LocalMiniConnectionUi.current,summaryOnly=true)
        Text(vehicle.label,style=MaterialTheme.typography.titleSmall)
        if(canConnect)Button(onClick=connect,modifier=Modifier.fillMaxWidth().heightIn(min=52.dp)){Text("Подключить адаптер")}
        MiniOemBlockCards(vehicle,enabled,onAddress,onScania,inlineIndex=false,results=results)
    }
}

internal enum class MiniGuidedTrailerAction(val mode:String,val info:Boolean,val title:String){
    KNORR_READ("knorrTebs",false,"Knorr TEBS · читать ошибки"),
    KNORR_ID("knorrTebs",true,"Knorr TEBS · идентификатор"),
    WABCO_LINK("wabcoTebs",false,"WABCO TEBS E · проверить связь");
    val confirmTitle get()=if(info)"Прочитать идентификатор" else if(mode=="wabcoTebs")"Проверить связь" else "Читать прицеп"
}
/** An unsent guided trailer action, never an ECU request or consent. */
internal data class MiniTrailerAdapterDraft(val action:MiniGuidedTrailerAction){
    fun review(contextMatches:Boolean,adapterReady:Boolean,explicitReturn:Boolean)=
        action.takeIf{contextMatches && adapterReady && explicitReturn}
}
@Composable
internal fun MiniGuidedTrailerDialog(available:Boolean,scanReady:Boolean,adapterKey:String?,
    busy:Boolean,status:String,report:String,close:()->Unit,details:()->Unit,connect:()->Unit,
    connectAction:(MiniGuidedTrailerAction)->Unit,read:(MiniGuidedTrailerAction)->Unit,cancel:()->Unit,reviewAction:MiniGuidedTrailerAction?,clearReview:()->Unit){
    var pending by remember(available,scanReady,adapterKey){mutableStateOf<MiniGuidedTrailerAction?>(null)}
    MiniScrollableDialog("Прицеп / полуприцеп",close,canClose=!busy,showConnection=false){
        reviewAction?.let{action->
            Text("Выбрано до подключения: "+action.title)
            MiniGuidedChoiceRow("Продолжить · "+action.title,available){
                clearReview()
                if(scanReady)pending=action else connectAction(action)
            }
        }
        for(action in MiniGuidedTrailerAction.entries.filter{it!=reviewAction})MiniGuidedChoiceRow(action.title,available){
            clearReview()
            if(scanReady)pending=action else connectAction(action)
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
/** These controls describe the block operations, not permission to transmit.
 * The guided result has no authorized block-scoped handlers for these actions yet.
 * Already-collected vehicle-wide parameters remain in their existing result panel. */
@Composable
private fun GuidedUnavailableBlockActions(){
    Column(Modifier.fillMaxWidth(),verticalArrangement=Arrangement.spacedBy(6.dp)){
        MiniGuidedChoiceRow("Удалить ошибки",enabled=false){}
        MiniGuidedChoiceRow("Параметры",enabled=false){}
        MiniGuidedChoiceRow("Регулировки",enabled=false){}
    }
}

@Composable
internal fun MiniGuidedResultDialog(vehicle:MiniSelectedRead,branch:MiniReadBranch,busy:Boolean,status:String,report:String,
    close:()->Unit,cancel:()->Unit,results:MiniBlockSnapshot?,parameters:@Composable ()->Unit){
    MiniGuidedResultDialog(vehicle.label,branch,busy,status,report,close,cancel,results,parameters=parameters)
}

@Composable
internal fun MiniGuidedResultDialog(vehicle:String,branch:MiniReadBranch,busy:Boolean,status:String,report:String,
    close:()->Unit,cancel:()->Unit,results:MiniBlockSnapshot?,modeTitle:String=branch.title,parameters:@Composable ()->Unit){
    val page=remember(vehicle,busy){mutableIntStateOf(0)}
    val scroll=rememberScrollState()
    var focus by remember(vehicle,busy){mutableStateOf<String?>(null)}
    var showReport by remember(vehicle,report){mutableStateOf(false)}
    val filter=remember(vehicle){mutableStateOf(MiniBlockFilter.ALL)}
    val gearbox=remember(vehicle,results?.rows,results?.previous){mutableStateOf(MiniGearbox.UNKNOWN)}
    val block=results?.rows?.firstOrNull{it.id==focus}
    if(block!=null && results!=null){
        MiniScrollableDialog("Блок машины",{focus=null}){
            MiniBlockLink(LocalMiniConnectionUi.current)
            val item=miniBlockBoard(results.rows,results.plan,null,false,results.previous,oldIds=results.oldIds,known=results.known,gearbox=gearbox.value)
                .items.first{it.id==block.id}
            Text(vehicle,style=MaterialTheme.typography.titleMedium,color=MaterialTheme.colorScheme.onSurfaceVariant)
            MiniBlockDetail(item)
            MiniBlockCodes(item,vehicle)
            var extra by remember(item.id){mutableStateOf(false)}
            WorkshopDisclosure("Недоступные функции",extra){extra=!extra}
            if(extra)GuidedUnavailableBlockActions()
        }
        return
    }
    MiniFullscreenDialog("Результат чтения",close,canClose=!busy){
      Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(scroll).padding(16.dp),
          verticalArrangement=Arrangement.spacedBy(8.dp)){
        MiniBlockLink(LocalMiniConnectionUi.current)
        MiniBlockVehicle(vehicle,modeTitle)
        if(busy){
            val target=results?.current?.let(::miniEquipment)
            if(target!=null && status.contains("Подключение к ЭБУ"))
                Text("Подключение · "+target.name+" · "+target.mark)
            else Text(status)
            if(results==null)LinearProgressIndicator(Modifier.fillMaxWidth())
            OutlinedButton(onClick=cancel){Text("Остановить чтение")}
        }
        if(results!=null){
            if(!busy && results.notice.isNotBlank())Text(results.notice,
                color=if(results.incomplete==false)MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.error)
            MiniBlockOverview(results.rows,results.plan,results.current,busy,results.previous,{focus=it},
                oldIds=results.oldIds,filterState=filter,gearboxState=gearbox,
                linkChecks=results.linkChecks,incomplete=results.incomplete==true,pageState=page,known=results.known)
        }
        if(!busy && results==null)Text(status.ifBlank{"Ответов блоков нет. Ошибки не прочитаны."},
            style=MaterialTheme.typography.bodyMedium,color=MaterialTheme.colorScheme.error)
        if(!busy && report.isNotBlank() && (results!=null || report.trim()!=status.trim())){
            WorkshopDisclosure("Полный отчёт",showReport){showReport=!showReport}
            if(showReport){
                Text("Последняя попытка · не активное соединение",style=MaterialTheme.typography.bodySmall)
                WorkshopReport(report)
            }
        }
        parameters()
      }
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
    onAddress:(AddressedFaultProfile)->Unit,onScania:(String)->Unit,connectTrailer:(MiniGuidedTrailerAction)->Unit,
    readTrailer:(MiniGuidedTrailerAction)->Unit,cancel:()->Unit,trailerReview:MiniGuidedTrailerAction?,clearTrailerReview:()->Unit,
    resultBlocks:MiniBlockSnapshot?,obd:((MiniSelectedRead?)->Unit)?=null,command:((MiniDriverPlan)->Unit)?=null,
    manualOem:@Composable ()->Unit={},parameters:@Composable ()->Unit){
    when(page){
        MiniGuidedPage.MODE->MiniGuidedModesDialog(enabled,close,mode,obd?.let{open->{open(null)}},command)
        MiniGuidedPage.CHOICE->MiniGuidedBranchDialog(branch,enabled,back,truck,trailer,generic,select)
        MiniGuidedPage.CATALOG->MiniReadCatalog(branch,back,guided=true,initial=vehicle.takeIf{resume},select=select)
        MiniGuidedPage.REVIEW->if(vehicle!=null && branch==MiniReadBranch.OEM &&
            MercedesCanCatalog.families(vehicle).isNotEmpty()){
            // Keep the isolated fixture separate from the vehicle, OBD and automatic controls.
            MiniFullscreenDialog("Стенд Mercedes-Benz",{mode(MiniReadBranch.OEM)},canClose=enabled){
                Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),
                    verticalArrangement=Arrangement.spacedBy(12.dp)){
                    Text(vehicle.label,style=MaterialTheme.typography.titleLarge)
                    Text("Только изолированный стенд. Выбор машины служит фильтром вариантов блоков.")
                    manualOem()
                }
            }
        }else if(vehicle!=null)MiniGuidedReviewDialog(vehicle,branch,enabled,
            miniGuidedReadAllowed(branch,vehicle),linkReady,readMessage,back,read,more,blocks,obd,manualOem)
            else MiniGuidedModesDialog(enabled,close,mode,obd?.let{open->{open(null)}},command)
        MiniGuidedPage.MORE->MiniGuidedMoreDialog(branch,enabled,hasResult,back,blocks,details,result)
        MiniGuidedPage.BLOCKS->if(vehicle!=null&&branch==MiniReadBranch.OEM)
            MiniGuidedBlocksDialog(vehicle,blockReady,back,onAddress,onScania,resultBlocks,connect,enabled && !linkReady)
        MiniGuidedPage.TRAILER->MiniGuidedTrailerDialog(enabled,linkReady,adapterKey,trailerBusy,trailerStatus,trailerReport,
            back,details,connect,connectTrailer,readTrailer,cancel,trailerReview,clearTrailerReview)
        MiniGuidedPage.RESULT->if(vehicle!=null)MiniGuidedResultDialog(vehicle,branch,resultBusy,resultStatus,resultReport,back,cancel,resultBlocks,parameters)
        MiniGuidedPage.DETAILS->Unit
    }
}
