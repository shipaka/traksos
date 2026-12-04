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
    val aliasHits=MiniPartApplications.byPrintedLabel(kind,input)
    val accessory=if(kind==VehicleKind.TRAILER) ChinaLabelResearch.accessory(input) else null
    val familyHits=if(kind==VehicleKind.TRAILER) MiniIdentityCandidates.manualTrailerFamilies(input) else emptyList()
    AlertDialog(onDismissRequest=onClose,title={MiniConnectionDialogTitle("Поиск по артикулу ЭБУ")},text={
        Column(Modifier.heightIn(max=530.dp).verticalScroll(rememberScrollState()),
            verticalArrangement=Arrangement.spacedBy(8.dp)) {
            Text(kind.title+" · "+scoped.size+" справочных номеров")
            Text("Введите полный номер с шильдика. Пробелы допустимы, ведущие нули и суффиксы обязательны.")
            OutlinedTextField(input,{if(it.length<=96)input=it},label={Text("Артикул")},singleLine=true,
                modifier=Modifier.fillMaxWidth())
            if(input.isNotBlank()) {
                if(accessory!=null) {
                    Text(accessory.description+" · не номер ЭБУ.")
                    Text(accessory.source,style=MaterialTheme.typography.bodySmall)
                } else if(hits.isEmpty() && aliasHits.isEmpty() && familyHits.isEmpty())MiniEmptyState("Артикул не найден","Сверьте номер и сохраните неизвестный профиль для исследования.")
                hits.forEach{row->
                    OutlinedCard(Modifier.fillMaxWidth()){
                        Column(Modifier.fillMaxWidth().padding(14.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
                            MiniSystemSymbol(TruckSystem.UNKNOWN)
                            PartReferenceContent(row)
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
    Text(row.maker+" · "+row.family,style=MaterialTheme.typography.labelMedium,color=MaterialTheme.colorScheme.primary)
    Text(row.part,style=MaterialTheme.typography.titleLarge,fontWeight=androidx.compose.ui.text.font.FontWeight.Bold)
    Text(row.role.title,style=MaterialTheme.typography.titleSmall)
    Text(row.variant,style=MaterialTheme.typography.bodyMedium)
    Text(row.evidence.title,style=MaterialTheme.typography.bodySmall)
    Text(row.source,style=MaterialTheme.typography.bodySmall)
    SorlDiagnosticEvidence.truckNotes(row).forEach{Text(it,style=MaterialTheme.typography.bodySmall)}
    EkranPartReference.notes(row).forEach{Text(it,style=MaterialTheme.typography.bodySmall)}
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
