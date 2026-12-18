package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilterChip
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun MiniSuspension150ReferencePanel(make: String, model: String) {
    val scope = MiniEngine128Reference.scope(make, model) ?: return
    var expanded by remember(scope) { mutableStateOf(false) }
    var year by remember(scope) { mutableStateOf(false) }
    var axles by remember(scope) { mutableStateOf<String?>(null) }
    var layout by remember(scope) { mutableStateOf<MiniSuspension150Reference.Layout?>(null) }
    var sensors by remember(scope) { mutableStateOf<Int?>(null) }

    OutlinedButton(onClick = { expanded = !expanded },
        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("traksos_mini_suspension150")) {
        Text(if (expanded) "Свернуть варианты подвески" else "MID 150: варианты пневмоподвески")
    }
    if (!expanded) return
    Column {
        Text("Краткая справка. Не определяет установленный блок и не меняет подключение.")
        Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox(checked = year, onCheckedChange = {
                year = it
                if (!it) { axles = null; layout = null; sensors = null }
            }, modifier = Modifier.testTag("traksos_mini_suspension150_modelyear"))
            Text("Подтверждён модельный год 2009")
        }
        if (!year) return@Column
        Text("Колёсная формула")
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            MiniSuspension150Reference.axleOptions(scope, true).forEach { option ->
                FilterChip(selected = axles == option, onClick = { axles = if (axles == option) null else option },
                    label = { Text(option) }, modifier = Modifier.heightIn(min = 48.dp))
            }
        }
        Text("Тип подвески")
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            MiniSuspension150Reference.Layout.values().forEach { option ->
                FilterChip(selected = layout == option, onClick = { layout = if (layout == option) null else option },
                    label = { Text(option.label) }, modifier = Modifier.heightIn(min = 48.dp))
            }
        }
        if (scope == MiniEngine128Reference.Scope.RENAULT_PREMIUM_DXI) {
            Text("Число датчиков")
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf(1, 2).forEach { option ->
                    FilterChip(selected = sensors == option, onClick = { sensors = if (sensors == option) null else option },
                        label = { Text(if (option == 1) "1 датчик" else "2 датчика") },
                        modifier = Modifier.heightIn(min = 48.dp))
                }
            }
        }
        val choices = MiniSuspension150Reference.entries(scope, true, axles, layout, sensors)
        Text("Справочные варианты: ${choices.size}")
        when {
            choices.isEmpty() -> Text("Нет совпадений. Проверьте конфигурацию.")
            axles == null && layout == null && sensors == null -> Text("Выберите известный признак, чтобы увидеть варианты.")
            else -> choices.forEach { variant ->
                Text(listOf(variant.axles, variant.layout.label, variant.detail).filter(String::isNotBlank).joinToString(" · "))
            }
        }
    }
}
