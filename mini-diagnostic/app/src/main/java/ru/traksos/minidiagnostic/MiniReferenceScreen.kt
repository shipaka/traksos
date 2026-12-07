package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties

// Full-screen dialogs own a separate window. Make it edge-to-edge explicitly,
// then reserve the union of system drawing and bottom gesture insets.
// The API 35 screenshot review showed that a separate dialog window can
// report zero/insufficient bottom insets while the gesture bar is visible.
// Reserve a conservative 48dp navigation strip even in that case.
// Union, not addition, avoids stacking a second inset when it is reported.
@Composable
internal fun Modifier.miniDialogSafeArea():Modifier =
    windowInsetsPadding(
        WindowInsets.safeDrawing
            .union(WindowInsets.systemGestures.only(WindowInsetsSides.Bottom))
            .union(WindowInsets(bottom=48.dp))
    ).imePadding().padding(bottom=8.dp)

@Composable
internal fun MiniReferenceScreen(title:String,onBack:()->Unit,content:@Composable ColumnScope.()->Unit){
    Dialog(onDismissRequest=onBack,properties=DialogProperties(usePlatformDefaultWidth=false,decorFitsSystemWindows=false)){
        Surface(Modifier.fillMaxSize(),color=MaterialTheme.colorScheme.background){
            Column(Modifier.fillMaxSize().miniDialogSafeArea()){
                Row(Modifier.fillMaxWidth().padding(horizontal=12.dp,vertical=4.dp),verticalAlignment=Alignment.CenterVertically){
                    TextButton(onClick=onBack,modifier=Modifier.heightIn(min=48.dp)){Text("‹ Назад")}
                    Text(title,Modifier.weight(1f).padding(start=8.dp),style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
                }
                HorizontalDivider()
                val scroll=key(title){rememberScrollState()}
                Column(Modifier.weight(1f).fillMaxWidth().miniScreenEnter().verticalScroll(scroll).padding(16.dp),
                    verticalArrangement=Arrangement.spacedBy(12.dp),content=content)
            }
        }
    }
}

// Filter only display names; never modify or infer the code or ECU namespace.
internal fun miniReferenceTitleMatches(title:String,query:String):Boolean =
    query.trim().split(Regex("\\s+")).all{title.contains(it,ignoreCase=true)}

internal const val MINI_REFERENCE_PAGE_SIZE=12
internal fun miniReferenceLastPage(count:Int,size:Int=MINI_REFERENCE_PAGE_SIZE):Int =
    (count.coerceAtLeast(1)-1)/size.coerceAtLeast(1)

@Composable
internal fun MiniReferencePager(page:Int,count:Int,size:Int=MINI_REFERENCE_PAGE_SIZE,onPage:(Int)->Unit){
    val last=miniReferenceLastPage(count,size)
    if(last==0)return
    val current=page.coerceIn(0,last)
    Text("Страница "+(current+1)+" / "+(last+1),style=MaterialTheme.typography.labelMedium)
    Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
        OutlinedButton(onClick={onPage(current-1)},enabled=current>0,
            modifier=Modifier.weight(1f).heightIn(min=48.dp)){Text("Назад")}
        OutlinedButton(onClick={onPage(current+1)},enabled=current<last,
            modifier=Modifier.weight(1f).heightIn(min=48.dp)){Text("Далее")}
    }
}

@Composable
internal fun <T> MiniReferenceFamilyPicker(options:List<T>,selected:T?,title:(T)->String,onSelect:(T)->Unit){
    var query by rememberSaveable{mutableStateOf("")}
    var choosing by remember(selected){mutableStateOf(selected==null)}
    var page by rememberSaveable(query){mutableIntStateOf(0)}
    if(selected!=null){
        OutlinedCard(Modifier.fillMaxWidth()){
            Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
                Text("Выбранный справочник",style=MaterialTheme.typography.labelMedium,color=MaterialTheme.colorScheme.onSurfaceVariant)
                Text(title(selected),fontWeight=FontWeight.Bold)
                TextButton(onClick={choosing=!choosing}){Text(if(choosing)"Скрыть список" else "Сменить справочник")}
            }
        }
    }
    if(choosing){
        OutlinedTextField(query,{query=it.take(100)},modifier=Modifier.fillMaxWidth(),
            label={Text("Поиск по названию семейства")},singleLine=true,
            trailingIcon={if(query.isNotEmpty())TextButton(onClick={query=""}){Text("Сброс")}})
        val filtered=remember(options,query){options.filter{miniReferenceTitleMatches(title(it),query)}}
        val safePage=page.coerceIn(0,miniReferenceLastPage(filtered.size))
        Text("Семейств: "+filtered.size,style=MaterialTheme.typography.labelMedium,color=MaterialTheme.colorScheme.onSurfaceVariant)
        if(filtered.isEmpty())MiniEmptyState("Не найдено","Уточните производителя или обозначение блока.")
        filtered.drop(safePage*MINI_REFERENCE_PAGE_SIZE).take(MINI_REFERENCE_PAGE_SIZE).forEach{item->
            val active=selected==item
            OutlinedCard(onClick={onSelect(item);choosing=false;query=""},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp),
                border=androidx.compose.foundation.BorderStroke(if(active)2.dp else 1.dp,
                    if(active)MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant)){
                Column(Modifier.fillMaxWidth().padding(12.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                    Text(title(item),fontWeight=FontWeight.SemiBold)
                    if(active)Text("Выбрано",color=MaterialTheme.colorScheme.primary,style=MaterialTheme.typography.labelSmall)
                }
            }
        }
        MiniReferencePager(safePage,filtered.size){page=it}
    }
}
