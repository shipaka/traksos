package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

// Search is opt-in. The original captured code and status remain unchanged.
// User selects one exact export row after checking the actual ECU/format.
@Composable
internal fun MiniLinkedReferenceSearch(originalCode: String) {
    var open by remember(originalCode) { mutableStateOf(false) }
    TextButton(onClick = { open = !open }) {
        Text(if (open) "Скрыть поиск в справочниках" else "Найти код во всех справочниках")
    }
    if (!open) return
    var query by remember(originalCode) {
        mutableStateOf(MiniLinkedReferenceIndex.initialCode(originalCode).take(64))
    }
    var selected by remember(query) { mutableStateOf<TruckReferenceExportRow?>(null) }
    var page by remember(query) { mutableIntStateOf(0) }
    val loaded by produceState<Pair<String,Result<List<TruckReferenceExportRow>>>?>(null,query){
        value=null
        val currentQuery=query
        value=currentQuery to withContext(Dispatchers.Default){runCatching{MiniLinkedReferenceIndex.bundled.candidates(currentQuery)}}
    }
    Text("Совпадение текста не подтверждает блок, формат или применимость. Сверьте маркировку ЭБУ и формат исходного отчёта. Выбор не изменяет диагностическую запись.")
    OutlinedTextField(query, { query = it.take(64) }, modifier = Modifier.fillMaxWidth(),
        label = { Text("Полный код в формате справочника") }, singleLine = true)
    val result=loaded?.takeIf{it.first==query}?.second
    if(result==null){
        MiniLoadingLine()
        Text("Поиск по встроенной базе…",style=MaterialTheme.typography.bodySmall)
        return
    }
    if(result.isFailure){
        MiniEmptyState("Справочник недоступен","Не удалось загрузить индекс. Повторите поиск позже.")
        return
    }
    val hits=result.getOrThrow()
    Text("Совпадений: " + hits.size)
    if (hits.isEmpty()) Text("Точного текста нет. Проверьте формат; неизвестная ошибка остаётся неизвестной.")
    hits.drop(page * 12).take(12).forEach { row ->
        OutlinedCard(onClick = { selected = row }, modifier = Modifier.fillMaxWidth()) {
            Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(row.family, style = MaterialTheme.typography.titleSmall)
                Text(row.format + " · " + row.code)
                Text(row.scope, style = MaterialTheme.typography.bodySmall)
            }
        }
    }
    if (hits.size > 12) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(onClick = { page-- }, enabled = page > 0) { Text("Назад") }
            OutlinedButton(onClick = { page++ }, enabled = (page + 1) * 12 < hits.size) { Text("Далее") }
        }
        Text("Страница " + (page + 1) + " / " + ((hits.size + 11) / 12))
    }
    selected?.let { row ->
        val key = remember(row) { MiniLinkedReferenceIndex.repairKey(row) }
        val repair = remember(row) { if (key == null) null else MiniRepairSnapshotBridge.forRow(row) }
        HorizontalDivider()
        Text("Выбранная справочная запись: " + row.family, style = MaterialTheme.typography.titleMedium)
        Text(row.description)
        Text(row.scope)
        Text("Источник: " + row.source, style = MaterialTheme.typography.bodySmall)
        if (key == null) Text("Частичные или наблюдательные данные: точный диагноз и инструкция не установлены.")
        else {
            MiniRepairDetails(repair)
            MiniDownloadedRepairSupplement(key, repair)
        }
    }
}
