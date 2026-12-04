package ru.traksos.minidiagnostic

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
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
@Composable
internal fun MiniMobileNav(selected:MiniMobileTab,enabled:Boolean,onSelect:(MiniMobileTab)->Unit){
    HorizontalDivider(color=MaterialTheme.colorScheme.outlineVariant)
    NavigationBar(containerColor=MaterialTheme.colorScheme.surface,tonalElevation=0.dp,windowInsets=WindowInsets(0,0,0,0)) {
        MiniMobileTab.entries.forEach { tab ->
            NavigationBarItem(selected=selected==tab,onClick={onSelect(tab)},enabled=enabled,
                icon={MiniNavIcon(tab,if(selected==tab) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)},
                label={Text(tab.title,style=MaterialTheme.typography.labelSmall,maxLines=1)},
                colors=NavigationBarItemDefaults.colors(selectedTextColor=MaterialTheme.colorScheme.primary,
                    unselectedTextColor=MaterialTheme.colorScheme.onSurfaceVariant,indicatorColor=MaterialTheme.colorScheme.primaryContainer))
        }
    }
}
@Composable
private fun MiniFunctionIcon(fn:MiniDiagnosticFunction){
    MiniTechnicalLabel(when(fn){
        MiniDiagnosticFunction.ERRORS -> "DTC"
        MiniDiagnosticFunction.PARAMETERS -> "DATA"
        MiniDiagnosticFunction.CALIBRATION -> "CAL"
        MiniDiagnosticFunction.ACTUATORS -> "TEST"
        MiniDiagnosticFunction.IDENTITY -> "ECU"
        MiniDiagnosticFunction.CLEAR -> "CLEAR"
    })
}

@Composable
internal fun MiniFunctionTiles(onSelect:(MiniDiagnosticFunction)->Unit){
    MiniDiagnosticFunction.entries.chunked(2).forEach { pair ->
        Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(10.dp)) {
            pair.forEach { fn ->
                OutlinedCard(onClick={onSelect(fn)},modifier=Modifier.weight(1f).heightIn(min=152.dp).fillMaxHeight()) {
                    Column(Modifier.fillMaxWidth().padding(12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
                        MiniFunctionIcon(fn)
                        Text(fn.title,fontWeight=FontWeight.Bold)
                        Text(fn.subtitle,style=MaterialTheme.typography.bodySmall)
                        Text(when(fn){
                            MiniDiagnosticFunction.PARAMETERS -> "Демо · запись"
                            MiniDiagnosticFunction.ERRORS,MiniDiagnosticFunction.IDENTITY -> "Справка / офлайн"
                            else -> "В разработке"
                        },
                            style=MaterialTheme.typography.labelSmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
    }
}
@Composable
internal fun MiniFunctionStatus(fn:MiniDiagnosticFunction){
    val explanation=when(fn){
        MiniDiagnosticFunction.ERRORS -> "Доступен ручной разбор сохранённых ответов. Пока не подтверждён грузовой сеанс CDP+, живой список ошибок не формируется."
        MiniDiagnosticFunction.PARAMETERS -> "После проверки профиля ЭБУ здесь будут значения с единицами измерения, графики, время обновления и отметки недоступных параметров. Сейчас реальных данных нет."
        MiniDiagnosticFunction.CALIBRATION -> "Калибровки и адаптации требуют отдельного проверенного профиля, условий безопасности и подтверждения записи. Команды не реализованы."
        MiniDiagnosticFunction.ACTUATORS -> "Тесты исполнительных механизмов требуют точного профиля и контроля условий автомобиля. Команды не реализованы."
        MiniDiagnosticFunction.IDENTITY -> "Можно изучить справочный профиль и найти артикул. Автоматическая идентификация ЭБУ пока не подтверждена."
        MiniDiagnosticFunction.CLEAR -> "Сначала необходимо прочитать и сохранить фактические ошибки. Очистка требует проверенной команды для конкретного ЭБУ и отдельного подтверждения. Сейчас недоступна."
    }
    Card(Modifier.fillMaxWidth()){
        Column(Modifier.padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text(fn.title,style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
            Text("Живой сеанс ЭБУ не открыт",color=MaterialTheme.colorScheme.primary)
            Text(explanation)
        }
    }
}

@Composable
internal fun MiniHomeDashboard(vehicle:String?,onDiagnostics:()->Unit,onArea:(MiniDiagnosticArea)->Unit,onHistory:()->Unit,onSettings:()->Unit){
    Text("Диагностика техники",style=MaterialTheme.typography.headlineSmall,fontWeight=FontWeight.Bold)
    Card(Modifier.fillMaxWidth(),shape=RoundedCornerShape(20.dp)){
        Column(verticalArrangement=Arrangement.spacedBy(0.dp)){
            Box(Modifier.fillMaxWidth().height(132.dp).clip(RoundedCornerShape(topStart=20.dp,topEnd=20.dp))){
                Image(painterResource(R.drawable.splash_truck),"Иллюстрация грузовика TrakSOS",
                    Modifier.fillMaxSize(),contentScale=ContentScale.Crop)
                Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(Color.Transparent,Color(0xDB11171E)))))
                Text("ГРУЗОВИКИ  /  ПРИЦЕПЫ",color=Color.White,
                    style=MaterialTheme.typography.labelLarge,fontWeight=FontWeight.Bold,
                    modifier=Modifier.align(Alignment.BottomStart).padding(16.dp))
            }
            Column(Modifier.fillMaxWidth().padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                Text(vehicle ?: "Выберите технику",style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
                Text("Подключите адаптер или откройте офлайн-справочник.",style=MaterialTheme.typography.bodyMedium)
                Button(onClick=onDiagnostics,modifier=Modifier.fillMaxWidth().heightIn(min=52.dp)){Text("Открыть диагностику")}
            }
        }
    }
    Text("Рабочие разделы",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.SemiBold)
    MiniDiagnosticArea.entries.chunked(2).forEach{pair->
        Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(10.dp)){
            pair.forEach{area->
                OutlinedCard(onClick={onArea(area)},modifier=Modifier.weight(1f).heightIn(min=126.dp).fillMaxHeight()){
                    Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                        MiniTechnicalLabel(when(area){
                            MiniDiagnosticArea.GENERAL -> "SCAN"
                            MiniDiagnosticArea.BLOCKS -> "ECU"
                            MiniDiagnosticArea.PARAMETERS -> "DATA"
                            MiniDiagnosticArea.REPORT -> "REPORT"
                        })
                        Text(when(area){
                            MiniDiagnosticArea.GENERAL -> "Общая диагностика"
                            MiniDiagnosticArea.BLOCKS -> "Ошибки по блокам"
                            MiniDiagnosticArea.PARAMETERS -> "Параметры"
                            MiniDiagnosticArea.REPORT -> "Отчёт"
                        },fontWeight=FontWeight.Bold)
                        Text(when(area){
                            MiniDiagnosticArea.GENERAL -> "Обзор состояния"
                            MiniDiagnosticArea.BLOCKS -> "Системы и коды"
                            MiniDiagnosticArea.PARAMETERS -> "Графики и запись"
                            MiniDiagnosticArea.REPORT -> "Результаты сеансов"
                        },style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
    }
    Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(10.dp)){
        OutlinedCard(onClick=onHistory,modifier=Modifier.weight(1f).heightIn(min=116.dp).fillMaxHeight()){
            Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                MiniNavIcon(MiniMobileTab.HISTORY)
                Text("История",fontWeight=FontWeight.Bold)
                Text("Отчёты и записи",style=MaterialTheme.typography.bodySmall)
            }
        }
        OutlinedCard(onClick=onSettings,modifier=Modifier.weight(1f).heightIn(min=116.dp).fillMaxHeight()){
            Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                MiniNavIcon(MiniMobileTab.SETTINGS)
                Text("Настройки",fontWeight=FontWeight.Bold)
                Text("Адаптер и офлайн-база",style=MaterialTheme.typography.bodySmall)
            }
        }
    }
}
@Composable
internal fun MiniSystemTiles(kind:VehicleKind,maker:String?,enabled:Boolean,onSelect:(TruckSystem)->Unit){
    MiniMobileFlow.systems(kind).chunked(2).forEach{pair->
        Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(10.dp)){
            pair.forEach{system->
                OutlinedCard(onClick={onSelect(system)},enabled=enabled,modifier=Modifier.weight(1f).heightIn(min=104.dp).fillMaxHeight()){
                    Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
                        MiniSystemSymbol(system)
                        Text(system.title,fontWeight=FontWeight.Bold)
                        MiniOemBlockLabels.hint(maker,system)?.let{Text(it,style=MaterialTheme.typography.bodySmall)}
                    }
                }
            }
            if(pair.size==1)Spacer(Modifier.weight(1f))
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
