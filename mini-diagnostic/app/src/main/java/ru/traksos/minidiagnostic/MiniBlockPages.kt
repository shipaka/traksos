package ru.traksos.minidiagnostic

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp

internal const val MINI_RESULT_SIZE = 5

/** Page the filtered rows only. Indexes in a block always refer to the original reply. */
internal data class MiniResultSlice(val count:Int, val requested:Int, val size:Int=MINI_RESULT_SIZE) {
    init { require(count>=0 && size>0) }
    val last = (count.coerceAtLeast(1)-1)/size
    val page = requested.coerceIn(0,last)
    val start = page*size
    val end = start+minOf(size,count-start)
    val indices get()=start until end
}

internal fun miniResultGroups(items:List<MiniBlockItem>,filter:MiniBlockFilter,reading:Boolean):List<Pair<String,MiniBlockItem>> {
    val visible=items.filter(filter::includes)
    if(reading)return visible.map{"" to it}
    // Preserve the ECU order within each section and never mix old replies into fresh totals.
    val splitOld=visible.any{it.earlier} && visible.any{!it.earlier}
    val splitFaults=filter==MiniBlockFilter.ALL && visible.any{it.hasCodes} && visible.any{!it.hasCodes}
    return visible.sortedWith(compareBy<MiniBlockItem>{it.earlier}.thenByDescending{it.hasCodes})
        .map{item->
            val heading=when{
                splitOld && item.earlier -> "Предыдущее чтение"
                !splitFaults -> ""
                item.hasCodes -> "Блоки с ошибками"
                else -> "Остальные блоки"
            }
            heading to item
        }
}

/** Scroll only after an explicit page change. Opening a detail never moves the list underneath. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun MiniResultList(slice:MiniResultSlice, label:String, change:(Int)->Unit, content:@Composable ()->Unit){
    val anchor=remember{BringIntoViewRequester()}
    var moveToStart by remember{mutableStateOf(false)}
    if(slice.last>0)Spacer(Modifier.fillMaxWidth().height(1.dp).bringIntoViewRequester(anchor))
    content()
    if(slice.last==0)return
    LaunchedEffect(slice.page,moveToStart){
        if(moveToStart){
            anchor.bringIntoView()
            moveToStart=false
        }
    }
    fun move(page:Int){
        change(page)
        moveToStart=true
    }
    Row(Modifier.fillMaxWidth().heightIn(min=48.dp),verticalAlignment=Alignment.CenterVertically,
        horizontalArrangement=Arrangement.spacedBy(8.dp)){
        OutlinedButton(onClick={move(slice.page-1)},enabled=slice.page>0,
            modifier=Modifier.size(48.dp).semantics{contentDescription="Предыдущая страница"},
            contentPadding=PaddingValues(0.dp)){Text("‹",style=MaterialTheme.typography.headlineSmall)}
        Text("$label · ${slice.start+1}–${slice.end} из ${slice.count}",Modifier.weight(1f),
            textAlign=androidx.compose.ui.text.style.TextAlign.Center,style=MaterialTheme.typography.labelLarge)
        OutlinedButton(onClick={move(slice.page+1)},enabled=slice.page<slice.last,
            modifier=Modifier.size(48.dp).semantics{contentDescription="Следующая страница"},
            contentPadding=PaddingValues(0.dp)){Text("›",style=MaterialTheme.typography.headlineSmall)}
    }
}
