package ru.traksos.minidiagnostic

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

internal enum class MiniMobileTab(val title:String) {
    DIAGNOSTICS("Диагностика"), HISTORY("История"), SETTINGS("Настройки")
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
internal fun MiniNavIcon(tab:MiniMobileTab){
    val color=MaterialTheme.colorScheme.onSurface
    Canvas(Modifier.size(24.dp)){
        val w=size.width; val h=size.height; val stroke=2.dp.toPx()
        when(tab){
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
    NavigationBar {
        MiniMobileTab.entries.forEach { tab ->
            NavigationBarItem(selected=selected==tab,onClick={onSelect(tab)},enabled=enabled,
                icon={MiniNavIcon(tab)},label={Text(tab.title,maxLines=1)})
        }
    }
}
@Composable
internal fun MiniFunctionTiles(onSelect:(MiniDiagnosticFunction)->Unit){
    MiniDiagnosticFunction.entries.chunked(2).forEach { pair ->
        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(10.dp)) {
            pair.forEach { fn ->
                OutlinedCard(onClick={onSelect(fn)},modifier=Modifier.weight(1f).heightIn(min=152.dp)) {
                    Column(Modifier.fillMaxWidth().padding(12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
                        Text(fn.icon,color=MaterialTheme.colorScheme.primary,style=MaterialTheme.typography.headlineMedium)
                        Text(fn.title,fontWeight=FontWeight.Bold)
                        Text(fn.subtitle,style=MaterialTheme.typography.bodySmall)
                        Text(if(fn==MiniDiagnosticFunction.ERRORS || fn==MiniDiagnosticFunction.IDENTITY) "Справка / офлайн" else "В разработке",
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
