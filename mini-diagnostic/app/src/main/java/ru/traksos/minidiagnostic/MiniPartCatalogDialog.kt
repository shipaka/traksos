package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
fun MiniPartCatalogDialog(kind:VehicleKind,onClose:()->Unit) {
    var input by remember(kind){mutableStateOf("")}
    var maker by remember(kind){mutableStateOf<String?>(null)}
    var showList by remember(kind){mutableStateOf(false)}
    val scoped=MiniPartCatalog.entries.filter{it.vehicle==kind}
    val hits=MiniPartCatalog.lookup(kind,input)
    AlertDialog(onDismissRequest=onClose,title={Text("Поиск по артикулу ЭБУ")},text={
        Column(Modifier.heightIn(max=530.dp).verticalScroll(rememberScrollState()),
            verticalArrangement=Arrangement.spacedBy(8.dp)) {
            Text(kind.title+" · "+scoped.size+" справочных номеров")
            Text("Введите полный номер с шильдика. Пробелы допустимы, ведущие нули и суффиксы обязательны.")
            OutlinedTextField(input,{if(it.length<=96)input=it},label={Text("Артикул")},singleLine=true,
                modifier=Modifier.fillMaxWidth())
            if(input.isNotBlank()) {
                if(hits.isEmpty())Text("Точного совпадения нет. Сверьте номер и сохраните неизвестный профиль для исследования.")
                hits.forEach{PartReferenceContent(it)}
            }
            HorizontalDivider()
            TextButton(onClick={showList=!showList}){Text(if(showList)"Скрыть каталог" else "Открыть каталог")}
            if(showList) {
                scoped.map{it.maker}.distinct().forEach{m->
                    OutlinedButton(onClick={maker=m},modifier=Modifier.fillMaxWidth()){Text(m+" · "+scoped.count{it.maker==m})}
                }
                scoped.filter{it.maker==maker}.forEach{r->
                    TextButton(onClick={input=r.part;showList=false}){Text(r.part+" · "+r.family+" · "+r.role.title)}
                }
            }
            Text("Номер узла не подтверждает HW/SW, протокол, распиновку, совместимость адаптера или возможность очистки ошибок. Замены деталей по этому справочнику не назначаются.")
        }
    },confirmButton={TextButton(onClick=onClose){Text("Закрыть")}})
}

@Composable
fun PartReferenceContent(row:EcuPartReference) {
    Text(row.maker+" · "+row.family)
    Text(row.part+" · "+row.role.title)
    Text(row.variant)
    Text(row.evidence.title,style=MaterialTheme.typography.bodySmall)
    Text(row.source,style=MaterialTheme.typography.bodySmall)
}
