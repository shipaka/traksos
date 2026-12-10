package ru.traksos.minidiagnostic

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp

internal enum class MiniBluetoothHealth {
    UNKNOWN, READY, OFF, PERMISSION_REQUIRED, UNSUPPORTED, PAIRING_LOST
}
internal enum class MiniConnectionTone { NEUTRAL, WORKING, OPEN, ERROR }
internal data class MiniConnectionUi(
    val adapter:String,val link:String,val ecu:String,val hint:String,
    val tone:MiniConnectionTone,val details:String="",val historical:Boolean=false,val retainedLink:Boolean=false
)
internal object MiniConnectionStatus {
    // A previous bench result is evidence, never an open connection.
    // No persistent real ECU session exists in this build.
    fun derive(adapter:MiniAdapterKind?, health:MiniBluetoothHealth, selected:Boolean,
        bench:MiniBenchState, probing:Boolean, sppOpened:Boolean,
        detail:String, journalWarning:String, demo:Boolean=false, retainedLink:Boolean=false):MiniConnectionUi {
        val name=adapter?.title ?: "Адаптер не выбран"
        val ecu=if(demo)"ЭБУ: нет связи · ДЕМО" else "ЭБУ: не подключён"
        val failure=when(health){
            MiniBluetoothHealth.OFF -> "Bluetooth выключен"
            MiniBluetoothHealth.PERMISSION_REQUIRED -> "Нет разрешения Bluetooth"
            MiniBluetoothHealth.UNSUPPORTED -> "Bluetooth недоступен"
            MiniBluetoothHealth.PAIRING_LOST -> "Сопряжение потеряно"
            else -> null
        }
        fun ui(link:String,hint:String,tone:MiniConnectionTone,historical:Boolean=false)=
            MiniConnectionUi(name,link,ecu,hint,tone,detail,historical)
        if(failure!=null)return ui("Не подключён",failure,MiniConnectionTone.ERROR)
        if(health==MiniBluetoothHealth.UNKNOWN)return ui("Не подтверждён","Проверяем состояние Bluetooth",MiniConnectionTone.NEUTRAL)
        if(retainedLink && !probing && sppOpened && selected && adapter==MiniAdapterKind.AUTOCOM && bench.result?.outcome==MiniBenchOutcome.SPP_CONNECTED)
            return ui("Bluetooth подключён",if(journalWarning.isNotBlank())journalWarning else "Канал открыт · ЭБУ не подключён",MiniConnectionTone.OPEN).copy(retainedLink=true)
        if(probing && adapter==MiniAdapterKind.AUTOCOM && sppOpened)
            return ui("SPP открыт · проверка","Связь с ЭБУ не установлена",MiniConnectionTone.OPEN)
        if(probing || bench.phase==MiniBenchPhase.RUNNING)
            return ui("Проверка соединения…","Ожидание результата",MiniConnectionTone.WORKING)
        if(journalWarning.isNotBlank())
            return ui("Не подключён",journalWarning,MiniConnectionTone.ERROR)
        if(bench.result?.outcome==MiniBenchOutcome.FAILED)
            return ui("Не подключён",detail.lineSequence().firstOrNull{line ->
                listOf("Истекло время","Ошибка SPP","Ошибка соединения","Не удалось","Разрешение Bluetooth","Сопряжение потеряно","Остановлено:").any{line.startsWith(it)}
            }?.take(160) ?: "Ошибка последней проверки",MiniConnectionTone.ERROR,true)
        if(bench.result?.outcome==MiniBenchOutcome.CANCELLED)
            return ui("Не подключён","Проверка остановлена",MiniConnectionTone.NEUTRAL,true)
        if(bench.result!=null)
            return ui("Не подключён","Последняя проверка завершена · сеанс закрыт",MiniConnectionTone.NEUTRAL,true)
        if(adapter==MiniAdapterKind.AUTOCOM && !selected)
            return ui("Не подключён","Выберите сопряжённый адаптер",MiniConnectionTone.NEUTRAL)
        return ui("Не подключён","Готов к проверке связи",MiniConnectionTone.NEUTRAL)
    }
}
// Customer-facing projection: keep the technical evidence in the journal and
// in the explicitly opened research section, not in every screen header.
internal fun MiniConnectionUi.clientView():MiniConnectionUi {
    val shortLink=when{
        retainedLink -> "Bluetooth подключён"
        tone==MiniConnectionTone.OPEN || tone==MiniConnectionTone.WORKING -> "Проверка связи"
        link=="Не подтверждён" -> "Не подтверждён"
        else -> "Не подключён"
    }
    val shortHint=when{
        retainedLink -> hint
        tone==MiniConnectionTone.ERROR && hint.contains("журнал",ignoreCase=true) -> "Не удалось сохранить журнал. Откройте историю."
        tone==MiniConnectionTone.ERROR && hint in listOf("Bluetooth выключен","Нет разрешения Bluetooth","Bluetooth недоступен","Сопряжение потеряно") -> hint
        tone==MiniConnectionTone.ERROR -> "Проверьте питание адаптера и Bluetooth"
        tone==MiniConnectionTone.WORKING || tone==MiniConnectionTone.OPEN -> "Проверяем адаптер"
        historical && hint.contains("завершена") -> "Проверка завершена"
        historical && hint.contains("остановлена") -> "Проверка остановлена"
        hint.startsWith("Выберите") || link=="Не подтверждён" -> hint
        adapter=="Адаптер не выбран" -> "Выберите адаптер"
        else -> "Готов к подключению"
    }
    return copy(adapter=if(adapter.contains("ESP32"))"TrakSOS Mini" else if(adapter.contains("Autocom"))"Autocom / Delphi" else adapter,
        link=shortLink,hint=shortHint,details="")
}
// Compact status is readable without relying on color. A temporary transport
// probe or historical result never becomes an established ECU session.
internal data class MiniCompactConnectionLabels(val adapter:String,val ecu:String)
internal fun MiniConnectionUi.compactLabels():MiniCompactConnectionLabels {
    val adapterState=if(retainedLink) "Подключён" else when(tone){
        MiniConnectionTone.WORKING,MiniConnectionTone.OPEN -> "Проверка связи"
        MiniConnectionTone.ERROR -> "Нет связи"
        MiniConnectionTone.NEUTRAL -> if(link=="Не подтверждён")"Не подтверждён" else "Не подключён"
    }
    val ecuState=when{
        ecu.contains("ДЕМО: обрыв") -> "Демо · обрыв"
        ecu.contains("ДЕМО: восстановление") -> "Демо · восстановление"
        ecu.contains("ДЕМО: данные устарели") -> "Демо · устарели"
        ecu.contains("ДЕМО: данные поступают") -> "Демо · поток"
        ecu.contains("ДЕМО: ожидание") -> "Демо · ожидание"
        ecu.contains("ДЕМО") -> "Демо · нет связи"
        else -> "Не подключён"
    }
    return MiniCompactConnectionLabels(adapterState,ecuState)
}
internal fun miniConnectionShowIcons(widthDp:Float,fontScale:Float):Boolean =
    widthDp/fontScale.coerceAtLeast(1f)>=300f
internal val LocalMiniConnectionUi=compositionLocalOf<MiniConnectionUi?>{null}

@Composable
internal fun MiniConnectionBanner(ui:MiniConnectionUi,onDetails:(()->Unit)?=null,compact:Boolean=false){
    val color=when(ui.tone){
        MiniConnectionTone.NEUTRAL -> MaterialTheme.colorScheme.onSurfaceVariant
        MiniConnectionTone.WORKING -> MaterialTheme.colorScheme.primary
        MiniConnectionTone.OPEN -> Color(0xFF68D5A0)
        MiniConnectionTone.ERROR -> MaterialTheme.colorScheme.error
    }
    if(compact){
        val ecuColor=MaterialTheme.colorScheme.onSurfaceVariant
        val labels=ui.compactLabels()
        Surface(color=MaterialTheme.colorScheme.surface,tonalElevation=0.dp,modifier=Modifier.fillMaxWidth()){
            BoxWithConstraints(Modifier.fillMaxWidth()){
            val showIcons=miniConnectionShowIcons(maxWidth.value,LocalDensity.current.fontScale)
            Column(Modifier.fillMaxWidth()){
                Row(Modifier.fillMaxWidth().clickable(enabled=onDetails!=null){onDetails?.invoke()}
                    .heightIn(min=48.dp).padding(horizontal=16.dp,vertical=6.dp)
                    .semantics{contentDescription="VCI: "+ui.link+". "+ui.hint+". "+ui.ecu},
                    verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){
                    if(showIcons)Canvas(Modifier.size(20.dp)){
                        val w=size.width;val h=size.height;val sw=2.dp.toPx()
                        val c=Offset(w*.5f,h*.5f)
                        drawLine(color,Offset(c.x,h*.12f),Offset(c.x,h*.88f),sw)
                        drawLine(color,Offset(c.x,h*.12f),Offset(w*.79f,h*.36f),sw)
                        drawLine(color,Offset(w*.79f,h*.36f),Offset(w*.22f,h*.72f),sw)
                        drawLine(color,Offset(c.x,h*.88f),Offset(w*.79f,h*.64f),sw)
                        drawLine(color,Offset(w*.79f,h*.64f),Offset(w*.22f,h*.28f),sw)
                    }
                    Column(Modifier.weight(1f)){
                        Text("VCI",color=color,fontWeight=FontWeight.Bold,style=MaterialTheme.typography.labelLarge)
                        Text(labels.adapter,color=MaterialTheme.colorScheme.onSurfaceVariant,style=MaterialTheme.typography.labelSmall)
                    }
                    if(showIcons)Text("· · ·",color=ecuColor,style=MaterialTheme.typography.labelMedium)
                    if(showIcons)Canvas(Modifier.size(20.dp)){
                        val w=size.width;val h=size.height;val sw=1.5.dp.toPx()
                        drawRect(ecuColor,Offset(w*.22f,h*.22f),Size(w*.56f,h*.56f),style=Stroke(sw))
                        for(v in listOf(.34f,.5f,.66f)){
                            drawLine(ecuColor,Offset(w*v,h*.09f),Offset(w*v,h*.22f),sw)
                            drawLine(ecuColor,Offset(w*v,h*.78f),Offset(w*v,h*.91f),sw)
                            drawLine(ecuColor,Offset(w*.09f,h*v),Offset(w*.22f,h*v),sw)
                            drawLine(ecuColor,Offset(w*.78f,h*v),Offset(w*.91f,h*v),sw)
                        }
                    }
                    Column(Modifier.weight(1f)){
                        Text("ECU",color=ecuColor,fontWeight=FontWeight.Bold,style=MaterialTheme.typography.labelLarge)
                        Text(labels.ecu,color=ecuColor,style=MaterialTheme.typography.labelSmall)
                    }
                    if(onDetails!=null)Text("›",color=ecuColor,style=MaterialTheme.typography.titleLarge)
                }
                if(ui.tone==MiniConnectionTone.ERROR || ui.hint.startsWith("Выберите") ||
                    ui.link=="Не подтверждён" || (ui.retainedLink&&ui.hint.contains("журнал",ignoreCase=true)))Text(ui.hint,
                    modifier=Modifier.fillMaxWidth().padding(start=16.dp,end=16.dp,bottom=8.dp),
                    color=if(ui.tone==MiniConnectionTone.ERROR||ui.hint.contains("журнал",ignoreCase=true))MaterialTheme.colorScheme.error
                        else MaterialTheme.colorScheme.onSurfaceVariant,style=MaterialTheme.typography.labelSmall,
                    textAlign=TextAlign.Start)
                if(ui.tone==MiniConnectionTone.WORKING||(ui.tone==MiniConnectionTone.OPEN&&!ui.retainedLink))
                    MiniLoadingLine()
            }
            }
        }
        return
    }
    Surface(color=MaterialTheme.colorScheme.surface,tonalElevation=0.dp,modifier=Modifier.fillMaxWidth()){
        Column(Modifier.padding(horizontal=16.dp,vertical=6.dp),verticalArrangement=Arrangement.spacedBy(3.dp)){
            Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){
                Canvas(Modifier.size(10.dp)){drawCircle(color)}
                Text(ui.adapter+" · "+ui.link,modifier=Modifier.weight(1f),fontWeight=FontWeight.Bold,
                    style=MaterialTheme.typography.labelLarge,color=MaterialTheme.colorScheme.onSurface,maxLines=2,overflow=TextOverflow.Ellipsis)
                if(onDetails!=null)TextButton(onClick=onDetails,contentPadding=PaddingValues(horizontal=4.dp)){
                    Text("Статус",style=MaterialTheme.typography.labelMedium)
                }
            }
            Text(ui.ecu,style=MaterialTheme.typography.labelMedium,fontWeight=FontWeight.Medium)
            if(!compact || ui.tone==MiniConnectionTone.ERROR)
                Text(ui.hint,style=MaterialTheme.typography.bodySmall,color=color,maxLines=2,overflow=TextOverflow.Ellipsis)
        }
    }
}
@Composable
internal fun MiniConnectionDialogTitle(title:String){
    Column(verticalArrangement=Arrangement.spacedBy(6.dp)){
        LocalMiniConnectionUi.current?.let{MiniConnectionBanner(it,compact=true)}
        Text(title,style=MaterialTheme.typography.titleLarge)
    }
}

// On non-diagnostic tabs show a calm summary; full connection evidence remains available.
@Composable
internal fun MiniQuietConnectionStatus(ui:MiniConnectionUi,onDetails:()->Unit){
    TextButton(onClick=onDetails,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp),
        contentPadding=PaddingValues(horizontal=16.dp,vertical=4.dp)){
        Text("Bluetooth: "+ui.compactLabels().adapter+" · ЭБУ: "+ui.compactLabels().ecu,
            style=MaterialTheme.typography.labelMedium,color=MaterialTheme.colorScheme.onSurfaceVariant)
    }
}
