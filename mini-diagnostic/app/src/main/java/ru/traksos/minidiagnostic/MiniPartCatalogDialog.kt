package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.ui.text.font.FontWeight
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
    var catalogQuery by remember(kind,maker){mutableStateOf("")}
    var catalogPage by remember(kind,maker,catalogQuery){mutableIntStateOf(0)}
    val scoped=remember(kind){MiniPartCatalog.entries.filter{it.vehicle==kind}}
    val makers=remember(scoped){scoped.map{it.maker}.distinct().sorted()}
    val makerCounts=remember(scoped){scoped.groupingBy{it.maker}.eachCount()}
    val hits=MiniPartCatalog.lookup(kind,input)
    val aliasHits=MiniPartApplications.byPrintedLabel(kind,input)
    val accessory=if(kind==VehicleKind.TRAILER) ChinaLabelResearch.accessory(input) else null
    val familyHits=if(kind==VehicleKind.TRAILER) MiniIdentityCandidates.manualTrailerFamilies(input) else emptyList()
    MiniReferenceScreen("Поиск по артикулу ЭБУ",onClose){
            OutlinedCard(Modifier.fillMaxWidth()){
                Row(Modifier.fillMaxWidth().padding(12.dp),horizontalArrangement=Arrangement.spacedBy(12.dp),
                    verticalAlignment=androidx.compose.ui.Alignment.CenterVertically){
                    MiniTileScene("PARTS",Modifier.size(64.dp))
                    Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(4.dp)){
                        Text(kind.title,fontWeight=FontWeight.Bold)
                        Text(scoped.size.toString()+" "+miniPartCountLabel(scoped.size),style=MaterialTheme.typography.labelMedium)
                    }
                }
            }
            Text("Введите полный номер с шильдика. Пробелы допустимы, ведущие нули и суффиксы обязательны.")
            OutlinedTextField(input,{if(it.length<=96)input=it},label={Text("Артикул")},singleLine=true,
                modifier=Modifier.fillMaxWidth(),
                trailingIcon={if(input.isNotEmpty())TextButton(onClick={input=""}){Text("Сброс")}})
            if(input.isNotBlank()) {
                Text("Результаты поиска",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
                if(accessory!=null) {
                    Text(accessory.description+" · не номер ЭБУ.")
                    Text(accessory.source,style=MaterialTheme.typography.bodySmall)
                } else if(hits.isEmpty() && aliasHits.isEmpty() && familyHits.isEmpty())MiniEmptyState("Артикул не найден","Сверьте номер и сохраните неизвестный профиль для исследования.")
                hits.forEach{row->
                    OutlinedCard(Modifier.fillMaxWidth()){
                        Column(Modifier.fillMaxWidth().padding(14.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
                            PartReferenceContent(row)
                            Text("Фото точного артикула пока не внесено.",style=MaterialTheme.typography.labelMedium,
                                color=MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
                if(familyHits.isNotEmpty()) {
                    Text("Дополнительные семейства по каталожному номеру (не точная модель)")
                    if(familyHits.size>1)Text("Несколько вариантов — сверить производителя и ревизию.")
                    familyHits.forEach { f ->
                        Text(f.maker+" · "+f.model+" · "+f.variant)
                        Text(f.source,style=MaterialTheme.typography.bodySmall)
                    }
                }
                aliasHits.forEach { a ->
                    Text("Маркировка из отдельного источника: "+a.label+" → "+a.part)
                    Text(a.application+" · "+a.limitation)
                    Text(a.source,style=MaterialTheme.typography.bodySmall)
                    TextButton(onClick={input=a.part}){Text("Открыть справочную карточку "+a.part)}
                }
            }
            HorizontalDivider()
            TextButton(onClick={showList=!showList}){Text(if(showList)"Скрыть каталог" else "Открыть каталог")}
            if(showList) {
                MiniReferenceFamilyPicker(makers,maker,{m->m+" · "+(makerCounts[m]?:0)}){m->maker=m}
                if(maker!=null){
                    OutlinedTextField(catalogQuery,{catalogQuery=it.take(100)},singleLine=true,
                        label={Text("Фильтр по артикулу или семейству")},modifier=Modifier.fillMaxWidth())
                    val rows=remember(scoped,maker,catalogQuery){scoped.filter{it.maker==maker&&
                        miniReferenceTitleMatches(it.part+" "+it.family+" "+it.role.title,catalogQuery)}}
                    val safePage=catalogPage.coerceIn(0,miniReferenceLastPage(rows.size))
                    Text("Найдено: "+rows.size,style=MaterialTheme.typography.labelMedium)
                    if(rows.isEmpty())MiniEmptyState("Нет совпадений","Уточните артикул или семейство.")
                    rows.drop(safePage*MINI_REFERENCE_PAGE_SIZE).take(MINI_REFERENCE_PAGE_SIZE).forEach{r->
                        OutlinedCard(onClick={input=r.part;showList=false},modifier=Modifier.fillMaxWidth().heightIn(min=56.dp)){
                            Column(Modifier.fillMaxWidth().padding(12.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                                Text(r.part,fontWeight=FontWeight.Bold)
                                Text(r.family+" · "+r.role.title,style=MaterialTheme.typography.bodySmall)
                            }
                        }
                    }
                    MiniReferencePager(safePage,rows.size){catalogPage=it}
                }
            }
            Surface(color=MaterialTheme.colorScheme.surfaceVariant,shape=MaterialTheme.shapes.medium,modifier=Modifier.fillMaxWidth()){
                Text("Номер узла не подтверждает HW/SW, протокол, распиновку, совместимость адаптера или возможность очистки ошибок. Замены деталей по этому справочнику не назначаются.",
                    modifier=Modifier.padding(12.dp),style=MaterialTheme.typography.bodySmall)
            }
    }
}

@Composable
fun PartReferenceContent(row:EcuPartReference) {
    Text(row.maker+" · "+row.family,style=MaterialTheme.typography.labelMedium,color=MaterialTheme.colorScheme.primary)
    SelectionContainer{
        Text(row.part,style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
    }
    Text(row.role.title,style=MaterialTheme.typography.titleSmall)
    Text(row.variant,style=MaterialTheme.typography.bodyMedium)
    Text(row.evidence.title,style=MaterialTheme.typography.bodySmall)
    Text(row.source,style=MaterialTheme.typography.bodySmall)
    SorlDiagnosticEvidence.truckNotes(row).forEach{Text(it,style=MaterialTheme.typography.bodySmall)}
    EkranPartReference.notes(row).forEach{Text(it,style=MaterialTheme.typography.bodySmall)}
    if(row.vehicle==VehicleKind.TRAILER) MiniPartModuleLinks(row)
    val applications=MiniPartApplications.forPart(row.part)
    if(row.vehicle==VehicleKind.TRUCK && applications.isNotEmpty()) {
        Text("Применяемость из отдельных источников (не подтверждённый профиль)")
        applications.forEach { a ->
            Text(a.application+(if(a.label.isNotEmpty())" · "+a.label else ""))
            Text(a.limitation,style=MaterialTheme.typography.bodySmall)
            Text(a.source,style=MaterialTheme.typography.bodySmall)
        }
    }
}

internal fun miniPartCountLabel(count:Int):String=when {
    count%100 in 11..14 -> "справочных номеров"
    count%10 == 1 -> "справочный номер"
    count%10 in 2..4 -> "справочных номера"
    else -> "справочных номеров"
}
