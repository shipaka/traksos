package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

internal fun suggestedNetworkGroup(system:String)=when {
    system=="ENGINE" -> ExtraSnapshot.COMMON
    system.contains("BRAKE") || system in setOf("ABS","EBS") -> ExtraSnapshot.BRAKE
    system.contains("GEAR") || system.contains("TRANSMISSION") -> ExtraSnapshot.GEAR
    system.contains("SCR") || system.contains("AFTERTREATMENT") -> ExtraSnapshot.SCR
    system.contains("FUEL") -> ExtraSnapshot.FUEL
    system.contains("SUSPENSION") || system=="ECAS" -> ExtraSnapshot.SUSPENSION
    system.contains("RETARD") -> ExtraSnapshot.RETARDER
    system.contains("TIRE") || system=="TPMS" -> ExtraSnapshot.TIRES
    system.contains("STEER") -> ExtraSnapshot.STEER
    system.contains("TACHO") -> ExtraSnapshot.TACHO
    system.contains("HEATER") -> ExtraSnapshot.HEATER
    system.contains("LIGHT") -> ExtraSnapshot.LIGHTS
    system.contains("DOOR") -> ExtraSnapshot.DOORS
    system=="PTO" -> ExtraSnapshot.PTO
    else -> ExtraSnapshot.POWER
}

@Composable
internal fun LiveTruckCard(system:String,maker:String?,year:Int?,ready:Boolean,available:Boolean,
    manual:Boolean,addressed:Int,linkFree:Boolean,chooseYear:()->Unit,openAddressed:()->Unit,
    start:(ExtraSnapshot?)->Unit) {
    var expanded by remember(system,maker,year){ mutableStateOf(false) }
    var profile by remember(system,maker,year){ mutableStateOf(suggestedNetworkGroup(system)) }
    val enabled=ready && available && manual
    Text("Autocom · Bluetooth",style=MaterialTheme.typography.titleMedium)
    OutlinedButton(onClick=chooseYear,enabled=available){Text(year?.toString() ?: "Выбрать год выпуска")}
    if(!ready) Text("На шаге подключения выберите сопряжённый Autocom.")
    Text("J1939 опрашивает сеть. Выбранная система задаёт подсказку для параметров. Источники ответов определяются отдельно.")
    Button(onClick={start(null)},enabled=enabled,modifier=Modifier.fillMaxWidth().heightIn(min=50.dp)){
        Text("Прочитать активные ошибки J1939")
    }
    OutlinedButton(onClick={expanded=!expanded},enabled=available,modifier=Modifier.fillMaxWidth()){
        Text("Группа параметров · "+profile.title)
    }
    if(expanded) for(item in ExtraSnapshot.values()){
        if(item.sweep) continue
        if(item==ExtraSnapshot.SCANIA && !maker.equals("Scania",true)) continue
        TextButton(onClick={profile=item;expanded=false},enabled=available){Text(item.title)}
    }
    Text("PGN "+profile.keys.joinToString()+" · после чтения ошибок, один маршрут")
    Button(onClick={start(profile)},enabled=enabled,modifier=Modifier.fillMaxWidth().heightIn(min=50.dp)){
        Text("Прочитать ошибки и параметры")
    }
    OutlinedButton(onClick={start(ExtraSnapshot.FULL)},enabled=enabled,modifier=Modifier.fillMaxWidth().heightIn(min=50.dp)){
        Text("Ошибки и параметры J1939 · 27 групп")
    }
    OutlinedButton(onClick={start(ExtraSnapshot.EXTENDED)},enabled=enabled,modifier=Modifier.fillMaxWidth()){
        Text("Расширенный проход · 66 групп J1939")
    }
    if(addressed>0){
        if(!linkFree) Text("Для адресного опроса освободите соединение на шаге подключения.")
        OutlinedButton(onClick=openAddressed,enabled=enabled && linkFree,modifier=Modifier.fillMaxWidth()){
            Text("Выбрать адресный профиль · $addressed")
        }
    }else if(manual) Text("Для этой модели и года нет подтверждённого адресного профиля.")
}
