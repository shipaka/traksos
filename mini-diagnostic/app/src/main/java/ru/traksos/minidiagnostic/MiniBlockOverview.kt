package ru.traksos.minidiagnostic

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

private val blockGreen=Color(0xFF76DDB2)
private val blockAmber=Color(0xFFFFC374)

/** A small, unbranded cab outline. Text has its own area even at large font sizes. */
@Composable
internal fun MiniBlockVehicle(vehicle:String,mode:String){
    val scheme=MaterialTheme.colorScheme
    BoxWithConstraints(Modifier.fillMaxWidth()){
        val compact=maxWidth.value/LocalDensity.current.fontScale<265f
        Row(Modifier.fillMaxWidth().heightIn(min=58.dp),verticalAlignment=Alignment.CenterVertically,
            horizontalArrangement=Arrangement.spacedBy(10.dp)){
            Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(4.dp)){
                Text(vehicle,Modifier.semantics{heading()},style=if(compact)MaterialTheme.typography.titleLarge
                    else MaterialTheme.typography.headlineSmall,fontWeight=FontWeight.Bold)
                Text(mode,style=MaterialTheme.typography.labelLarge,color=scheme.onSurfaceVariant)
            }
            if(!compact)Canvas(Modifier.size(92.dp,58.dp)){
                val ink=scheme.onSurfaceVariant
                val accent=scheme.primary
                val unit=size.width/126f
                val glass=scheme.surfaceVariant
                val thin=Stroke(width=1.6f*unit,cap=StrokeCap.Round,join=StrokeJoin.Round)
                fun line(color:Color,vararg xy:Int,fill:Color?=null){
                    val p=Path().apply{
                        moveTo(xy[0]*unit,xy[1]*unit)
                        for(i in 2 until xy.size step 2)lineTo(xy[i]*unit,xy[i+1]*unit)
                    }
                    if(fill!=null)drawPath(p,fill)
                    drawPath(p,color,style=thin)
                }
                line(ink.copy(alpha=.28f),3,73,125,73)
                line(ink,48,54,118,54,118,61,44,61,fill=glass)
                line(ink,70,53,70,41,90,41,90,53)
                line(accent,95,49,116,49)
                line(ink,7,60,7,32,12,15,20,7,52,4,66,10,66,55,58,56,40,65,10,65,7,60,fill=glass)
                line(ink,12,15,43,14,52,4)
                line(ink,43,14,40,35,40,64)
                line(ink,14,20,38,19,36,34,10,34,14,20,fill=scheme.background)
                line(ink,47,19,59,17,59,31,45,34,47,19,fill=scheme.background)
                line(ink,45,38,59,35,59,45)
                line(accent,10,40,36,40)
                line(ink,13,45,33,45,31,52,15,52,13,45,fill=scheme.background)
                line(accent,8,56,16,56,18,59,8,59)
                line(accent,38,56,30,56,28,59,38,59)
                line(ink,7,28,3,28,3,36)
                line(ink,41,27,45,27,45,35)
                line(ink,43,56,47,50,59,50,65,56)
                for(x in listOf(53,92,111)){
                    val center=Offset(x*unit,63f*unit)
                    drawCircle(scheme.background,9f*unit,center)
                    drawCircle(ink,9f*unit,center,style=thin)
                    drawCircle(accent,4f*unit,center,style=thin)
                }
            }
        }
    }
}

/** Each short mark represents one known address, not a percent of vehicle health. */
@Composable
private fun BlockReadStrip(board:MiniBlockBoard){
    val scheme=MaterialTheme.colorScheme
    val slots=board.items.filter{!it.earlier}
    if(slots.size !in 2..40 || board.plannedCount!=slots.size)return
    Canvas(Modifier.fillMaxWidth().height(5.dp)){
        val gap=2.dp.toPx()
        val w=(size.width-gap*(slots.size-1))/slots.size
        if(w<=0f)return@Canvas
        slots.forEachIndexed{i,item->
            val color=when{
                item.block?.listRead==true -> blockGreen
                item.phase==MiniBlockPhase.READING -> scheme.primary
                item.phase==MiniBlockPhase.INCOMPLETE || item.phase==MiniBlockPhase.REFUSED -> blockAmber
                else -> scheme.outlineVariant
            }
            drawRoundRect(color,Offset((w+gap)*i,0f),Size(w,size.height),CornerRadius(1.5.dp.toPx()))
        }
    }
}

@Composable
internal fun MiniBlockDetail(item:MiniBlockItem){
    val row=item.block
    val scheme=MaterialTheme.colorScheme
    Surface(color=scheme.surface,shape=RoundedCornerShape(18.dp),modifier=Modifier.fillMaxWidth(),
        border=BorderStroke(1.dp,scheme.outlineVariant)){
        Column(Modifier.padding(16.dp),verticalArrangement=Arrangement.spacedBy(7.dp)){
            Text(item.title,Modifier.semantics{heading()},style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
            if(item.catalog)Text("Возможный блок по каталогу",style=MaterialTheme.typography.bodySmall,color=scheme.onSurfaceVariant)
            if(row!=null && row.networkSystem!=null)Text(row.readSourceLabel(),style=MaterialTheme.typography.bodySmall,color=scheme.onSurfaceVariant)
            MiniBlockStatus(item)
            if(row!=null && row.codes.isNotEmpty()){
                Text("Выберите ошибку, чтобы узнать, что делать.",style=MaterialTheme.typography.bodyMedium,color=scheme.onSurfaceVariant)
            }
            if(item.noAnswer)Text("Состояние блока неизвестно. Проверьте подключение и комплектацию машины.",
                style=MaterialTheme.typography.bodyMedium,color=scheme.onSurfaceVariant)
        }
    }
}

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
    Surface(color=scheme.surface,modifier=Modifier.fillMaxWidth(),
        shape=if(onDetails==null)RoundedCornerShape(14.dp) else RoundedCornerShape(0.dp)){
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
        board.previous -> scheme.onSurfaceVariant
        reading -> scheme.primary
        board.read==0 || board.read<board.total -> blockAmber
        else -> blockGreen
    }
    Surface(shape=RoundedCornerShape(18.dp),color=scheme.surface,border=BorderStroke(1.dp,scheme.outlineVariant),
        modifier=Modifier.fillMaxWidth()){
        Column(Modifier.background(Brush.horizontalGradient(listOf(accent.copy(alpha=.095f),Color.Transparent)))
            .padding(14.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
            Text(board.title,Modifier.semantics{heading()},style=MaterialTheme.typography.titleMedium,
                fontWeight=FontWeight.Bold,color=accent)
            if(reading){
                LinearProgressIndicator(modifier=Modifier.fillMaxWidth())
                board.current?.let{Text(it,style=MaterialTheme.typography.bodyMedium)}
            }
            BlockReadStrip(board)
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
                            Text(value,style=MaterialTheme.typography.headlineSmall,fontWeight=FontWeight.Bold,
                                color=when{
                                    i==2 && board.codes>0 -> scheme.primary
                                    i==1 && board.read>0 -> blockGreen
                                    else -> scheme.onSurface
                                })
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
internal fun MiniBlockStatus(item:MiniBlockItem,showCount:Boolean=true){
    val scheme=MaterialTheme.colorScheme
    val row=item.block
    val color=blockColor(item.phase)
    val caption=when{
        item.phase==MiniBlockPhase.FAULTS && row!=null -> if(showCount)"Ответил · "+miniFaultCount(row.codes.size) else "Ответил"
        showCount && item.phase==MiniBlockPhase.INCOMPLETE && row!=null && row.codes.isNotEmpty() -> "Список неполный · "+miniFaultCount(row.codes.size)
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
            val badge=item.hasCodes && block!=null && LocalDensity.current.fontScale<=1.28f
            Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(4.dp)){
                val label=item.title.substringBefore(" · ")
                Text(label,style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
                val variant=item.title.substringAfter(" · ","")
                if(variant.isNotEmpty())Text(variant,style=MaterialTheme.typography.bodySmall,color=scheme.onSurfaceVariant)
                val hint=when{
                    item.catalog -> "По каталогу · "+id
                    block?.networkSystem!=null -> block.readSourceLabel()
                    else -> null
                }
                if(hint!=null)Text(hint,style=MaterialTheme.typography.labelSmall,color=scheme.onSurfaceVariant)
                MiniBlockStatus(item,showCount=!badge)
            }
            if(badge && block!=null){
                Box(Modifier.background(scheme.primaryContainer,RoundedCornerShape(10.dp))
                    .widthIn(min=36.dp).heightIn(min=36.dp).padding(horizontal=7.dp,vertical=4.dp),
                    contentAlignment=Alignment.Center){
                    Text(miniFaultCount(block.codes.size),
                        style=MaterialTheme.typography.labelLarge,color=scheme.onPrimaryContainer,fontWeight=FontWeight.Bold)
                }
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
    if(!reading && rows.any{it.codes.isNotEmpty()})Text("Выберите блок, чтобы увидеть его ошибки.",
        style=MaterialTheme.typography.bodyMedium,color=scheme.onSurfaceVariant)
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
                                MiniBlockFilter.ALL -> .70f
                                MiniBlockFilter.CODES -> 1.27f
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

/** A separate dialog keeps the parent's list, filter and scroll position alive. */
@Composable
internal fun MiniBlockCodes(item:MiniBlockItem,vehicle:String,enabled:Boolean=true,demo:Boolean=false){
    val row=item.block ?: return
    if(row.codes.isEmpty())return
    val scheme=MaterialTheme.colorScheme
    val entries=remember(row,demo){row.codes.indices.map{requireNotNull(miniDriverFault(row,it,demo))}}
    var selected by remember(vehicle,row,enabled,demo){mutableStateOf<Int?>(null)}
    entries.forEach{entry->
        key(entry.blockId,entry.index){
            val color=if(entry.ambiguous)blockAmber else scheme.primary
            Surface(onClick={selected=entry.index},enabled=enabled,modifier=Modifier.fillMaxWidth(),
                color=scheme.surface,shape=RoundedCornerShape(14.dp),
                border=BorderStroke(1.dp,if(entry.ambiguous)blockAmber else scheme.outlineVariant)){
                Row(Modifier.fillMaxWidth().heightIn(min=68.dp).padding(horizontal=14.dp,vertical=12.dp),
                    verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)){
                    Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(5.dp)){
                        Text(entry.code,style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold,color=color)
                        val brief=when{
                            entry.ambiguous -> MiniScaniaFaultReference.ambiguityTitle
                            entry.referenceOnly -> "Возможно · "+entry.description
                            else -> entry.description
                        }
                        Text(brief,maxLines=2,overflow=TextOverflow.Ellipsis,style=MaterialTheme.typography.bodyMedium)
                        if(row.activeResult!=null)Text(entry.status,style=MaterialTheme.typography.labelMedium,color=scheme.onSurfaceVariant)
                    }
                    Text("›",style=MaterialTheme.typography.headlineSmall,color=color)
                }
            }
        }
    }
    val current=selected?.let{entries.getOrNull(it)}
    if(enabled && current!=null){
        MiniDriverFaultDialog(vehicle,item,current,entries.size,demo,{selected=null}){next->
            if(next in entries.indices)selected=next
        }
    }
}

@Composable
private fun MiniDriverFaultDialog(vehicle:String,item:MiniBlockItem,entry:MiniDriverFault,total:Int,
    demo:Boolean,close:()->Unit,go:(Int)->Unit){
    val row=item.block ?: return
    val scheme=MaterialTheme.colorScheme
    MiniFullscreenDialog("Карточка ошибки",close){
        if(demo)Text("ДЕМО · без подключения",Modifier.padding(horizontal=16.dp,vertical=6.dp),
            color=scheme.primary,style=MaterialTheme.typography.labelLarge)
        Row(Modifier.fillMaxWidth().padding(horizontal=16.dp,vertical=10.dp),
            verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)){
            Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(3.dp)){
                Text(vehicle,style=MaterialTheme.typography.bodySmall,color=scheme.onSurfaceVariant)
                Text(item.title,Modifier.semantics{heading()},style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
            }
            Text((entry.index+1).toString()+" из "+total,style=MaterialTheme.typography.labelLarge,color=scheme.onSurfaceVariant)
        }
        key(entry.blockId,entry.index){
            var technical by remember{mutableStateOf(false)}
            Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),
                verticalArrangement=Arrangement.spacedBy(14.dp)){
                Surface(shape=RoundedCornerShape(18.dp),color=scheme.surface,
                    border=BorderStroke(1.dp,scheme.outlineVariant),modifier=Modifier.fillMaxWidth()){
                    Column(Modifier.padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                        SelectionContainer{Text(entry.code,style=MaterialTheme.typography.headlineSmall,
                            fontWeight=FontWeight.Bold,color=scheme.primary)}
                        if(item.earlier)Text("Предыдущее чтение",color=blockAmber,fontWeight=FontWeight.Bold)
                        if(!row.listRead)Text("Список получен не полностью",color=blockAmber)
                        if(!demo)Text(entry.status,style=MaterialTheme.typography.bodyMedium,color=scheme.onSurfaceVariant)
                        HorizontalDivider(color=scheme.outlineVariant)
                        Text("Описание",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
                        if(entry.ambiguous)Text(MiniScaniaFaultReference.ambiguityTitle,color=blockAmber,fontWeight=FontWeight.Bold)
                        else if(entry.referenceOnly)Text("Возможное значение. Версия блока не подтверждена.",
                            style=MaterialTheme.typography.bodySmall,color=blockAmber)
                        SelectionContainer{Text(entry.description,style=MaterialTheme.typography.bodyLarge)}
                    }
                }
                Surface(Modifier.fillMaxWidth(),color=scheme.primary.copy(alpha=.075f),
                    shape=RoundedCornerShape(16.dp),border=BorderStroke(1.dp,scheme.primary.copy(alpha=.35f))){
                    Column(Modifier.padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                        Text("Что делать",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold,color=scheme.primary)
                        Text(entry.action,style=MaterialTheme.typography.bodyLarge)
                    }
                }
                if(!demo){
                    WorkshopDisclosure("Для мастера",technical){technical=!technical}
                    if(technical)SelectionContainer{
                        Column(verticalArrangement=Arrangement.spacedBy(6.dp)){
                            Text(row.readSourceLabel(),style=MaterialTheme.typography.labelLarge)
                            Text(entry.technical,style=MaterialTheme.typography.bodyMedium)
                        }
                    }
                }
            }
        }
        HorizontalDivider(color=scheme.outlineVariant)
        if(total>1)Row(Modifier.fillMaxWidth().padding(horizontal=16.dp,vertical=10.dp),
            horizontalArrangement=Arrangement.spacedBy(10.dp)){
            OutlinedButton(onClick={go(entry.index-1)},enabled=entry.index>0,contentPadding=PaddingValues(5.dp),
                modifier=Modifier.weight(1f).heightIn(min=52.dp)){Text("Предыдущая")}
            Button(onClick={go(entry.index+1)},enabled=entry.index+1<total,contentPadding=PaddingValues(5.dp),
                modifier=Modifier.weight(1f).heightIn(min=52.dp)){Text("Следующая")}
        }else TextButton(onClick=close,modifier=Modifier.fillMaxWidth().heightIn(min=52.dp)){Text("К списку ошибок")}
    }
}
