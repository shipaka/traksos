package ru.traksos.minidiagnostic

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

private val blockGreen=Color(0xFF76DDB2)
private val blockAmber=Color(0xFFFFC374)

@Composable
internal fun MiniBlockLink(ui:MiniConnectionUi?,summaryOnly:Boolean=false,onDetails:(()->Unit)?=null){
    val scheme=MaterialTheme.colorScheme
    val state=if(summaryOnly && ui!=null && !ui.transportBlocked &&
        ui.bluetoothHealth !in setOf(MiniBluetoothHealth.READY,MiniBluetoothHealth.UNKNOWN))
        "Не подключён" else miniBlockLinkText(ui)
    val color=when{
        state=="Подключён" -> blockGreen
        ui?.tone==MiniConnectionTone.ERROR || ui?.transportBlocked==true -> scheme.error
        ui?.tone==MiniConnectionTone.WORKING -> scheme.primary
        else -> scheme.onSurfaceVariant
    }
    val action=if(onDetails==null)Modifier else Modifier.clickable(onClickLabel="Состояние соединения",onClick=onDetails)
    Surface(color=scheme.surface,modifier=Modifier.fillMaxWidth()){
        Column(Modifier.fillMaxWidth().then(action).padding(horizontal=16.dp,vertical=10.dp)){
            Row(Modifier.fillMaxWidth().heightIn(min=32.dp),horizontalArrangement=Arrangement.spacedBy(10.dp),
                verticalAlignment=Alignment.CenterVertically){
                Canvas(Modifier.size(22.dp)){
                    val w=size.width
                    fun segment(x:Float,y:Float,u:Float,v:Float)=drawLine(color,Offset(x*w,y*w),
                        Offset(u*w,v*w),1.8.dp.toPx(),StrokeCap.Round)
                    segment(.22f,.24f,.77f,.72f);segment(.77f,.72f,.48f,.94f)
                    segment(.48f,.94f,.48f,.06f);segment(.48f,.06f,.77f,.28f)
                    segment(.77f,.28f,.22f,.76f)
                }
                BoxWithConstraints(Modifier.weight(1f)){
                    val limit=maxWidth*.60f
                    val name=ui?.adapter ?: "Адаптер"
                    if(maxWidth.value/LocalDensity.current.fontScale<265f){
                        Column {
                            Text(name,style=MaterialTheme.typography.labelMedium,color=scheme.onSurfaceVariant)
                            Text(state,color=color,style=MaterialTheme.typography.titleSmall)
                        }
                    }else Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically,
                        horizontalArrangement=Arrangement.spacedBy(8.dp)){
                        Text(name,Modifier.weight(1f),style=MaterialTheme.typography.titleSmall)
                        Box(Modifier.size(7.dp).background(color,CircleShape))
                        Text(state,Modifier.widthIn(max=limit),style=MaterialTheme.typography.labelLarge,color=color)
                    }
                }
                if(onDetails!=null)Text("›",style=MaterialTheme.typography.titleLarge,color=scheme.onSurfaceVariant)
            }
            if(ui!=null && (ui.transportBlocked || ui.hint.contains("журнал",ignoreCase=true) ||
                    ui.tone==MiniConnectionTone.WORKING && ui.hint.contains("повтор",ignoreCase=true)))
                Text(ui.hint,style=MaterialTheme.typography.bodySmall,color=if(ui.transportBlocked)scheme.error else blockAmber)
        }
    }
}

@Composable
private fun BlockTotals(board:MiniBlockBoard,reading:Boolean){
    val scheme=MaterialTheme.colorScheme
    val accent=when{
        reading -> scheme.primary
        board.read==0 || board.read<board.plannedCount -> blockAmber
        else -> scheme.onSurface
    }
    Surface(shape=RoundedCornerShape(18.dp),color=scheme.surface,border=BorderStroke(1.dp,scheme.outlineVariant),
        modifier=Modifier.fillMaxWidth()){
        Column(Modifier.background(Brush.horizontalGradient(listOf(scheme.primary.copy(alpha=.055f),Color.Transparent)))
            .padding(14.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
            Text(board.title,Modifier.semantics{heading()},style=MaterialTheme.typography.titleMedium,
                fontWeight=FontWeight.Bold,color=accent)
            if(reading){
                LinearProgressIndicator(modifier=Modifier.fillMaxWidth())
                board.current?.let{Text(it,style=MaterialTheme.typography.bodyMedium)}
            }
            val total=if(board.plannedCount>0)" / "+board.plannedCount else ""
            val values=listOf("Ответили" to board.answered.toString(),"Прочитано" to
                (board.read.toString()+total),"Кодов" to (if(board.read==0 && board.codes==0)"—" else board.codes.toString()))
            BoxWithConstraints(Modifier.fillMaxWidth()){
                if(maxWidth.value/LocalDensity.current.fontScale<226f){
                    Column(verticalArrangement=Arrangement.spacedBy(4.dp)){
                        values.forEach{(label,value)->
                            Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
                                Text(label,Modifier.weight(1f),style=MaterialTheme.typography.bodyMedium,color=scheme.onSurfaceVariant)
                                Text(value,style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
                            }
                        }
                    }
                }else Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
                    values.forEachIndexed{i,(label,value)->
                        if(i>0)Box(Modifier.width(1.dp).height(36.dp).background(scheme.outlineVariant))
                        Column(Modifier.weight(if(i==1)1.3f else 1f).semantics(mergeDescendants=true){},
                            horizontalAlignment=Alignment.CenterHorizontally){
                            Text(value,style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold,
                                color=if(i==2 && board.codes>0)scheme.primary else scheme.onSurface)
                            Text(label,style=MaterialTheme.typography.labelMedium,color=scheme.onSurfaceVariant)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun blockColor(phase:MiniBlockPhase)=when(phase){
    MiniBlockPhase.READING -> MaterialTheme.colorScheme.primary
    MiniBlockPhase.FAULTS,MiniBlockPhase.CLEAR,MiniBlockPhase.LINK -> blockGreen
    MiniBlockPhase.INCOMPLETE,MiniBlockPhase.REFUSED -> blockAmber
    else -> MaterialTheme.colorScheme.onSurfaceVariant
}

@Composable
internal fun MiniBlockStatus(item:MiniBlockItem){
    val scheme=MaterialTheme.colorScheme
    val row=item.block
    val color=blockColor(item.phase)
    val caption=when{
        item.phase==MiniBlockPhase.CLEAR && row?.activeResult!=null && row.storedResult==null -> "Ответил · активных ошибок нет"
        item.phase==MiniBlockPhase.INCOMPLETE && row?.codes.isNullOrEmpty() -> "Ответил · список не подтверждён"
        else -> item.phase.caption
    }
    Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(6.dp)){
        Box(Modifier.size(7.dp).background(color,CircleShape))
        Text(caption,color=color,style=MaterialTheme.typography.bodySmall)
    }
    if(item.earlier)Text("Предыдущее чтение",color=blockAmber,style=MaterialTheme.typography.labelMedium)
    if(row?.activeResult!=null)Text("Активные · "+row.activeResult+
        (row.storedResult?.let{"   Сохранённые · "+it} ?: "   Архив не запрашивался"),
        style=MaterialTheme.typography.bodySmall,color=scheme.onSurfaceVariant)
    if(row?.readNote!=null && item.phase!=MiniBlockPhase.NO_DATA && !row.complete)
        Text(row.readNote,style=MaterialTheme.typography.bodySmall,color=scheme.onSurfaceVariant)
}

@Composable
private fun MiniBlockLine(item:MiniBlockItem,select:((String)->Unit)?){
    val scheme=MaterialTheme.colorScheme
    val block=item.block
    val access=if(select!=null && block!=null)Modifier.clickable(role=Role.Button,
        onClickLabel="Открыть блок"){select(item.id)} else Modifier
    val selected=item.phase==MiniBlockPhase.READING
    val lineColor=if(selected)scheme.primary else scheme.outlineVariant
    Surface(color=if(selected)scheme.primary.copy(alpha=.07f) else scheme.surface,
        shape=RoundedCornerShape(14.dp),border=BorderStroke(1.dp,lineColor),modifier=Modifier.fillMaxWidth()){
        Row(Modifier.fillMaxWidth().then(access).heightIn(min=68.dp).padding(horizontal=12.dp,vertical=11.dp),
            verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)){
            val id=item.id.removePrefix("S6_").substringAfter('/')
            if(id.length<=4 && LocalDensity.current.fontScale<=1.28f){
                Box(Modifier.background(scheme.surfaceVariant,RoundedCornerShape(9.dp))
                    .widthIn(min=36.dp).heightIn(min=36.dp).padding(5.dp),contentAlignment=Alignment.Center){
                    Text(id,style=MaterialTheme.typography.labelLarge,fontFamily=FontFamily.Monospace,
                        fontWeight=FontWeight.Bold,color=scheme.onSurfaceVariant)
                }
            }
            Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(4.dp)){
                Text(item.title,style=MaterialTheme.typography.titleSmall,fontWeight=FontWeight.SemiBold)
                val hint=when{
                    item.catalog -> "По каталогу · "+id
                    block?.networkSystem!=null -> block.readSourceLabel()
                    id.length>4 || LocalDensity.current.fontScale>1.28f -> block?.readSourceLabel()
                    else -> null
                }
                if(hint!=null)Text(hint,style=MaterialTheme.typography.labelSmall,color=scheme.onSurfaceVariant)
                MiniBlockStatus(item)
                if(block!=null && block.codes.any{MiniScaniaFaultReference.ambiguous(block.oemReference,it)})
                    Text(MiniScaniaFaultReference.ambiguityTitle,style=MaterialTheme.typography.labelMedium,color=blockAmber)
            }
            if(item.hasCodes && block!=null){
                Text(block.codes.size.toString(),modifier=Modifier.background(scheme.primaryContainer,RoundedCornerShape(9.dp))
                    .padding(horizontal=10.dp,vertical=5.dp).semantics{contentDescription="Кодов: "+block.codes.size},
                    style=MaterialTheme.typography.titleMedium,color=scheme.onPrimaryContainer,fontWeight=FontWeight.Bold)
            }
            if(select!=null && block!=null)Text("›",color=scheme.onSurfaceVariant,style=MaterialTheme.typography.titleLarge)
        }
    }
}

@Composable
internal fun MiniBlockOverview(rows:List<MiniScanBlock>,planned:List<Pair<String,String>>,currentId:String?,
    reading:Boolean,previous:Boolean,select:(String)->Unit,interest:TruckSystem?=null,oldIds:Set<String> = emptySet(),
    locked:Boolean=false,filterState:MutableState<MiniBlockFilter>?=null){
    val board=remember(rows,planned,currentId,reading,previous,interest,oldIds){
        miniBlockBoard(rows,planned,currentId,reading,previous,interest,oldIds)
    }
    val local=remember{mutableStateOf(MiniBlockFilter.ALL)}
    var filter by (filterState ?: local)
    val scheme=MaterialTheme.colorScheme
    BlockTotals(board,reading)
    if(previous)Text("Результаты не обновлены.",color=blockAmber,style=MaterialTheme.typography.bodyMedium)
    if(oldIds.isNotEmpty() && !previous)Text("Сводка относится к последнему опросу. Более ранние ответы отмечены отдельно.",
        style=MaterialTheme.typography.bodySmall,color=scheme.onSurfaceVariant)
    if(rows.any{it.activeResult!=null})Text("Названия систем определены по адресу и могут отличаться.",
        style=MaterialTheme.typography.bodySmall,color=scheme.onSurfaceVariant)
    if(board.items.isEmpty())return
    Column(Modifier.fillMaxWidth(),verticalArrangement=Arrangement.spacedBy(8.dp)){
        BoxWithConstraints(Modifier.fillMaxWidth()){
            val perRow=if(maxWidth.value/LocalDensity.current.fontScale<318f)2 else 3
            Column(verticalArrangement=Arrangement.spacedBy(6.dp)){
                MiniBlockFilter.entries.chunked(perRow).forEach{group->
                    Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                        group.forEach{option->
                            val active=option==filter
                            val count=board.items.count(option::includes)
                            val size=when(option){
                                MiniBlockFilter.ALL -> .80f
                                MiniBlockFilter.CODES -> 1.12f
                                MiniBlockFilter.MISSING -> 1.32f
                            }
                            Surface(onClick={filter=option},shape=RoundedCornerShape(12.dp),
                                modifier=Modifier.weight(size).heightIn(min=48.dp).semantics{selected=active},
                                color=if(active)scheme.primary else scheme.surfaceVariant,
                                contentColor=if(active)scheme.onPrimary else scheme.onSurface){
                                Box(Modifier.padding(horizontal=4.dp,vertical=8.dp),contentAlignment=Alignment.Center){
                                    Text(option.label+" "+count,style=MaterialTheme.typography.labelLarge,fontWeight=FontWeight.SemiBold)
                                }
                            }
                        }
                    }
                }
            }
        }
        val visible=board.items.filter(filter::includes)
        if(visible.isEmpty())Text(if(reading)"Пока нет подходящих ответов" else "По этому фильтру блоков нет",
            style=MaterialTheme.typography.bodyMedium,color=scheme.onSurfaceVariant)
        visible.forEach{item->key(item.id){MiniBlockLine(item,select.takeUnless{reading || locked})}}
    }
}

@Composable
internal fun MiniBlockCodes(row:MiniScanBlock){
    val scheme=MaterialTheme.colorScheme
    row.codes.forEachIndexed{index,code->
        key(row.id,index,code){
            var raw by remember{mutableStateOf(false)}
            val display=miniOemCodeDisplay(code,row.oemReference).lines()
            val bytes=display.filter{it.startsWith("Запись HEX ") || it.startsWith("GM · запись HEX ")}
            val ambiguous=MiniScaniaFaultReference.ambiguous(row.oemReference,code)
            OutlinedCard(Modifier.fillMaxWidth()){
                Column(Modifier.fillMaxWidth().padding(14.dp),verticalArrangement=Arrangement.spacedBy(7.dp)){
                    if(ambiguous)Text(MiniScaniaFaultReference.ambiguityTitle,color=blockAmber,fontWeight=FontWeight.Bold)
                    SelectionContainer{
                        Column(verticalArrangement=Arrangement.spacedBy(6.dp)){
                            Text(display.first(),style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold,color=scheme.primary)
                            val text=display.drop(1).filterNot{it in bytes || (ambiguous && it==MiniScaniaFaultReference.ambiguityTitle)}.joinToString("\n")
                            if(text.isNotBlank())Text(text,style=MaterialTheme.typography.bodyMedium)
                            if(raw)Text(bytes.joinToString("\n"),style=MaterialTheme.typography.bodySmall,fontFamily=FontFamily.Monospace)
                        }
                    }
                    if(bytes.isNotEmpty())TextButton(onClick={raw=!raw}){
                        Text(if(raw)"Скрыть запись" else "Исходная запись")
                    }
                }
            }
        }
    }
}
