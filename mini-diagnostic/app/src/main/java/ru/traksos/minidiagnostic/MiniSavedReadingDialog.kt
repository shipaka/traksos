package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

/** Read-only navigation. No adapter callbacks or live status are installed here. */
@Composable
internal fun MiniSavedReadingDialog(saved:MiniSavedReading,stamp:String,back:()->Unit,
    report:(()->Unit)?,demo:Boolean=false){
    val scheme=MaterialTheme.colorScheme
    val caption="История · "+stamp+"\n"+saved.vehicle
    val filter=remember(saved){mutableStateOf(MiniBlockFilter.ALL)}
    val blockPage=remember(saved){mutableIntStateOf(0)}
    val scroll=rememberScrollState()
    var searching by remember(saved){mutableStateOf(false)}
    var query by remember(saved){mutableStateOf("")}
    val searchPage=remember(saved,query){mutableIntStateOf(0)}
    val searchList=remember(saved,query,searchPage.intValue){LazyListState()}
    var focus by remember(saved){mutableStateOf<MiniBlockItem?>(null)}
    var direct by remember(saved){mutableStateOf<MiniSavedHit?>(null)}
    val focused=focus
    fun leave(){
        when{
            focused!=null -> focus=null
            searching -> searching=false
            else -> back()
        }
    }
    MiniFullscreenDialog(when{
        focused!=null -> "Блок из истории"
        searching -> "Поиск в записи"
        else -> "Сохранённое чтение"
    },{leave()}){
        if(demo)Text("ДЕМО · без подключения",Modifier.padding(horizontal=16.dp,vertical=5.dp),
            color=scheme.primary,style=MaterialTheme.typography.labelLarge)
        Text("История · "+stamp,Modifier.padding(horizontal=16.dp,vertical=6.dp),
            style=MaterialTheme.typography.labelMedium,color=scheme.primary)
        when{
            focused!=null -> key(focused.id){
                Column(Modifier.fillMaxWidth().weight(1f).verticalScroll(rememberScrollState()).padding(16.dp),
                    verticalArrangement=Arrangement.spacedBy(10.dp)){
                    Text(saved.vehicle,style=MaterialTheme.typography.titleMedium)
                    if(saved.partial)Text("Сеанс записан не полностью",color=scheme.primary)
                    MiniBlockDetail(focused)
                    MiniBlockCodes(focused,caption,demo=demo)
                }
            }
            searching -> SavedLookup(saved,query,searchPage,searchList,{query=it},{hit->
                if(hit.index==null)focus=hit.item else direct=hit
            })
            else -> Column(Modifier.fillMaxWidth().weight(1f).verticalScroll(scroll).padding(horizontal=16.dp,vertical=6.dp),
                verticalArrangement=Arrangement.spacedBy(10.dp)){
                MiniBlockVehicle(saved.vehicle,if(saved.blocks.size==1)"Запись одного блока" else "Сохранённые ответы")
                OutlinedButton(onClick={searching=true},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                    Text("Найти код или блок")
                }
                MiniBlockOverview(saved.blocks,saved.plan,null,false,false,
                    select={id->focus=saved.items.singleOrNull{it.id==id}},
                    filterState=filter,archiveTitle=saved.summary,pageState=blockPage)
                Text("Данные на момент чтения. Активность кодов неизвестна.",
                    style=MaterialTheme.typography.bodySmall,color=scheme.onSurfaceVariant)
                Spacer(Modifier.height(6.dp))
            }
        }
        if(report!=null && !searching && focused==null){
            HorizontalDivider()
            TextButton(onClick=report,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Полный отчёт")}
        }
        val selection=direct
        val index=selection?.index
        val row=selection?.item?.block
        if(selection!=null && row!=null && index!=null){
            val entry=miniDriverFault(row,index,demo)
            if(entry!=null)MiniDriverFaultDialog(caption,selection.item,entry,row.codes.size,demo,{direct=null}){next->
                if(next in row.codes.indices)direct=selection.copy(index=next)
            }
        }
    }
}

@Composable
private fun ColumnScope.SavedLookup(saved:MiniSavedReading,query:String,page:MutableIntState,list:LazyListState,
    change:(String)->Unit,choose:(MiniSavedHit)->Unit){
    val scheme=MaterialTheme.colorScheme
    val requester=remember{FocusRequester()}
    val manager=LocalFocusManager.current
    val found=remember(saved,query){miniSavedHits(saved.items,query)}
    val current=page.intValue.coerceIn(0,miniReferenceLastPage(found.size,MINI_HISTORY_PAGE))
    Column(Modifier.weight(1f).fillMaxWidth().imePadding().padding(horizontal=16.dp),
        verticalArrangement=Arrangement.spacedBy(8.dp)){
        OutlinedTextField(query,{change(it.take(64))},label={Text("Код или название блока")},
            singleLine=true,modifier=Modifier.fillMaxWidth().focusRequester(requester))
        LaunchedEffect(Unit){if(query.isBlank())requester.requestFocus()}
        if(query.isBlank())Text("Введите номер ошибки или название системы, например «Тормоза».",
            style=MaterialTheme.typography.bodyMedium,color=scheme.onSurfaceVariant)
        else if(found.isEmpty())Text("В этой записи совпадений нет.",style=MaterialTheme.typography.bodyMedium)
        else LazyColumn(state=list,modifier=Modifier.fillMaxWidth().weight(1f),contentPadding=PaddingValues(bottom=16.dp),
            verticalArrangement=Arrangement.spacedBy(8.dp)){
            items(found.drop(current*MINI_HISTORY_PAGE).take(MINI_HISTORY_PAGE),key={it.item.id+"#"+it.index}){hit->
                val idx=hit.index
                val row=hit.item.block
                val title=hit.item.driverTitle()
                val code=if(idx!=null)row?.codes?.getOrNull(idx)?.substringBefore('\n') else null
                Surface(onClick={manager.clearFocus();choose(hit)},modifier=Modifier.fillMaxWidth(),
                    shape=RoundedCornerShape(14.dp),color=scheme.surfaceVariant){
                    Row(Modifier.fillMaxWidth().heightIn(min=68.dp).padding(14.dp),
                        verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){
                        Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(4.dp)){
                            if(code!=null)Text(code,style=MaterialTheme.typography.titleMedium,
                                fontWeight=FontWeight.Bold,color=scheme.primary)
                            Text(title,style=MaterialTheme.typography.titleSmall,fontWeight=FontWeight.Bold)
                            hit.item.driverHint()?.let{Text(it,style=MaterialTheme.typography.bodySmall)}
                            if(code!=null && row!=null && idx!=null)
                                Text((idx+1).toString()+" из "+row.codes.size,style=MaterialTheme.typography.bodySmall)
                            else MiniBlockStatus(hit.item)
                        }
                        Text("›",style=MaterialTheme.typography.titleLarge,color=scheme.primary)
                    }
                }
            }
            item{MiniReferencePager(current,found.size,MINI_HISTORY_PAGE){page.intValue=it}}
        }
    }
}
