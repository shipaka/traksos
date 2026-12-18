package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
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

@Composable
internal fun MiniEbs136ReferencePanel(make: String, model: String) {
    val scope = MiniEbs136Reference.scope(make, model) ?: return
    var expanded by remember(scope) { mutableStateOf(false) }
    var confirmedYear by remember(scope) { mutableStateOf(false) }
    var axles by remember(scope) { mutableStateOf<String?>(null) }

    OutlinedButton(onClick = { expanded = !expanded },
        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("traksos_mini_ebs136")) {
        Text(if (expanded) "Свернуть варианты EBS" else "MID 136: варианты тормозов")
    }
    if (!expanded) return
    Column {
        Text("Краткая справка. Не определяет установленный блок и не меняет подключение.")
        Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox(checked = confirmedYear, onCheckedChange = {
                confirmedYear = it
                if (!it) axles = null
            }, modifier = Modifier.testTag("traksos_mini_ebs136_modelyear"))
            Text("Подтверждён модельный год 2009")
        }
        if (!confirmedYear) return@Column
        Text("Уточните колёсную формулу", style = MaterialTheme.typography.titleSmall)
        MiniEbs136Reference.axleOptions(scope, true).forEach { option ->
            OutlinedButton(onClick = { axles = if (axles == option) null else option },
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
                Text((if (axles == option) "✓ " else "") + option)
            }
        }
        val choices = MiniEbs136Reference.variants(scope, true, axles)
        Text("Справочные варианты: ${choices.size}. Сверьте исполнение по маркировке блока.")
        choices.forEach { variant -> Text(variant.label) }
    }
}
