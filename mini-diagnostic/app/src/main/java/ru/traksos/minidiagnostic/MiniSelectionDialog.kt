package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

// Search only the supplied catalog. No model inference, compatibility claim,
// or synthetic catalog entries.
internal fun miniSelectionMatches(label:String,query:String):Boolean =
    query.trim().split(Regex("\\s+")).all{label.contains(it,ignoreCase=true)}

@Composable
internal fun <T> MiniSelectionDialog(title:String,items:List<T>,selected:T?,
    label:(T)->String,onSelect:(T)->Unit,onClose:()->Unit){
    var query by remember{mutableStateOf("")}
    val visible=items.filter{miniSelectionMatches(label(it),query)}
    AlertDialog(onDismissRequest=onClose,title={Text(title)},
        text={
            Column(Modifier.fillMaxWidth(),verticalArrangement=Arrangement.spacedBy(8.dp)){
                OutlinedTextField(value=query,onValueChange={query=it.take(100)},singleLine=true,
                    label={Text("Поиск")},modifier=Modifier.fillMaxWidth())
                Text("Найдено: "+visible.size+" из "+items.size,style=MaterialTheme.typography.labelMedium,
                    color=MaterialTheme.colorScheme.onSurfaceVariant)
                if(visible.isEmpty())MiniEmptyState("Нет совпадений","Измените поисковый запрос.")
                Column(Modifier.heightIn(max=300.dp).verticalScroll(rememberScrollState()),
                    verticalArrangement=Arrangement.spacedBy(6.dp)){
                    visible.forEach{item->
                        val active=item==selected
                        OutlinedCard(onClick={onSelect(item)},modifier=Modifier.fillMaxWidth(),
                            border=androidx.compose.foundation.BorderStroke(if(active)2.dp else 1.dp,
                                if(active)MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant)){
                            Column(Modifier.fillMaxWidth().padding(12.dp)){
                                Text(label(item),fontWeight=FontWeight.SemiBold)
                                if(active)Text("Выбрано",color=MaterialTheme.colorScheme.primary,
                                    style=MaterialTheme.typography.labelSmall)
                            }
                        }
                    }
                }
            }
        },confirmButton={TextButton(onClick=onClose){Text("Закрыть")}})
}
