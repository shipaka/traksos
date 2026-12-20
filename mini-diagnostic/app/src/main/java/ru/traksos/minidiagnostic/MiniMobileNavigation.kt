package ru.traksos.minidiagnostic

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

internal enum class MiniMobileTab(val title:String) {
    HOME("Главная"), DIAGNOSTICS("Диагностика"), HISTORY("История"), SETTINGS("Настройки")
}
internal enum class MiniMobileStep { ADAPTER, VEHICLE, SYSTEM, FUNCTIONS, DETAIL }
internal enum class MiniDiagnosticFunction(val title:String,val subtitle:String,val icon:String) {
    ERRORS("Ошибки","Активные и сохранённые","!"),
    PARAMETERS("Параметры","Текущие значения и графики","~"),
    CALIBRATION("Калибровки","Адаптации и настройки","="),
    ACTUATORS("Тесты","Исполнительные механизмы","+"),
    IDENTITY("Информация ЭБУ","Артикул, версия ПО и HW","i"),
    CLEAR("Удаление ошибок","Отдельная операция","×");
    // No UI navigation, stored identity or offline result grants live access.
    fun liveAllowed():Boolean=false
}
internal object MiniMobileFlow {
    fun systems(kind:VehicleKind):List<TruckSystem> =
        if(kind==VehicleKind.TRAILER) listOf(TruckSystem.BRAKES,TruckSystem.SUSPENSION,TruckSystem.UNKNOWN)
        else TruckSystem.entries
    fun canSelectSystem(kind:VehicleKind,maker:TruckCandidate?,family:String?) =
        kind==VehicleKind.TRAILER || (maker!=null && family!=null && family in maker.families)
    fun previous(step:MiniMobileStep)=when(step){
        MiniMobileStep.ADAPTER -> null
        MiniMobileStep.VEHICLE -> MiniMobileStep.ADAPTER
        MiniMobileStep.SYSTEM -> MiniMobileStep.VEHICLE
        MiniMobileStep.FUNCTIONS -> MiniMobileStep.SYSTEM
        MiniMobileStep.DETAIL -> MiniMobileStep.FUNCTIONS
    }
}
@Composable
internal fun MiniNavIcon(tab:MiniMobileTab,color:Color=MaterialTheme.colorScheme.onSurface){
    Canvas(Modifier.size(24.dp)){
        val w=size.width; val h=size.height; val stroke=2.dp.toPx()
        when(tab){
            MiniMobileTab.HOME -> {
                drawLine(color,Offset(w*.10f,h*.48f),Offset(w*.5f,h*.12f),stroke)
                drawLine(color,Offset(w*.5f,h*.12f),Offset(w*.90f,h*.48f),stroke)
                drawLine(color,Offset(w*.20f,h*.41f),Offset(w*.20f,h*.86f),stroke)
                drawLine(color,Offset(w*.20f,h*.86f),Offset(w*.80f,h*.86f),stroke)
                drawLine(color,Offset(w*.80f,h*.86f),Offset(w*.80f,h*.41f),stroke)
            }
            MiniMobileTab.DIAGNOSTICS -> {
                drawRoundRect(color,topLeft=Offset(w*.12f,h*.12f),size=Size(w*.76f,h*.76f),cornerRadius=androidx.compose.ui.geometry.CornerRadius(w*.15f),style=Stroke(stroke))
                val pts=listOf(Offset(w*.22f,h*.55f),Offset(w*.38f,h*.55f),Offset(w*.48f,h*.30f),Offset(w*.60f,h*.70f),Offset(w*.78f,h*.45f))
                pts.zipWithNext().forEach{(a,b)->drawLine(color,a,b,stroke)}
            }
            MiniMobileTab.HISTORY -> {
                drawCircle(color,w*.38f,style=Stroke(stroke))
                drawLine(color,Offset(w*.5f,h*.26f),Offset(w*.5f,h*.52f),stroke)
                drawLine(color,Offset(w*.5f,h*.52f),Offset(w*.68f,h*.62f),stroke)
            }
            MiniMobileTab.SETTINGS -> {
                for(i in 0..2){
                    val y=h*(.25f+i*.25f)
                    drawLine(color,Offset(w*.15f,y),Offset(w*.85f,y),stroke)
                    drawCircle(color,w*.10f,Offset(w*(if(i==1) 0.66f else 0.38f),y))
                }
            }
        }
    }
}
// Preserve the four approved destinations and order. Only the accessibility
// layout changes: on a narrow display with large text, never clip a label.
internal fun miniNavColumns(widthDp:Int,fontScale:Float):Int =
    if(widthDp/fontScale.coerceAtLeast(1f)<285f) 2 else 4

@Composable
internal fun MiniMobileNav(selected:MiniMobileTab,enabled:Boolean,onSelect:(MiniMobileTab)->Unit){
    val columns=miniNavColumns(LocalConfiguration.current.screenWidthDp,LocalDensity.current.fontScale)
    HorizontalDivider(color=MaterialTheme.colorScheme.outlineVariant)
    Surface(color=MaterialTheme.colorScheme.surface,modifier=Modifier.fillMaxWidth()){
        Column(Modifier.fillMaxWidth().selectableGroup().padding(horizontal=4.dp,vertical=4.dp)){
            MiniMobileTab.entries.chunked(columns).forEach{items->
                Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(2.dp)){
                    items.forEach{tab->
                        val active=selected==tab
                        val color=if(!enabled)MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha=.55f)
                            else if(active)MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant
                        Column(Modifier.weight(1f).fillMaxHeight().heightIn(min=56.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .selectable(selected=active,enabled=enabled,role=Role.Tab,onClick={onSelect(tab)})
                            .padding(horizontal=2.dp,vertical=5.dp),
                            horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(3.dp)){
                            Surface(color=if(active)MaterialTheme.colorScheme.primaryContainer else Color.Transparent,
                                shape=RoundedCornerShape(20.dp)){
                                Box(Modifier.width(56.dp).height(28.dp),contentAlignment=Alignment.Center){MiniNavIcon(tab,color)}
                            }
                            Text(tab.title,style=MaterialTheme.typography.labelSmall,color=color,textAlign=TextAlign.Center)
                        }
                    }
                }
            }
        }
    }
}
internal fun miniFunctionLabel(fn:MiniDiagnosticFunction)=when(fn){
    MiniDiagnosticFunction.ERRORS -> "DTC"
    MiniDiagnosticFunction.PARAMETERS -> "DATA"
    MiniDiagnosticFunction.CALIBRATION -> "CAL"
    MiniDiagnosticFunction.ACTUATORS -> "TEST"
    MiniDiagnosticFunction.IDENTITY -> "ECU"
    MiniDiagnosticFunction.CLEAR -> "CLEAR"
}
// Keep unavailable operations discoverable without presenting them as working actions.
internal fun miniPrimaryFunctions():List<MiniDiagnosticFunction> = listOf(
    MiniDiagnosticFunction.ERRORS, MiniDiagnosticFunction.PARAMETERS, MiniDiagnosticFunction.IDENTITY
)

@Composable
internal fun MiniFunctionTiles(truck:Boolean=false,onSelect:(MiniDiagnosticFunction)->Unit){
    var showUnavailable by rememberSaveable { mutableStateOf(false) }
    miniPrimaryFunctions().forEach { fn ->
        OutlinedCard(onClick={onSelect(fn)},modifier=Modifier.fillMaxWidth()){
            Row(Modifier.fillMaxWidth().heightIn(min=64.dp).padding(12.dp),
                horizontalArrangement=Arrangement.spacedBy(12.dp),verticalAlignment=Alignment.CenterVertically){
                MiniTileScene(miniFunctionLabel(fn),Modifier.size(44.dp))
                Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(3.dp)){
                    Text(fn.title,style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.SemiBold)
                    Text(fn.subtitle,style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(when {
                        truck && fn==MiniDiagnosticFunction.ERRORS -> "Чтение J1939 · история"
                        truck && fn==MiniDiagnosticFunction.PARAMETERS -> "Снимок J1939 · демо-графики"
                        fn==MiniDiagnosticFunction.PARAMETERS -> "Демо · запись"
                        else -> "Справка / офлайн"
                    },
                        style=MaterialTheme.typography.labelSmall,color=MaterialTheme.colorScheme.primary)
                }
                Text("›",color=MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
    TextButton(onClick={showUnavailable=!showUnavailable},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
        Text(if(showUnavailable)"Скрыть недоступные функции" else "Недоступные функции (3)")
    }
    if(showUnavailable){
        MiniDiagnosticFunction.entries.filterNot{it in miniPrimaryFunctions()}.forEach{fn->
            OutlinedCard(onClick={onSelect(fn)},modifier=Modifier.fillMaxWidth()){
                Column(Modifier.fillMaxWidth().heightIn(min=56.dp).padding(12.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                    Text(fn.title,style=MaterialTheme.typography.titleSmall,fontWeight=FontWeight.SemiBold)
                    Text("В разработке · только информация",style=MaterialTheme.typography.bodySmall,
                        color=MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
}

@Composable
internal fun MiniFunctionStatus(fn:MiniDiagnosticFunction){
    val explanation=when(fn){
        MiniDiagnosticFunction.ERRORS -> "Ниже можно найти код или разобрать сохранённый ответ. Результаты чтения Autocom показаны в отчёте сеанса."
        MiniDiagnosticFunction.PARAMETERS -> "После проверки профиля ЭБУ здесь будут значения с единицами измерения, графики, время обновления и отметки недоступных параметров. Сейчас реальных данных нет."
        MiniDiagnosticFunction.CALIBRATION -> "Калибровки и адаптации требуют отдельного проверенного профиля, условий безопасности и подтверждения записи. Команды не реализованы."
        MiniDiagnosticFunction.ACTUATORS -> "Тесты исполнительных механизмов требуют точного профиля и контроля условий автомобиля. Команды не реализованы."
        MiniDiagnosticFunction.IDENTITY -> "Можно изучить справочный профиль и найти артикул. Автоматическая идентификация ЭБУ пока не подтверждена."
        MiniDiagnosticFunction.CLEAR -> "Сначала необходимо прочитать и сохранить фактические ошибки. Очистка требует проверенной команды для конкретного ЭБУ и отдельного подтверждения. Сейчас недоступна."
    }
    Card(Modifier.fillMaxWidth()){
        Column(Modifier.padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text(fn.title,style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
            Text("Справочный раздел",color=MaterialTheme.colorScheme.primary)
            Text(explanation)
        }
    }
}

// Preserve the approved artwork; prioritize controls on short windows.
internal fun miniHomeCompact(heightDp:Int,fontScale:Float):Boolean =
    heightDp<480 || heightDp/fontScale.coerceAtLeast(1f)<400f

internal fun miniHomeHeroHeight(heightDp:Int,fontScale:Float):Int =
    if(miniHomeCompact(heightDp,fontScale))80 else 132

@Composable
internal fun MiniHomeDashboard(enabled:Boolean,onConnect:()->Unit,onFaults:()->Unit,onReferences:()->Unit,
    resuming:Boolean=false,resumeAction:@Composable ()->Unit={}){
    val height=LocalConfiguration.current.screenHeightDp
    val scale=LocalDensity.current.fontScale
    val compact=miniHomeCompact(height,scale)
    val heroHeight=if(resuming && !compact) 76 else miniHomeHeroHeight(height,scale)
    val artwork:@Composable ()->Unit={
        // Approved service-bay category scene, not an exact model photo.
        Card(Modifier.fillMaxWidth(),shape=RoundedCornerShape(20.dp)){
            Box(Modifier.fillMaxWidth().height(heroHeight.dp)){
                MiniTileScene("SERVICE_HERO",Modifier.fillMaxSize().background(Color(0xFF11171E)))
            }
        }
    }
    val connectionAction:@Composable ()->Unit={
        Button(onClick=onConnect,enabled=enabled,modifier=Modifier.fillMaxWidth().heightIn(min=56.dp),
            colors=ButtonDefaults.buttonColors(containerColor=Color(0xFFFFAD32),contentColor=Color(0xFF15191E))){
            Text("Начать диагностику",fontWeight=FontWeight.Bold,style=MaterialTheme.typography.titleMedium)
        }
        resumeAction()
    }
    // Never force scrolling past a decorative image to reach the main action
    // on a short or large-text screen. No new destinations or live commands.
    if(compact){
        connectionAction()
    }else{
        artwork()
        connectionAction()
    }
    Text("Доступно без подключения",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.SemiBold)
    if(compact){
        OutlinedButton(onClick=onFaults,enabled=enabled,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("База ошибок")}
        OutlinedButton(onClick=onReferences,enabled=enabled,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Справочники")}
        artwork()
    }else listOf(true,false).chunked(miniAdaptiveColumns()).forEach{pair->
        Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(10.dp)){
            pair.forEach{faults->
                OutlinedCard(onClick=if(faults)onFaults else onReferences,enabled=enabled,
                    modifier=Modifier.weight(1f).fillMaxHeight()){
                    if(faults)MiniIllustratedTile("DTC","База ошибок",art="DTC",compact=true)
                    else MiniIllustratedTile("БАЗА","Справочники",art="REFERENCES",compact=true)
                }
            }
        }
    }
}
@Composable
internal fun MiniSystemTiles(kind:VehicleKind,maker:String?,enabled:Boolean,onSelect:(TruckSystem)->Unit){
    MiniMobileFlow.systems(kind).forEach{system->
        OutlinedCard(onClick={onSelect(system)},enabled=enabled,modifier=Modifier.fillMaxWidth().heightIn(min=64.dp)){
            Row(Modifier.fillMaxWidth().padding(12.dp),horizontalArrangement=Arrangement.spacedBy(12.dp),
                verticalAlignment=Alignment.CenterVertically){
                MiniTileScene(miniSystemLabel(system),Modifier.size(48.dp))
                Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(4.dp)){
                    Text(system.title,style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.SemiBold)
                    MiniOemBlockLabels.hint(maker,system)?.takeIf{it.isNotBlank()}?.let{hint->
                        Text(hint,style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
                Text("›",color=MaterialTheme.colorScheme.primary)
            }
        }
    }
}

// An indeterminate animation reflects only a real pending Bluetooth probe.
// A closed socket, recorded result or demo never animates as a live ECU scan.
@Composable
internal fun MiniProbeActivity(opened:Boolean){
    Column(Modifier.fillMaxWidth().padding(vertical=8.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
        Text(if(opened) "Связь с адаптером открыта" else "Подключаемся к адаптеру",fontWeight=FontWeight.Bold)
        MiniLoadingLine()
        Text(if(opened) "Проверка транспорта · ЭБУ не опрашивается" else "Ожидаем ответ Bluetooth",
            style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

// Category labels, not confirmed OEM ECU identities or supported protocols.
internal fun miniSystemLabel(system:TruckSystem):String=when(system){
    TruckSystem.ENGINE -> "ENGINE"
    TruckSystem.TRANSMISSION -> "КПП"
    TruckSystem.BRAKES -> "ABS / EBS"
    TruckSystem.AFTERTREATMENT -> "SCR / DPF"
    TruckSystem.SUSPENSION -> "ECAS"
    TruckSystem.INSTRUMENTS -> "ПАНЕЛЬ"
    TruckSystem.VEHICLE_CONTROL -> "VECU"
    TruckSystem.BODY -> "BODY"
    TruckSystem.RETARDER -> "RETARDER"
    TruckSystem.UNKNOWN -> "ECU"
}

@Composable
internal fun MiniSystemSymbol(system:TruckSystem){
    MiniTechnicalLabel(miniSystemLabel(system))
}

@Composable
internal fun MiniTechnicalLabel(label:String,modifier:Modifier=Modifier){
    Surface(modifier=modifier,shape=RoundedCornerShape(8.dp),
        color=MaterialTheme.colorScheme.primaryContainer){
        Text(label,modifier=Modifier.padding(horizontal=9.dp,vertical=6.dp),
            color=MaterialTheme.colorScheme.onPrimaryContainer,
            style=MaterialTheme.typography.labelLarge,fontWeight=FontWeight.Bold)
    }
}
