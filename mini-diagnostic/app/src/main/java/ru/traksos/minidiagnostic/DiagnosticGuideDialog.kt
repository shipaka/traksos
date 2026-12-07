package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
fun DiagnosticGuideDialog(targetId:String?=null,onClose:()->Unit) {
    var selected by remember { mutableStateOf<ConnectionPlace?>(null) }
    var showChecks by remember { mutableStateOf(false) }
    var showCables by remember { mutableStateOf(false) }
    var showSystems by remember { mutableStateOf(false) }
    var showReference by remember { mutableStateOf(false) }
    var showImport by remember { mutableStateOf(false) }
    var showIdentity by remember { mutableStateOf(false) }
    var search by remember { mutableStateOf("") }
    val entry=selected?.let(DiagnosticGuide::entry)
    val subPage=entry!=null || showCables || showSystems || showReference || showImport || showIdentity
    val back:()->Unit={
        if(subPage){selected=null;showChecks=false;showCables=false;showSystems=false;showReference=false;showImport=false;showIdentity=false}
        else onClose()
    }
    MiniReferenceScreen(when{
        entry!=null -> entry.place.title
        showCables -> "Кабели и интерфейсы"
        showSystems -> "Системы и поколения"
        showReference -> "Коды прицепов"
        showImport -> "Разбор ответа ЭБУ"
        showIdentity -> "Идентификация ЭБУ"
        else -> "Разъёмы и подключение"
    },back){
                if(showIdentity) {
                    OfflineIdentityContent(targetId)
                } else if(showImport) {
                    OfflineCaptureContent(targetId)
                } else if(showReference) {
                    DisplayReferenceContent(targetId)
                } else if(showSystems) {
                    Text("Системы и поколения",fontWeight=FontWeight.Bold)
                    Text("Реестр разработки, не список поддержанных прибором блоков.",color=MaterialTheme.colorScheme.error)
                    OutlinedTextField(value=search,onValueChange={ search=it.take(80) },
                        label={ Text("Производитель или система") },singleLine=true,modifier=Modifier.fillMaxWidth())
                    val rows=remember(search){TrailerDiagnosticScope.prioritized(ModuleSearch.find(search))}
                    var page by remember(search){mutableIntStateOf(0)}
                    val safePage=page.coerceIn(0,miniReferenceLastPage(rows.size))
                    Text("Найдено: ${rows.size}",fontSize=12.sp)
                    if(rows.isEmpty())MiniEmptyState("Нет совпадений","Уточните производителя или систему.")
                    rows.drop(safePage*MINI_REFERENCE_PAGE_SIZE).take(MINI_REFERENCE_PAGE_SIZE).forEach { row ->
                        HorizontalDivider()
                        Text(row.maker+" · "+row.model,fontWeight=FontWeight.Bold)
                        Text(TrailerDiagnosticScope.priority(row).title,fontSize=12.sp)
                        Text(when(row.stage) {
                            ResearchStage.DISPLAY_REFERENCE_PARTIAL -> "Частичный справочник отображаемых кодов"
                            ResearchStage.SYSTEM_DOCUMENTED -> "Найдены сведения о системе"
                            ResearchStage.CANDIDATE -> "Кандидат: требуется дополнительная проверка"
                        },fontSize=12.sp)
                        Text("Реальное чтение и очистка не подтверждены.",color=MaterialTheme.colorScheme.error,fontSize=12.sp)
                    }
                    MiniReferencePager(safePage,rows.size){page=it}
                } else if(showCables) {
                    Text("Реестр кабелей и интерфейсов",fontWeight=FontWeight.Bold)
                    Text("Исследовательский список. Ни один кабель пока не разрешён для работы нашим прибором.",color=MaterialTheme.colorScheme.error)
                    OutlinedTextField(value=search,onValueChange={ search=it.take(80) },
                        label={ Text("Производитель или модель") },singleLine=true,modifier=Modifier.fillMaxWidth())
                    val rows=remember(search){CableResearch.search(search).filter { TrailerDiagnosticScope.isPhysicalPlace(it.place) }}
                    var page by remember(search){mutableIntStateOf(0)}
                    val safePage=page.coerceIn(0,miniReferenceLastPage(rows.size))
                    Text("Найдено: ${rows.size}",fontSize=12.sp)
                    if(rows.isEmpty())MiniEmptyState("Нет совпадений","Уточните производителя или модель.")
                    rows.drop(safePage*MINI_REFERENCE_PAGE_SIZE).take(MINI_REFERENCE_PAGE_SIZE).forEach { row ->
                        HorizontalDivider()
                        Text(row.name,fontWeight=FontWeight.Bold)
                        Text(row.place.title + " · " + (row.path?.title ?: "Интерфейс уточняется"),fontSize=12.sp)
                        Text(row.note)
                        Text("Не проверено на приборе",color=MaterialTheme.colorScheme.error,fontSize=12.sp)
                    }
                    MiniReferencePager(safePage,rows.size){page=it}
                } else if(entry==null) {
                    MiniTileScene("CONNECT",Modifier.fillMaxWidth().height(116.dp))
                    Text("Подключение ABS/EBS прицепов",style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
                    Text("Передняя розетка, боковая розетка или порт самого блока. Приоритет 2005–2026; старые системы 1990–2004 исследуются во вторую очередь.")
                    Surface(color=MaterialTheme.colorScheme.errorContainer,shape=MaterialTheme.shapes.medium,modifier=Modifier.fillMaxWidth()){
                        Text("Справочный режим. Рабочие кабели и профили нашего прибора пока не подтверждены.",
                            modifier=Modifier.padding(12.dp),color=MaterialTheme.colorScheme.onErrorContainer,
                            style=MaterialTheme.typography.bodyMedium)
                    }
                    Text("Справочники",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
                    val entries=listOf(
                        Triple("CONNECT","Кабели по производителям",{showCables=true;search=""}),
                        Triple("MODULES","Системы и поколения",{showSystems=true;search=""}),
                        Triple("TRAILER_DTC","Расшифровать код с дисплея",{showReference=true}),
                        Triple("DATA","Разобрать записанный ответ ЭБУ",{showImport=true}),
                        Triple("ECU","Разобрать идентификационные ответы ЭБУ",{showIdentity=true})
                    )
                    entries.forEach{(art,title,open)->
                        OutlinedCard(onClick=open,modifier=Modifier.fillMaxWidth()){
                            Row(Modifier.fillMaxWidth().padding(10.dp),horizontalArrangement=Arrangement.spacedBy(12.dp),
                                verticalAlignment=androidx.compose.ui.Alignment.CenterVertically){
                                MiniTileScene(art,Modifier.size(60.dp))
                                Text(title,modifier=Modifier.weight(1f),fontWeight=FontWeight.SemiBold)
                                Text("›",color=MaterialTheme.colorScheme.primary)
                            }
                        }
                    }
                    Text("Места подключения",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
                    (TrailerDiagnosticScope.places+ConnectionPlace.UNKNOWN).forEach { place ->
                        OutlinedCard(onClick={selected=place;showChecks=false},modifier=Modifier.fillMaxWidth()){
                            Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
                                Text(place.title,fontWeight=FontWeight.Bold)
                                Text(when(place){
                                    ConnectionPlace.FRONT -> "ISO 7638"
                                    ConnectionPlace.SIDE -> "Отдельный диагностический жгут"
                                    ConnectionPlace.DIRECT -> "Сервисный порт блока"
                                    ConnectionPlace.UNKNOWN -> "Сначала определить модель"
                                },style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
                                Text("Открыть справку ›",style=MaterialTheme.typography.labelMedium,color=MaterialTheme.colorScheme.primary)
                            }
                        }
                    }
                } else {
                    Text(entry.place.title,fontWeight=FontWeight.Bold,fontSize=17.sp)
                    Text(entry.explanation)
                    Text("Возможные интерфейсы",fontWeight=FontWeight.Bold)
                    Text(if(entry.possiblePaths.isEmpty()) "Не определены" else entry.possiblePaths.joinToString(" / ") { it.title })
                    Text(entry.examples)
                    Surface(color=MaterialTheme.colorScheme.errorContainer,shape=MaterialTheme.shapes.medium,modifier=Modifier.fillMaxWidth()){
                        Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                            Text("Внимание",fontWeight=FontWeight.Bold,color=MaterialTheme.colorScheme.onErrorContainer)
                            Text(entry.warning,color=MaterialTheme.colorScheme.onErrorContainer)
                            Text(DiagnosticGuide.blocked,fontWeight=FontWeight.Bold,color=MaterialTheme.colorScheme.onErrorContainer)
                        }
                    }
                    OutlinedButton(onClick={ showChecks=!showChecks },modifier=Modifier.fillMaxWidth()) {
                        Text(if(showChecks) "Скрыть памятку" else "Что проверить перед подключением")
                    }
                    if(showChecks) {
                        DiagnosticGuide.checks.forEachIndexed { i,check -> Text("${i+1}. $check") }
                        Text("Памятка не заменяет проверенную электрическую схему и не разрешает подачу питания.")
                    }
                    if(entry.sources.isNotEmpty()) {
                        Text("Документация для сверки",fontWeight=FontWeight.Bold)
                        entry.sources.forEach { Text(it,fontSize=11.sp) }
                    }
                }
    }
}
