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
internal fun MiniLinkedReferenceSearch(originalCode: String, standalone: Boolean = false) {
    var open by remember(originalCode) { mutableStateOf(standalone) }
    if (!standalone) TextButton(onClick = { open = !open }) {
        Text(if (open) "Скрыть поиск в справочниках" else "Найти код во всех справочниках")
    }
    if (!open) return
    var query by remember(originalCode) {
        mutableStateOf(MiniLinkedReferenceIndex.initialCode(originalCode).take(64))
    }
    var searchMode by remember(originalCode){mutableIntStateOf(0)}
    var selectedFamily by remember(query,searchMode){mutableStateOf<String?>(null)}
    var selectedFormat by remember(query,searchMode,selectedFamily){mutableStateOf<String?>(null)}
    var selected by remember(query,searchMode,selectedFamily,selectedFormat) { mutableStateOf<TruckReferenceExportRow?>(null) }
    var page by remember(query,searchMode,selectedFamily,selectedFormat) { mutableIntStateOf(0) }
    val loaded by produceState<Pair<Pair<String,Int>,Result<List<TruckReferenceExportRow>>>?>(null,query,searchMode){
        value=null
        val currentQuery=query
        val currentMode=searchMode
        value=(currentQuery to currentMode) to withContext(Dispatchers.Default){runCatching{
            when(currentMode){
                1->MiniShacmanCodeCandidates.bundled.pair(currentQuery)
                2->MiniShacmanCodeCandidates.bundled.manufacturer(currentQuery)
                3->MiniLinkedReferenceIndex.bundled.textCandidates(currentQuery)
                else->MiniLinkedReferenceIndex.bundled.candidates(currentQuery)
            }
        }}
    }
    Text("Совпадение текста не подтверждает блок, формат или применимость. Сверьте маркировку ЭБУ и формат исходного отчёта. Выбор не изменяет диагностическую запись.")
    (listOf("Точное совпадение полного кода","SHACMAN / агрегаты: SPN и FMI","SHACMAN / агрегаты: заводской DTC") + if(standalone) listOf("По названию, описанию или семейству") else emptyList()).forEachIndexed{i,label->
        Row{
            RadioButton(selected=searchMode==i,onClick={searchMode=i})
            Text(label,style=MaterialTheme.typography.bodySmall)
        }
    }
    if(searchMode!=0)Text("Поиск кандидатов, а не автоматическая расшифровка. Сравните контроллер, полный код и источник.",style=MaterialTheme.typography.bodySmall)
    OutlinedTextField(query, { query = it.take(64) }, modifier = Modifier.fillMaxWidth(),
        label = { Text(when(searchMode){1->"SPN 157 FMI 4";2->"P0192";3->"Название или описание";else->"Полный код в формате справочника"}) }, singleLine = true)
    val result=loaded?.takeIf{it.first==(query to searchMode)}?.second
    if(result==null){
        MiniLoadingLine()
        Text("Поиск по встроенной базе…",style=MaterialTheme.typography.bodySmall)
        return
    }
    if(result.isFailure){
        MiniEmptyState("Справочник недоступен","Не удалось загрузить индекс. Повторите поиск позже.")
        return
    }
    val allHits=result.getOrThrow()
    val families=remember(allHits){allHits.map{it.family}.distinct().sorted()}
    val familyHits=remember(allHits,selectedFamily){if(selectedFamily==null)allHits else allHits.filter{it.family==selectedFamily}}
    val formats=remember(familyHits){familyHits.map{it.format}.distinct().sorted()}
    val hits=remember(familyHits,selectedFormat){if(selectedFormat==null)familyHits else familyHits.filter{it.format==selectedFormat}}
    if((standalone||searchMode!=0)&&families.size>1){
        var expanded by remember(query,searchMode){mutableStateOf(false)}
        Text("Совпадения в "+families.size+" справочниках. Выберите семейство только после сверки ЭБУ.",style=MaterialTheme.typography.bodySmall)
        Box{
            OutlinedButton(onClick={expanded=true},modifier=Modifier.fillMaxWidth()){
                Text(selectedFamily?: "Все семейства ЭБУ")
            }
            DropdownMenu(expanded=expanded,onDismissRequest={expanded=false}){
                DropdownMenuItem(text={Text("Все семейства ЭБУ")},onClick={selectedFamily=null;expanded=false})
                families.forEach{family->
                    DropdownMenuItem(text={Text(family)},onClick={selectedFamily=family;expanded=false})
                }
            }
        }
    }
    if(standalone&&formats.size>1){
        var expanded by remember(query,searchMode,selectedFamily){mutableStateOf(false)}
        Box{
            OutlinedButton(onClick={expanded=true},modifier=Modifier.fillMaxWidth()){Text(selectedFormat?:"Все форматы кодов")}
            DropdownMenu(expanded=expanded,onDismissRequest={expanded=false}){
                DropdownMenuItem(text={Text("Все форматы кодов")},onClick={selectedFormat=null;expanded=false})
                formats.forEach{format->DropdownMenuItem(text={Text(format)},onClick={selectedFormat=format;expanded=false})}
            }
        }
    }
    Text("Совпадений: " + hits.size + if(hits.size!=allHits.size)" из "+allHits.size else "")
    if (hits.isEmpty()) Text("Совпадений в выбранном режиме нет. Проверьте формат; неизвестная ошибка остаётся неизвестной.")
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
        if(standalone){
            HorizontalDivider()
            Text(row.family,style=MaterialTheme.typography.titleMedium)
            Text(row.format+" · "+row.code)
            Text(row.description)
            Text(row.scope)
            Text("Сверьте применимость и обозначение ЭБУ. Это краткая справочная запись.")
            return@let
        }
        val key = remember(row) { MiniLinkedReferenceIndex.repairKey(row) }
        val repair = remember(row) { if (key == null) null else MiniRepairSnapshotBridge.forRow(row) }
        HorizontalDivider()
        Text("Выбранная справочная запись: " + row.family, style = MaterialTheme.typography.titleMedium)
        Text(row.description)
        Text(row.scope)
        Text("Источник: " + row.source, style = MaterialTheme.typography.bodySmall)
        if (key == null) Text("Частичные или наблюдательные данные: точный диагноз и инструкция не установлены.")
        else {
            val notes=ShacmanRepairAudit.notes(row,repair)
            if(notes.isNotEmpty()){
                Text("Полнота данных",style=MaterialTheme.typography.titleSmall)
                notes.forEach{Text(it,style=MaterialTheme.typography.bodySmall)}
            }
            MiniRepairDetails(repair)
            MiniDownloadedRepairSupplement(key, repair)
        }
    }
}
