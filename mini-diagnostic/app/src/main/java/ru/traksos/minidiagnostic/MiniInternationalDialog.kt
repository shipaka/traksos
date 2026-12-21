package ru.traksos.minidiagnostic

import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp


@Composable
internal fun MiniNinePinDialog(choice:MiniNinePinRead,enabled:Boolean,
                                    close:()->Unit,confirm:(Boolean,Boolean)->Unit){
    var vehicle by remember(choice){mutableStateOf(false)}
    var cable by remember(choice){mutableStateOf(false)}
    AlertDialog(onDismissRequest=close,title={Text("Проверка подключения")},
        text={Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(12.dp)){
            Text(choice.vehicle.label,fontWeight=FontWeight.Bold)
            Text(if(choice.lineCount==2)"Mini проверит две сети по очереди." else "Mini проверит одну сеть по схеме выбранной машины.")
            Text("Сверьте оба условия с документацией. Если данных нет, выберите «Не уверен».")
            Row(verticalAlignment=androidx.compose.ui.Alignment.CenterVertically){
                Checkbox(checked=vehicle,onCheckedChange={vehicle=it},enabled=enabled)
                Text(choice.vehicleCheck)
            }
            Row(verticalAlignment=androidx.compose.ui.Alignment.CenterVertically){
                Checkbox(checked=cable,onCheckedChange={cable=it},enabled=enabled)
                Text(choice.cableCheck)
            }
            Text(miniReadSafety,style=MaterialTheme.typography.bodySmall)
        }},
        confirmButton={Button(enabled=enabled && vehicle && cable,onClick={confirm(vehicle,cable)}){Text("Читать машину")}},
        dismissButton={TextButton(onClick=close){Text("Не уверен")}})
}
