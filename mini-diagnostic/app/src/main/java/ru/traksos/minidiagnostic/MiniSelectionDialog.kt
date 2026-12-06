package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

// Search only the supplied catalog. No model inference, compatibility claim,
// or synthetic catalog entries.
internal fun miniSelectionMatches(label:String,query:String):Boolean =
    query.trim().split(Regex("\\s+")).all{label.contains(it,ignoreCase=true)}

@Composable
internal fun <T> MiniSelectionDialog(title:String,items:List<T>,selected:T?,
    label:(T)->String,onSelect:(T)->Unit,onClose:()->Unit){
    var query by rememberSaveable{mutableStateOf("")}
    val visible=remember(items,query){items.filter{miniSelectionMatches(label(it),query)}}
    Dialog(onDismissRequest=onClose,
        properties=DialogProperties(usePlatformDefaultWidth=false,decorFitsSystemWindows=false)){
        Surface(Modifier.fillMaxSize(),color=MaterialTheme.colorScheme.background){
            Column(Modifier.fillMaxSize().safeDrawingPadding().imePadding()){
                Row(Modifier.fillMaxWidth().padding(horizontal=8.dp,vertical=4.dp),
                    verticalAlignment=Alignment.CenterVertically){
                    TextButton(onClick=onClose,modifier=Modifier.heightIn(min=48.dp)){Text("‹ Назад")}
                    Text(title,modifier=Modifier.weight(1f).padding(horizontal=8.dp),
                        style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
                }
                HorizontalDivider()
                Column(Modifier.fillMaxSize().padding(horizontal=16.dp,vertical=8.dp),
                    verticalArrangement=Arrangement.spacedBy(8.dp)){
                    OutlinedTextField(value=query,onValueChange={query=it.take(100)},singleLine=true,
                        label={Text("Поиск")},modifier=Modifier.fillMaxWidth(),
                        trailingIcon={if(query.isNotEmpty())TextButton(onClick={query=""}){Text("Сброс")}})
                    Text("Найдено: "+visible.size+" из "+items.size,style=MaterialTheme.typography.labelMedium,
                        color=MaterialTheme.colorScheme.onSurfaceVariant)
                    if(visible.isEmpty())MiniEmptyState("Нет совпадений","Измените поисковый запрос.")
                    LazyColumn(Modifier.weight(1f).fillMaxWidth(),
                        contentPadding=PaddingValues(bottom=12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
                        items(visible){item->
                            val active=item==selected
                            OutlinedCard(onClick={onSelect(item)},modifier=Modifier.fillMaxWidth(),
                                border=androidx.compose.foundation.BorderStroke(if(active)2.dp else 1.dp,
                                    if(active)MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant)){
                                Row(Modifier.fillMaxWidth().heightIn(min=56.dp).padding(12.dp),
                                    verticalAlignment=Alignment.CenterVertically){
                                    Text(label(item),modifier=Modifier.weight(1f),fontWeight=FontWeight.SemiBold)
                                    if(active)Text("Выбрано",color=MaterialTheme.colorScheme.primary,
                                        style=MaterialTheme.typography.labelSmall)
                                    else Text("›",color=MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
