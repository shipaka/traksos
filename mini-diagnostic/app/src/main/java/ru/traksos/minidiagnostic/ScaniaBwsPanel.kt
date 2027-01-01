package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties

/** No device, current session or adapter is passed to the reference panel. */
@Composable
internal fun ScaniaBwsEntry() {
    var open by remember { mutableStateOf(false) }
    OutlinedButton(onClick = { open = true }, modifier = Modifier.fillMaxWidth()) {
        Text("Номера ЭБУ и CAN надстройки Scania")
    }
    if (!open) return
    var bws by remember { mutableStateOf(false) }
    var query by remember { mutableStateOf("") }
    var period by remember { mutableStateOf("") }
    var power by remember { mutableStateOf("") }
    var raw by remember { mutableStateOf("") }
    Dialog(onDismissRequest = { open=false },properties=DialogProperties(usePlatformDefaultWidth=false)) {
        Surface(modifier=Modifier.fillMaxSize()) {
            Column(Modifier.fillMaxSize().systemBarsPadding().imePadding().padding(horizontal=14.dp)) {
                Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically) {
                    Text("Сверка по записи",Modifier.weight(1f),style=MaterialTheme.typography.titleLarge)
                    TextButton(onClick={open=false}){Text("Закрыть")}
                }
                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick={bws=false},enabled=bws,modifier=Modifier.weight(1f)){Text("Номер ЭБУ")}
                    OutlinedButton(onClick={bws=true},enabled=!bws,modifier=Modifier.weight(1f)){Text("Scania BWS")}
                }
                if (bws) {
                    val results = remember(raw) { ScaniaBwsIndex.review(raw) }
                    LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(9.dp)) {
                        item {
                            Text(ScaniaBwsIndex.warning,style=MaterialTheme.typography.bodyMedium)
                            OutlinedTextField(raw,{ if(it.length<=4096)raw=it },
                                label={Text("По одному ID или ID#данные в строке")},
                                placeholder={Text("18FEDA2E#01322AFFFFFFFFFF\n18FECA00")},
                                minLines=2,maxLines=5,modifier=Modifier.fillMaxWidth())
                            Text("Восемь HEX-цифр ID, после # ровно восемь байт. Первые 64 непустые строки. Без передачи.",style=MaterialTheme.typography.bodySmall)
                            if(raw.isNotEmpty())TextButton(onClick={raw=""}){Text("Очистить")}
                        }
                        items(results){ line -> SelectionContainer { Text(line) } }
                        item { Text("Адреса BWS · SA в HEX",style=MaterialTheme.typography.titleMedium) }
                        items(ScaniaBwsIndex.sources.toList()){ (sa,name) -> Text("0x$sa · $name") }
                        item { Text("Справочник ID · 11:90-01, выпуск 1",style=MaterialTheme.typography.titleMedium)
                            Text("Даты относятся к таблице сообщений изготовителя. Учитывайте завод сборки, номер шасси и комплектацию.",style=MaterialTheme.typography.bodySmall) }
                        items(ScaniaBwsIndex.messages){ r -> SelectionContainer { Text(r.text) } }
                    }
                } else {
                    val month = period.toIntOrNull()?.takeIf { period.length==6 && it%100 in 1..12 && it/100 in 1900..2099 }
                    val kw = power.toIntOrNull()
                    val rows = remember(query,month,kw,period) {
                        MiniEngineIdentity.filter(query,kw,month,period.isNotEmpty())
                    }
                    LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(9.dp)) {
                        item {
                            OutlinedTextField(query,{query=it.take(80)},label={Text("Артикул, ЭБУ или модель")},
                                singleLine=true,modifier=Modifier.fillMaxWidth())
                            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                                OutlinedTextField(power,{power=it.filter { c -> c in '0'..'9' }.take(4)},
                                    label={ Text("кВт") },singleLine=true,modifier=Modifier.weight(1f))
                                OutlinedTextField(period,{period=it.filter { c -> c in '0'..'9' }.take(6)},
                                    label={Text("ГГГГММ")},singleLine=true,modifier=Modifier.weight(1f))
                            }
                            Text("Мощность и месяц фильтруют только строки с данными Bosch. Артикулы справочные. Сверяйте шильдик и вариант машины.",style=MaterialTheme.typography.bodySmall)
                            if(period.isNotEmpty() && month==null)Text("Укажите год и месяц, например 201310.")
                            TextButton(onClick={query="";period="";power=""}){Text("Сбросить фильтры")}
                            if(rows.isEmpty())Text("По этим данным совпадений нет.")
                            else if(MiniEngineIdentity.exact(query).size>1)Text("Один номер встречается у нескольких блоков.")
                        }
                        items(rows) { (item,variants) ->
                            OutlinedCard(Modifier.fillMaxWidth()) {
                                Column(Modifier.padding(12.dp)) {
                                    Text(item.label,style=MaterialTheme.typography.titleMedium)
                                    SelectionContainer { Text(item.numbers.joinToString(" · "),style=MaterialTheme.typography.bodySmall) }
                                    Text(item.note)
                                    variants.forEach { v -> Text(v.model+" · "+v.kw+" кВт · "+v.period,style=MaterialTheme.typography.bodySmall) }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
