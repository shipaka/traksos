package ru.traksos.minidiagnostic

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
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
// Only the currently selected adapter's foreground service is authoritative for
// live transport state. A historical diagnostic report is not a link state.
internal enum class MiniLiveSppState { NONE, CONNECTING, RECONNECTING, FAILED;
    companion object {
        fun from(phase:MiniSppPhase,sameDevice:Boolean,attempt:Int,retryPending:Boolean):MiniLiveSppState {
            if(!sameDevice)return NONE
            return when(phase){
                MiniSppPhase.CONNECTING -> if(retryPending || attempt>0) RECONNECTING else CONNECTING
                MiniSppPhase.FAILED -> FAILED
                else -> NONE
            }
        }
    }
}
internal data class MiniConnectionUi(
    val adapter:String,val link:String,val ecu:String,val hint:String,
    val tone:MiniConnectionTone,val details:String="",val historical:Boolean=false,val retainedLink:Boolean=false,
    val bluetoothHealth:MiniBluetoothHealth=MiniBluetoothHealth.UNKNOWN,
    val transportBlocked:Boolean=false,val liveSpp:MiniLiveSppState=MiniLiveSppState.NONE,
    val syncPending:Boolean=false
)
internal object MiniConnectionStatus {
    const val SYNC_NOTICE="Bluetooth сохранён. Повторите чтение J1939: сначала будет проверена готовность адаптера."
    // A previous bench result is evidence, never an open connection.
    // No persistent real ECU session exists in this build.
    fun derive(adapter:MiniAdapterKind?, health:MiniBluetoothHealth, selected:Boolean,
        bench:MiniBenchState, probing:Boolean, sppOpened:Boolean,
        detail:String, journalWarning:String, demo:Boolean=false, retainedLink:Boolean=false,
        transportBlocked:Boolean=false,liveSpp:MiniLiveSppState=MiniLiveSppState.NONE,syncPending:Boolean=false):MiniConnectionUi {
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
            MiniConnectionUi(name,link,ecu,hint,tone,detail,historical,bluetoothHealth=health)
        if(transportBlocked)return ui("Отключение не подтверждено",MiniSppTransportFence.CLOSE_UNCONFIRMED,
            MiniConnectionTone.ERROR).copy(transportBlocked=true)
        if(failure!=null)return ui("Не подключён",failure,MiniConnectionTone.ERROR)
        if(health==MiniBluetoothHealth.UNKNOWN)return ui("Не подтверждён","Проверяем состояние Bluetooth",MiniConnectionTone.NEUTRAL)
        // A service transition must not be masked by a previous successful or
        // failed read. Never turn RFCOMM recovery into an established ECU session.
        if(adapter==MiniAdapterKind.AUTOCOM && selected && liveSpp!=MiniLiveSppState.NONE){
            if(journalWarning.isNotBlank())return ui("Не подключён",journalWarning,MiniConnectionTone.ERROR)
            return when(liveSpp){
                MiniLiveSppState.CONNECTING -> ui("Проверка соединения…","Подключаем адаптер",MiniConnectionTone.WORKING)
                MiniLiveSppState.RECONNECTING -> ui("Восстановление связи","Восстанавливаем Bluetooth",MiniConnectionTone.WORKING)
                MiniLiveSppState.FAILED -> ui("Не подключён","Адаптер не отвечает · проверьте питание и Bluetooth",MiniConnectionTone.ERROR)
                MiniLiveSppState.NONE -> error("Unreachable live SPP state")
            }.copy(liveSpp=liveSpp)
        }
        if(retainedLink && !probing && sppOpened && selected && adapter==MiniAdapterKind.AUTOCOM)
            return ui("Bluetooth подключён",when{
                journalWarning.isNotBlank() -> journalWarning
                syncPending -> SYNC_NOTICE
                else -> "Канал открыт · ЭБУ не подключён"
            },MiniConnectionTone.OPEN).copy(retainedLink=true,syncPending=syncPending)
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
        transportBlocked -> link
        retainedLink -> "Bluetooth подключён"
        liveSpp==MiniLiveSppState.RECONNECTING -> "Восстановление связи"
        tone==MiniConnectionTone.OPEN || tone==MiniConnectionTone.WORKING -> "Проверка связи"
        link=="Не подтверждён" -> "Не подтверждён"
        else -> "Не подключён"
    }
    val shortHint=when{
        transportBlocked -> hint
        retainedLink -> hint
        liveSpp==MiniLiveSppState.RECONNECTING -> hint
        tone==MiniConnectionTone.ERROR && hint.contains("журнал",ignoreCase=true) -> "Не удалось сохранить журнал. Откройте историю."
        tone==MiniConnectionTone.ERROR && hint in listOf("Bluetooth выключен","Нет разрешения Bluetooth","Bluetooth недоступен","Сопряжение потеряно") -> hint
        tone==MiniConnectionTone.ERROR -> "Адаптер не отвечает · проверьте питание и Bluetooth"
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
    val adapterState=if(transportBlocked) "Подключения заблокированы" else if(retainedLink && syncPending) "Нужна проверка" else if(retainedLink) "Подключён"
    else if(liveSpp==MiniLiveSppState.RECONNECTING) "Восстановление связи" else when(tone){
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
internal data class MiniConnectionStages(val phone:String,val adapter:String,val vehicle:String)
internal fun MiniConnectionUi.stages():MiniConnectionStages {
    val labels=compactLabels()
    val phone=when(bluetoothHealth){
        MiniBluetoothHealth.READY, MiniBluetoothHealth.PAIRING_LOST -> "Включён"
        MiniBluetoothHealth.OFF -> "Выключен"
        MiniBluetoothHealth.PERMISSION_REQUIRED -> "Нужно разрешение"
        MiniBluetoothHealth.UNSUPPORTED -> "Недоступен"
        MiniBluetoothHealth.UNKNOWN -> "Проверяем"
    }
    val adapterState=if(adapter=="Адаптер не выбран") "Не выбран" else adapter+" · "+labels.adapter.lowercase()
    val vehicle=if(labels.ecu.startsWith("Демо")) labels.ecu else "Связь не подтверждена"
    return MiniConnectionStages(phone,adapterState,vehicle)
}
internal fun miniConnectionShowIcons(widthDp:Float,fontScale:Float):Boolean =
    widthDp/fontScale.coerceAtLeast(1f)>=300f
internal fun MiniConnectionUi.narrowHeadline():String = if(transportBlocked) "Bluetooth · отключение не подтверждено" else when(bluetoothHealth){
    MiniBluetoothHealth.PERMISSION_REQUIRED -> "Bluetooth · нужно разрешение"
    MiniBluetoothHealth.OFF -> "Bluetooth выключен"
    MiniBluetoothHealth.UNSUPPORTED -> "Bluetooth недоступен"
    MiniBluetoothHealth.PAIRING_LOST -> "Bluetooth · сопряжение потеряно"
    else -> when {
        retainedLink && syncPending -> "Bluetooth подключён · нужна проверка"
        retainedLink -> "Bluetooth подключён"
        bluetoothHealth==MiniBluetoothHealth.READY && tone==MiniConnectionTone.ERROR ->
            "Bluetooth включён · адаптер без связи"
        else -> "Bluetooth · "+compactLabels().adapter.lowercase()
    }
}
internal fun miniCanSearchBluetooth(permission:Boolean,health:MiniBluetoothHealth,blocked:Boolean):Boolean =
    permission&&!blocked&&health in setOf(MiniBluetoothHealth.READY,MiniBluetoothHealth.PAIRING_LOST)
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
        Surface(color=MaterialTheme.colorScheme.surface,tonalElevation=0.dp,modifier=Modifier.fillMaxWidth()){
            BoxWithConstraints(Modifier.fillMaxWidth()){
                val wide=miniConnectionShowIcons(maxWidth.value,LocalDensity.current.fontScale)
                val stages=ui.stages()
                val action=Modifier.fillMaxWidth().clickable(enabled=onDetails!=null,onClickLabel="Состояние соединения"){onDetails?.invoke()}
                    .heightIn(min=48.dp).padding(horizontal=16.dp,vertical=8.dp)
                Column(Modifier.fillMaxWidth()){
                    if(wide){
                        Row(action,horizontalArrangement=Arrangement.spacedBy(12.dp)){
                            MiniStageText("Bluetooth",stages.phone,Modifier.weight(1f),ecuColor)
                            MiniStageText("Адаптер",stages.adapter,Modifier.weight(1.3f),color)
                            MiniStageText("Блок машины",stages.vehicle,Modifier.weight(1.2f),ecuColor)
                            if(onDetails!=null)Text("›",color=ecuColor,style=MaterialTheme.typography.titleLarge)
                        }
                    }else{
                        Row(action,horizontalArrangement=Arrangement.spacedBy(8.dp),verticalAlignment=Alignment.CenterVertically){
                            Text(ui.narrowHeadline(),modifier=Modifier.weight(1f),style=MaterialTheme.typography.labelLarge,
                                color=color,maxLines=2,overflow=TextOverflow.Ellipsis)
                            if(onDetails!=null)Text("›",color=ecuColor,style=MaterialTheme.typography.titleLarge)
                        }
                    }
                    val journalNotice=ui.hint.contains("журнал",ignoreCase=true)&&
                        (ui.tone==MiniConnectionTone.ERROR||ui.retainedLink)
                    if(ui.transportBlocked||journalNotice||ui.syncPending||wide&&ui.hint!="Нет разрешения Bluetooth"&&(ui.tone==MiniConnectionTone.ERROR || ui.hint.startsWith("Выберите") ||
                        ui.link=="Не подтверждён"))Text(ui.hint,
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
private fun MiniStageText(title:String,value:String,modifier:Modifier,color:Color){
    Column(modifier){
        Text(title,fontWeight=FontWeight.Bold,style=MaterialTheme.typography.labelLarge)
        Text(value,color=color,style=MaterialTheme.typography.labelSmall)
    }
}
@Composable
internal fun MiniConnectionDialogTitle(title:String){
    Column(verticalArrangement=Arrangement.spacedBy(6.dp)){
        LocalMiniConnectionUi.current?.let{MiniConnectionBanner(it,compact=true)}
        Text(title,style=MaterialTheme.typography.titleLarge)
    }
}
