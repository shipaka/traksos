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
internal fun MiniInternationalDialog(choice:MiniInternationalRead,enabled:Boolean,
                                    close:()->Unit,confirm:(Boolean,Boolean)->Unit){
    var vehicle by remember(choice){mutableStateOf(false)}
    var cable by remember(choice){mutableStateOf(false)}
    AlertDialog(onDismissRequest=close,title={Text("Проверка подключения")},
        text={Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(12.dp)){
            Text(choice.vehicle.label,fontWeight=FontWeight.Bold)
            Text("Mini проверит две сети по очереди. Если нет данных о машине или переходнике, выберите «Не уверен».")
            Row(verticalAlignment=androidx.compose.ui.Alignment.CenterVertically){
                Checkbox(checked=vehicle,onCheckedChange={vehicle=it},enabled=enabled)
                Text("В заводской комплектации указан код "+choice.feature+" и на машине зелёный разъём на 9 контактов.")
            }
            Row(verticalAlignment=androidx.compose.ui.Alignment.CenterVertically){
                Checkbox(checked=cable,onCheckedChange={cable=it},enabled=enabled)
                Text("Проверен совместимый с CDP+ пассивный переходник на две линии. По его схеме C/D идут на 6/14, H/J на 3/11 соответственно.")
            }
            Text(miniReadSafety,style=MaterialTheme.typography.bodySmall)
        }},
        confirmButton={Button(enabled=enabled && vehicle && cable,onClick={confirm(vehicle,cable)}){Text("Читать машину")}},
        dismissButton={TextButton(onClick=close){Text("Не уверен")}})
}
