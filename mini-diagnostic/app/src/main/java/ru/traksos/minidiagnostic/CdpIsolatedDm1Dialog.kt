package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp

@Composable
internal fun CdpIsolatedDm1Dialog(onDismiss: () -> Unit, onStart: (CdpIsolatedDm1) -> Unit) {
    var selected by remember { mutableStateOf<CdpIsolatedDm1?>(null) }
    var confirmed by remember(selected) { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { MiniConnectionDialogTitle("Проверка CAN на стенде") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                Text("Только CDP+ 3200/3201 и изолированный симулятор J1939. Открытие канала уже отправляет запрос DM1. Проверяется одна пара на одной скорости.")
                Column(Modifier.selectableGroup()) {
                    CdpIsolatedDm1.entries.forEach { option ->
                        Row(
                            Modifier.fillMaxWidth().heightIn(min = 48.dp)
                                .selectable(selected == option, role = Role.RadioButton, onClick = { selected = option }),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            RadioButton(selected == option, onClick = null)
                            Spacer(Modifier.width(10.dp))
                            Text(option.label)
                        }
                    }
                }
                if (selected != null) WorkshopCheck(
                    "Автомобиль и реальный ЭБУ отключены. Контакты и скорость симулятора проверены.",
                    confirmed
                ) { confirmed = it }
            }
        },
        confirmButton = {
            TextButton(enabled = selected != null && confirmed, onClick = {
                if (confirmed) selected?.let(onStart)
            }) { Text("Проверить DM1") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Отмена") } }
    )
}
