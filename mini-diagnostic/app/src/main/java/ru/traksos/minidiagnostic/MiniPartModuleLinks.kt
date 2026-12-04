package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
internal fun MiniPartModuleLinks(row:EcuPartReference) {
    val targets = remember(row) { MiniPartModuleIndex.targetsFor(row) }
    var selected by remember(row) { mutableStateOf<ResearchTarget?>(null) }
    if(targets.isEmpty()) {
        Text("Связанный справочник модулятора не установлен.", style=MaterialTheme.typography.bodySmall)
        return
    }
    Text("Каталожные семейства — сверить шильдик и ревизию")
    targets.forEach { target ->
        OutlinedButton(onClick={selected=target},modifier=Modifier.fillMaxWidth()) {
            Text(target.maker+" · "+target.model)
        }
    }
    selected?.let { target ->
        MiniReferenceScreen("Справка по семейству",{selected=null}) {
            ModelPhoto(target,Modifier.fillMaxWidth().height(126.dp))
            Text(target.maker+" · "+target.model)
            Text(target.evidence,style=MaterialTheme.typography.bodySmall)
            Text("Артикул не подтверждает исполнение ЭБУ и совместимость диагностики.")
            DisplayReferenceContent(target.id)
        }
    }
}

@Composable
internal fun MiniModuleReferenceLinks(target:ResearchTarget) {
    val parts=remember(target.id){MiniPartModuleIndex.partsFor(target.id)}
    val numbers=remember(target.id){MiniPartModuleIndex.catalogNumbers(target.id)}
    val editions=ReferenceSelection.forTarget(target.id)
    var showParts by remember(target.id){mutableStateOf(false)}
    var showReference by remember(target.id){mutableStateOf(false)}
    var page by remember(target.id){mutableIntStateOf(0)}
    val labels=remember(parts,numbers){
        (parts.map{it.part} + numbers.map{it.number}).distinct().sorted()
    }
    HorizontalDivider()
    Text("Связанные справочники: "+editions.size+" · каталожные обозначения: "+labels.size)
    if(editions.isEmpty())Text("Собственная редакция кодов пока не связана; не переносить с похожего поколения.")
    else OutlinedButton(onClick={showReference=true},modifier=Modifier.fillMaxWidth()){Text("Открыть коды и рекомендации")}
    if(labels.isNotEmpty()){
        TextButton(onClick={showParts=!showParts}){Text(if(showParts)"Скрыть артикулы" else "Показать артикулы и источники")}
        if(showParts){
            Text("Список каталожных кандидатов, включая базовые номера. Не перечень взаимозаменяемых деталей.")
            labels.drop(page*12).take(12).forEach { label ->
                Text(label,style=MaterialTheme.typography.titleSmall)
                parts.filter{it.part==label}.forEach{
                    Text(it.role.title+" · "+it.variant)
                    Text(it.source,style=MaterialTheme.typography.bodySmall)
                }
                numbers.filter{it.number==label}.forEach{
                    Text(it.variant)
                    Text(it.source,style=MaterialTheme.typography.bodySmall)
                }
            }
            if(labels.size>12)Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                OutlinedButton(onClick={page--},enabled=page>0){Text("Назад")}
                OutlinedButton(onClick={page++},enabled=(page+1)*12<labels.size){Text("Далее")}
            }
        }
    }else Text("Каталожные обозначения пока не связаны.")
    if(showReference)MiniReferenceScreen("Коды выбранного семейства",{showReference=false}){
        DisplayReferenceContent(target.id)
    }
}
