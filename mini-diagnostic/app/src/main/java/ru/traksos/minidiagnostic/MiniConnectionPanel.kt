package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier

@Composable
internal fun MiniConnectionPanel(enabled:Boolean) {
    var show by remember { mutableStateOf(false) }
    TextButton(onClick={show=!show},enabled=enabled) {
        Text(if(show) "Скрыть сверку открытия" else "Сверить открытие Scania по записи")
    }
    if(!show)return
    var rows by remember { mutableStateOf(emptyList<String>()) }
    var tx by remember { mutableStateOf("") }
    var ack by remember { mutableStateOf("") }
    var idTx by remember { mutableStateOf("") }
    var idRx by remember { mutableStateOf("") }
    Text("Вставьте строки одного сеанса по порядку. Совпадение маршрута не определяет профиль однозначно. Данные не отправляются.")
    MiniTextImportButton("Открыть индекс Mini-528.txt",32768,enabled,
        validate={try { MiniConnectionReview.parse(it); true } catch(_:IllegalArgumentException){false}}) {
        rows=MiniConnectionReview.parse(it)
    }
    if(rows.isNotEmpty()) Text("Профилей "+rows.distinctBy{it.substringBefore('\t')}.size+" · строк "+rows.size)
    OutlinedTextField(tx,{tx=it},label={Text("Открытие TX")},modifier=Modifier.fillMaxWidth())
    OutlinedTextField(ack,{ack=it},label={Text("Ответ адаптера RX")},modifier=Modifier.fillMaxWidth())
    OutlinedTextField(idTx,{idTx=it},label={Text("Идентификация TX")},modifier=Modifier.fillMaxWidth())
    OutlinedTextField(idRx,{idRx=it},label={Text("Идентификация RX")},modifier=Modifier.fillMaxWidth())
    if(tx.isNotBlank())Text(remember(rows,tx,ack,idTx,idRx) {
        MiniConnectionReview.review(rows,tx.trim(),ack.trim(),idTx.trim(),idRx.trim())
    })
}
