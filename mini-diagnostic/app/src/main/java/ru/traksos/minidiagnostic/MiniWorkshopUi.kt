package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

@Composable
internal fun WorkshopDisclosure(label:String,open:Boolean,enabled:Boolean=true,change:()->Unit) {
    OutlinedCard(onClick=change,enabled=enabled,modifier=Modifier.fillMaxWidth()
        .semantics { stateDescription=if(open)"Развернуто" else "Свернуто" }){
        Row(Modifier.fillMaxWidth().heightIn(min=52.dp).padding(horizontal=14.dp,vertical=10.dp),
            verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)){
            Text(label,Modifier.weight(1f),fontWeight=FontWeight.SemiBold)
            Text(if(open)"−" else "+",style=MaterialTheme.typography.titleLarge,color=MaterialTheme.colorScheme.primary)
        }
    }
}

@Composable
internal fun WorkshopReport(report:String){
    val rows=remember(report){workshopLines(report)}
    if(rows.size<=8 && report.length<520){ Text(report);return }
    var open by remember(report){mutableStateOf(false)}
    OutlinedCard(Modifier.fillMaxWidth()){
        Column(Modifier.fillMaxWidth().padding(14.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text(rows.take(5).joinToString("\n"){it.text}.take(500),style=MaterialTheme.typography.bodyMedium)
            Text("Строк в отчёте · "+rows.size,style=MaterialTheme.typography.labelMedium)
            FilledTonalButton(onClick={open=true},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                Text("Открыть отчёт и поиск")
            }
        }
    }
    if(open) MiniFullscreenDialog("Отчёт сеанса",{open=false}){
        var query by remember{mutableStateOf("")}
        val requested=query
        val found by produceState<Pair<String,List<WorkshopLine>>?>(null,rows,requested){
            value=withContext(Dispatchers.Default){requested to workshopFilter(rows,requested)}
        }
        val matches=found?.takeIf{it.first==requested}?.second
        val state=rememberLazyListState()
        LaunchedEffect(requested,matches!=null){ if(!matches.isNullOrEmpty())state.scrollToItem(0) }
        Column(Modifier.fillMaxWidth().weight(1f).padding(horizontal=16.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
            OutlinedTextField(query,{query=it.take(96)},singleLine=true,modifier=Modifier.fillMaxWidth(),
                label={Text("Код, SPN, PGN, SA или текст")},
                trailingIcon={if(query.isNotEmpty())TextButton(onClick={query=""}){Text("Сброс")}})
            when {
                matches==null -> LinearProgressIndicator(Modifier.fillMaxWidth())
                matches.isEmpty() -> MiniEmptyState("Нет совпадений","Сбросьте фильтр, чтобы увидеть весь сеанс.")
                else -> {
                    Text("Строк · ${matches.size} из ${rows.size}",style=MaterialTheme.typography.labelMedium)
                    LazyColumn(Modifier.fillMaxWidth().weight(1f),state=state,contentPadding=PaddingValues(bottom=24.dp)){
                        items(matches,key={it.number}){line->
                            Row(Modifier.fillMaxWidth().padding(vertical=9.dp),horizontalArrangement=Arrangement.spacedBy(10.dp)){
                                Text(line.number.toString(),style=MaterialTheme.typography.labelSmall,
                                    color=MaterialTheme.colorScheme.onSurfaceVariant)
                                SelectionContainer(Modifier.weight(1f)){Text(line.text,style=MaterialTheme.typography.bodyMedium)}
                            }
                            HorizontalDivider()
                        }
                    }
                }
            }
        }
    }
}

@Composable
internal fun WorkshopCheck(label:String,checked:Boolean,change:(Boolean)->Unit){
    Surface(onClick={change(!checked)},modifier=Modifier.fillMaxWidth().semantics {
        stateDescription=if(checked)"Выбрано" else "Не выбрано"
    },shape=MaterialTheme.shapes.medium,
        color=if(checked)MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surface){
        Row(Modifier.fillMaxWidth().heightIn(min=48.dp).padding(horizontal=12.dp,vertical=8.dp),
            verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)){
            Checkbox(checked=checked,onCheckedChange=null)
            Text(label,style=MaterialTheme.typography.bodyMedium)
        }
    }
}
