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
internal fun MiniEngine128ReferencePanel(make: String, model: String) {
    val scope = MiniEngine128Reference.scope(make, model) ?: return
    var expanded by remember(scope) { mutableStateOf(false) }
    var year by remember(scope) { mutableStateOf(false) }
    var clue by remember(scope) { mutableStateOf<MiniEngine128Reference.Clue?>(null) }

    OutlinedButton(onClick = { expanded = !expanded },
        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("traksos_mini_engine128")) {
        Text(if (expanded) "Свернуть варианты двигателя" else "MID 128: варианты двигателя")
    }
    if (!expanded) return
    Column {
        Text("Краткая справка. Не определяет установленный ЭБУ и не меняет подключение.")
        Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox(checked = year, onCheckedChange = {
                year = it
                if (!it) clue = null
            }, modifier = Modifier.testTag("traksos_mini_engine128_modelyear"))
            Text("Подтверждён модельный год 2009")
        }
        if (!year) return@Column
        Text("Уточните вариант, если он известен", style = MaterialTheme.typography.titleSmall)
        MiniEngine128Reference.clues(scope, true).forEach { option ->
            OutlinedButton(onClick = { clue = if (clue == option) null else option },
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
                Text((if (clue == option) "✓ " else "") + option.label)
            }
        }
        val choices = MiniEngine128Reference.entries(scope, true, clue)
        Text("Справочные варианты: ${choices.size}. Сверьте маркировку двигателя.")
        choices.forEach { variant -> Text(variant.label) }
    }
}
