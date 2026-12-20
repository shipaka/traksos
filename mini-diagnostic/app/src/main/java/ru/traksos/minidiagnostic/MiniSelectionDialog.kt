package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.selected
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

// Search only the supplied catalog. No model inference, compatibility claim,
// or synthetic catalog entries. Tokenise once for a whole list search.
private fun miniSelectionTokens(query:String):List<String> =
    query.trim().split(Regex("\\s+")).filter{it.isNotEmpty()}

internal fun miniSelectionMatches(label:String,query:String):Boolean =
    miniSelectionTokens(query).all{label.contains(it,ignoreCase=true)}

internal data class MiniSelectionEntry<T>(val index:Int,val item:T,val title:String)

internal fun <T> miniSelectionResults(entries:List<MiniSelectionEntry<T>>,query:String,selected:T?):List<MiniSelectionEntry<T>> {
    val tokens=miniSelectionTokens(query)
    if(tokens.isEmpty()){
        // Keep the current selection visible without hiding or duplicating any row.
        val current=entries.indexOfFirst{selected!=null && it.item==selected}
        return if(current<=0)entries else listOf(entries[current])+entries.take(current)+entries.drop(current+1)
    }
    val filtered=entries.filter { entry ->
        when(val item=entry.item) {
            is MiniTruckPick -> tokens.all(item::matches)
            is TruckCandidate -> tokens.all { miniMakeTerms(entry.title).contains(it,true) }
            is ExtraSnapshot -> tokens.all { token ->
                entry.title.contains(token,true) || item.keys.any { it.toString().contains(token) }
            }
            else -> tokens.all { entry.title.contains(it,ignoreCase=true) }
        }
    }
    val (exact,other)=filtered.partition{it.title.equals(query.trim(),ignoreCase=true) ||
        (it.item as? MiniTruckPick)?.exact(query.trim())==true}
    return exact+other
}

private data class MiniSelectionSnapshot<T>(
    val entries:List<MiniSelectionEntry<T>>,val query:String,val selected:T?,
    val results:List<MiniSelectionEntry<T>>
)

@Composable
internal fun <T> MiniSelectionDialog(title:String,items:List<T>,selected:T?,
    label:(T)->String,onSelect:(T)->Unit,onClose:()->Unit){
    var query by rememberSaveable{mutableStateOf("")}
    // Cache display strings on the UI thread, not arbitrary composable callbacks
    // on a worker. All subsequent token filtering runs on immutable strings.
    val entries=remember(title,items){items.mapIndexed{index,item->MiniSelectionEntry(index,item,label(item))}}
    val requestedQuery=query
    val snapshot by produceState<MiniSelectionSnapshot<T>?>(null,entries,requestedQuery,selected){
        val results=withContext(Dispatchers.Default){miniSelectionResults(entries,requestedQuery,selected)}
        value=MiniSelectionSnapshot(entries,requestedQuery,selected,results)
    }
    // produceState retains its last value across key changes. Never let a tap
    // select an old result while a different query/catalog is being filtered.
    val visible=snapshot?.takeIf{it.entries===entries && it.query==query && it.selected==selected}?.results
    val listState=rememberLazyListState()
    LaunchedEffect(query,entries,visible!=null){if(!visible.isNullOrEmpty())listState.scrollToItem(0)}
    MiniFullscreenDialog(title,onClose){
        Column(Modifier.weight(1f).fillMaxWidth().padding(horizontal=16.dp,vertical=8.dp),
            verticalArrangement=Arrangement.spacedBy(8.dp)){
            OutlinedTextField(value=query,onValueChange={query=it.take(100)},singleLine=true,
                label={Text(when(items.firstOrNull()){
                    is MiniTruckPick -> "Марка или модель"
                    is ExtraSnapshot -> "Группа или номер PGN"
                    else -> "Поиск по названию"
                })},modifier=Modifier.fillMaxWidth(),
                trailingIcon={if(query.isNotEmpty())TextButton(onClick={query=""}){Text("Сброс")}})
            if(visible==null){
                Text("Поиск…",style=MaterialTheme.typography.labelMedium,color=MaterialTheme.colorScheme.onSurfaceVariant)
                LinearProgressIndicator(modifier=Modifier.fillMaxWidth())
            }else{
                Text(if(query.isBlank()) "Всего: "+items.size else "Найдено: "+visible.size+" из "+items.size,
                    style=MaterialTheme.typography.labelMedium,color=MaterialTheme.colorScheme.onSurfaceVariant)
                LazyColumn(Modifier.weight(1f).fillMaxWidth(),state=listState,
                    contentPadding=PaddingValues(bottom=12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
                    if(visible.isEmpty())item{MiniEmptyState(
                        if(items.isEmpty())"Список пуст" else "Нет совпадений",
                        if(items.isEmpty())"В этом разделе пока нет позиций." else "Измените поисковый запрос.")}
                    items(visible,key={it.index}){entry->
                        val active=entry.item==selected
                        OutlinedCard(onClick={onSelect(entry.item)},modifier=Modifier.fillMaxWidth().semantics{this.selected=active},
                            border=androidx.compose.foundation.BorderStroke(if(active)2.dp else 1.dp,
                                if(active)MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant),
                            colors=CardDefaults.outlinedCardColors(containerColor=if(active)MaterialTheme.colorScheme.primaryContainer
                                else MaterialTheme.colorScheme.surface)){
                            Row(Modifier.fillMaxWidth().heightIn(min=56.dp).padding(12.dp),
                                verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){
                                Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(3.dp)){
                                    Text(entry.title,fontWeight=FontWeight.SemiBold)
                                    if(active)Text("Выбрано",color=MaterialTheme.colorScheme.onPrimaryContainer,
                                        style=MaterialTheme.typography.labelMedium)
                                }
                                Text(if(active)"✓" else "›",color=if(active)MaterialTheme.colorScheme.onPrimaryContainer
                                    else MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                }
            }
        }
    }
}
