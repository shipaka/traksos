package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
internal fun MiniParameterPanel(enabled:Boolean) {
    var open by remember { mutableStateOf(false) }
    OutlinedButton(onClick={open=!open},enabled=enabled,modifier=Modifier.fillMaxWidth()) {
        Text(if(open) "Закрыть разбор параметров" else "Параметры Scania 94 и Isuzu по записи")
    }
    if(!open)return
    var fields by remember { mutableStateOf(emptyList<MiniParameterArchive.Field>()) }
    var query by remember { mutableStateOf("") }
    var tx by remember { mutableStateOf("") }
    var rx by remember { mutableStateOf("") }
    var page by remember { mutableStateOf(0) }
    var failed by remember { mutableStateOf(false) }
    MiniConnectionPanel(enabled)
    Text("Выберите таблицу MINI-PARAM-1 для Scania или Isuzu. Данные доступны до закрытия панели. Связь с машиной не требуется.")
    MiniParameterTableButton(enabled){data->
        fields=try{MiniParameterArchive.parse(data)}catch(_:IllegalArgumentException){emptyList()}
        failed=fields.isEmpty()
        query="";tx="";rx="";page=0
    }
    if(failed) Text("Не удалось прочитать таблицу MINI-PARAM-1")
    if(fields.isEmpty())return
    Text("Профили сопоставлены по времени. Расчёты предварительные. Не используйте их для регулировок.")
    var expanded by remember(fields){ mutableStateOf(false) }
    val profiles=remember(fields){fields.groupingBy { it.profile }.eachCount()}
    Box {
        TextButton(onClick={expanded=true}){Text("Выбрать профиль (${profiles.size})")}
        DropdownMenu(expanded=expanded,onDismissRequest={expanded=false}){
            DropdownMenuItem(text={Text("Все профили")},onClick={query="";page=0;expanded=false})
            profiles.forEach { (key,count) ->
                DropdownMenuItem(text={Text("$key · $count")},onClick={query=key;page=0;expanded=false})
            }
        }
    }
    OutlinedTextField(query,{query=it.take(100);page=0},label={Text("Название, ID, шаблон или профиль")},modifier=Modifier.fillMaxWidth())
    OutlinedTextField(tx,{tx=it;page=0},label={Text("TX из записи, со звёздочкой")},modifier=Modifier.fillMaxWidth())
    OutlinedTextField(rx,{rx=it},label={Text("RX со звёздочкой, байты десятичные")},modifier=Modifier.fillMaxWidth())
    var exact by remember { mutableStateOf(false) }
    if(tx.isNotBlank()) TextButton(onClick={exact=!exact}) { Text(if(exact) "Показать и другие TX" else "Только точные совпадения TX") }
    val matches=remember(query,fields,tx,exact){
        fields.filter{f->(!exact || tx.isBlank() || MiniConnectionReview.sameTx(tx.trim(),f.template)) && listOf(f.name,f.profile,f.id,f.template).any{it.contains(query.trim(),ignoreCase=true)}}
    }
    val start=page*5
    Text("Найдено ${matches.size} из ${fields.size}")
    matches.drop(start).take(5).forEach{f->
        Card(modifier=Modifier.fillMaxWidth()){
            Column(Modifier.padding(12.dp)){
                Text(f.name,style=MaterialTheme.typography.titleSmall)
                Text(f.profile+" · ID "+f.id)
                Text(f.template+" · поле "+f.offset+" · тип "+f.kind)
                if(tx.isNotBlank() && rx.isNotBlank())Text(f.review(tx.trim(),rx.trim()))
            }
        }
    }
    Row {
        TextButton(onClick={page--},enabled=page>0){Text("Назад")}
        TextButton(onClick={page++},enabled=start+5<matches.size){Text("Ещё")}
    }
}
