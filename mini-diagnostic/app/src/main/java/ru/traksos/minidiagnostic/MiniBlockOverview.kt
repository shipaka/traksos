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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

private val blockGreen=Color(0xFF76DDB2)
private val blockAmber=Color(0xFFFFC374)

@Composable
internal fun MiniBlockVehicle(vehicle:String,mode:String){
    val scheme=MaterialTheme.colorScheme
    val photo=remember(vehicle){miniSeriesPhoto(vehicle)}
    BoxWithConstraints(Modifier.fillMaxWidth()){
        val compact=maxWidth.value/LocalDensity.current.fontScale<265f
        Row(Modifier.fillMaxWidth().heightIn(min=56.dp),verticalAlignment=Alignment.CenterVertically,
            horizontalArrangement=Arrangement.spacedBy(10.dp)){
            Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(4.dp)){
                Text(vehicle,Modifier.semantics{heading()},style=if(photo!=null || compact)MaterialTheme.typography.titleMedium
                    else MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
                Text(mode,style=MaterialTheme.typography.labelLarge,color=scheme.onSurfaceVariant)
            }
            if(photo!=null && !compact)MiniSeriesImage(photo,Modifier.size(116.dp,74.dp))
        }
    }
}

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
            Text(item.driverTitle(),Modifier.semantics{heading()},style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
            item.driverHint()?.let{Text(it,style=MaterialTheme.typography.bodySmall,color=scheme.onSurfaceVariant)}
            if(row!=null && row.networkSystem!=null)Text(row.readSourceLabel(),style=MaterialTheme.typography.bodySmall,color=scheme.onSurfaceVariant)
            if(item.option)Text("Возможное оборудование · наличие не подтверждено",style=MaterialTheme.typography.bodyMedium)
            if(item.seenBefore)Text("При прошлой диагностике этой машины блок отвечал.",color=blockAmber)
            MiniBlockStatus(item)
            if(row!=null && row.codes.isNotEmpty()){
                Text("Выберите ошибку, чтобы узнать, что делать.",style=MaterialTheme.typography.bodyMedium,color=scheme.onSurfaceVariant)
            }
            miniBlockAdvice(item)?.let{advice->
                Text(advice,style=MaterialTheme.typography.bodyMedium,
                    color=if(miniEquipment(item.id)?.kind==MiniEquipmentKind.CORE && row?.listRead!=true)blockAmber else scheme.onSurfaceVariant)
            }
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
        board.incomplete || board.read==0 -> blockAmber
        board.items.any{it.option} -> scheme.onSurface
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
                board.current?.let{Text("Сейчас · "+it,style=MaterialTheme.typography.bodyMedium)}
            }
            if(reading)BlockReadStrip(board)
            val codeCount=if(board.read==0 && board.codes==0)"—" else board.codes.toString()
            val withCodes=board.items.count{(board.previous || !it.earlier) && it.hasCodes}
            val values=if(!reading && board.read>0 && board.read==board.answered)
                listOf("Прочитано" to board.read.toString(),"С кодами" to withCodes.toString(),"Кодов" to codeCount)
            else listOf("Ответили" to board.answered.toString(),"Прочитано" to board.read.toString(),"Кодов" to codeCount)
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
                                    label=="Прочитано" && board.read>0 -> blockGreen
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
    MiniBlockPhase.CLEAR -> blockGreen
    MiniBlockPhase.LINK -> MaterialTheme.colorScheme.onSurfaceVariant
    MiniBlockPhase.FAULTS -> blockAmber
    MiniBlockPhase.INCOMPLETE,MiniBlockPhase.REFUSED -> blockAmber
    else -> MaterialTheme.colorScheme.onSurfaceVariant
}

@Composable
internal fun MiniBlockStatus(item:MiniBlockItem,showCount:Boolean=true,compact:Boolean=false){
    val scheme=MaterialTheme.colorScheme
    val row=item.block
    val color=blockColor(item.phase)
    val caption=when{
        item.phase==MiniBlockPhase.FAULTS && row!=null -> if(showCount)"Ответил · "+miniFaultCount(row.codes.size) else "Ответил"
        showCount && item.phase==MiniBlockPhase.INCOMPLETE && row!=null && row.codes.isNotEmpty() -> "Список неполный · "+miniFaultCount(row.codes.size)
        item.phase==MiniBlockPhase.CLEAR && row?.readNote==miniClosedEmpty -> miniClosedEmpty
        item.phase==MiniBlockPhase.CLEAR && row?.activeResult!=null && row.storedResult==null -> "Ответил · активных ошибок нет"
        item.phase==MiniBlockPhase.INCOMPLETE && row?.codes.isNullOrEmpty() -> "Ответил · список не подтверждён"
        else -> item.phase.caption
    }
    Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(6.dp)){
        Box(Modifier.size(7.dp).background(color,CircleShape))
        Text(caption,color=color,style=MaterialTheme.typography.bodySmall)
    }
    if(item.earlier)Text("Предыдущее чтение",color=blockAmber,style=MaterialTheme.typography.labelMedium)
    if(compact)return
    if(row?.activeResult!=null)Text("Активные · "+row.activeResult+
        (row.storedResult?.let{"   Сохранённые · "+it} ?: "   Архив не запрашивался"),
        style=MaterialTheme.typography.bodySmall,color=scheme.onSurfaceVariant)
    row?.ecuIdentity?.let{Text("Идентификация · "+it,style=MaterialTheme.typography.bodyMedium)}
    if(row?.readNote!=null && (item.phase!=MiniBlockPhase.NO_DATA || row.linkOnly) && !row.complete)
        Text(row.readNote,style=MaterialTheme.typography.bodySmall,color=scheme.onSurfaceVariant)
}

@Composable
private fun MiniBlockLine(item:MiniBlockItem,select:((String)->Unit)?,optionCaption:String?=null){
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
                val label=item.driverTitle().substringBefore(" · ")+block?.protocolLabel?.let{" ($it)"}.orEmpty()
                Text(label,style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
                val variant=item.driverTitle().substringAfter(" · ","")
                if(variant.isNotEmpty())Text(variant,style=MaterialTheme.typography.bodySmall,color=scheme.onSurfaceVariant)
                val hint=item.driverHint() ?: when{
                    item.catalog -> "По каталогу · "+id
                    block?.networkSystem!=null -> block.readSourceLabel()
                    else -> null
                }
                if(hint!=null)Text(hint,style=MaterialTheme.typography.labelSmall,color=scheme.onSurfaceVariant)
                if(optionCaption!=null)Text(optionCaption,style=MaterialTheme.typography.bodySmall,color=scheme.onSurfaceVariant)
                else {
                    if(item.seenBefore)Text("Раньше отвечал",style=MaterialTheme.typography.labelMedium,color=blockAmber)
                    MiniBlockStatus(item,showCount=!badge,compact=true)
                }
            }
            if(badge && block!=null){
                Box(Modifier.background(blockAmber.copy(alpha=.12f),RoundedCornerShape(10.dp))
                    .widthIn(min=36.dp).heightIn(min=36.dp).padding(horizontal=7.dp,vertical=4.dp),
                    contentAlignment=Alignment.Center){
                    Text(miniFaultCount(block.codes.size),
                        style=MaterialTheme.typography.labelLarge,color=blockAmber,fontWeight=FontWeight.Bold)
                }
            }
            if(select!=null && block!=null)Text("›",color=scheme.onSurfaceVariant,style=MaterialTheme.typography.titleLarge)
        }
    }
}

@Composable
private fun MiniPriorityNotice(check:MiniReadAttention,archived:Boolean){
    val scheme=MaterialTheme.colorScheme
    val color=if(check.warning)blockAmber else scheme.onSurfaceVariant
    Surface(color=color.copy(alpha=.085f),shape=RoundedCornerShape(14.dp),
        border=BorderStroke(1.dp,color.copy(alpha=.45f)),modifier=Modifier.fillMaxWidth()){
        Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(5.dp)){
            Text(if(archived)"Основные блоки на момент чтения" else if(check.warning)"Важно · проверьте основные блоки" else "Опрос основных блоков не завершён",
                style=MaterialTheme.typography.titleSmall,fontWeight=FontWeight.Bold,color=color)
            Text(check.summary,style=MaterialTheme.typography.bodyMedium)
            if(check.warning && !archived)Text("Повторите чтение этих блоков отдельно. При повторном сбое покажите журнал мастеру.",
                style=MaterialTheme.typography.bodySmall,color=scheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun MiniGearboxQuestion(check:MiniReadAttention,gearbox:MutableState<MiniGearbox>){
    val scheme=MaterialTheme.colorScheme
    var asking by remember(gearbox){mutableStateOf(false)}
    val caption=when(gearbox.value){
        MiniGearbox.UNKNOWN -> if(check.gearboxAlternate)"Уточнить вариант КПП" else "Уточнить тип коробки передач"
        MiniGearbox.ROBOT -> "КПП · робот"
        MiniGearbox.MANUAL -> "КПП · механика"
    }
    Surface(onClick={asking=true},shape=RoundedCornerShape(12.dp),
        color=scheme.primary.copy(alpha=.08f),modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
        Row(Modifier.padding(horizontal=12.dp,vertical=6.dp),verticalAlignment=Alignment.CenterVertically,
            horizontalArrangement=Arrangement.spacedBy(8.dp)){
            Text(caption,Modifier.weight(1f),style=MaterialTheme.typography.bodyMedium,color=scheme.primary)
            Text("›",style=MaterialTheme.typography.titleLarge,color=scheme.primary)
        }
    }
    if(asking)AlertDialog(onDismissRequest={asking=false},title={Text("Какая коробка на машине?")},text={
        Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(6.dp)){
            Text("Выбор уточнит подсказку только для этого чтения. У коробки могут быть разные варианты блока. Достаточно прочитать подходящий.")
            MiniGearbox.entries.forEach{option->
                OutlinedButton(onClick={gearbox.value=option;asking=false},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                    Text(option.caption)
                }
            }
        }
    },confirmButton={TextButton(onClick={asking=false}){Text("Закрыть")}})
}

@Composable
internal fun MiniBlockOverview(rows:List<MiniScanBlock>,planned:List<Pair<String,String>>,currentId:String?,
    reading:Boolean,previous:Boolean,select:(String)->Unit,interest:TruckSystem?=null,oldIds:Set<String> = emptySet(),
    locked:Boolean=false,filterState:MutableState<MiniBlockFilter>?=null,
    gearboxState:MutableState<MiniGearbox>?=null,archiveTitle:String?=null,
    linkChecks:Set<String> = emptySet(),incomplete:Boolean=false,pageState:MutableIntState?=null,
    known:Set<String> = emptySet()){
    val localGearbox=remember(rows,planned){mutableStateOf(MiniGearbox.UNKNOWN)}
    val gearbox=gearboxState ?: localGearbox
    val board=remember(rows,planned,currentId,reading,previous,interest,oldIds,linkChecks,incomplete,known,gearbox.value){
        miniBlockBoard(rows,planned,currentId,reading,previous,interest,oldIds,linkChecks,incomplete,known,gearbox.value)
    }
    val tabs=MiniBlockFilter.entries.filter{it==MiniBlockFilter.ALL || (!reading && board.items.any(it::includes))}
    val local=remember{mutableStateOf(MiniBlockFilter.ALL)}
    var selectedFilter by (filterState ?: local)
    val filter=selectedFilter.takeIf{it in tabs} ?: MiniBlockFilter.ALL
    val localPage=remember{mutableIntStateOf(0)}
    var page by (pageState ?: localPage)
    val groups=remember(board,filter,reading){miniResultGroups(board.items,filter,reading)}
    val activeIndex=if(reading)groups.indexOfFirst{it.second.phase==MiniBlockPhase.READING} else -1
    val slice=MiniResultSlice(groups.size,if(activeIndex>=0)activeIndex/MINI_RESULT_SIZE else page)
    val scheme=MaterialTheme.colorScheme
    val check=if(!reading && !previous)miniReadAttention(board.items,gearbox.value) else null
    if(check!=null && check.summary.isNotBlank())MiniPriorityNotice(check,archiveTitle!=null)
    val lost=board.items.filter{it.seenBefore && !it.earlier}
    if(lost.isNotEmpty()){
        val names=lost.take(3).joinToString{it.driverTitle().substringBefore(" · ")}
        val other=if(lost.size>3)" и ещё "+(lost.size-3) else ""
        val notice=if(lost.size==1)"Блок «"+names+"» раньше отвечал. Сейчас ответа нет."
            else "Раньше отвечали, сейчас нет · "+names+other+"."
        Text(notice+" Повторите проверку.",
            color=blockAmber,style=MaterialTheme.typography.bodyMedium)
    }
    BlockTotals(if(archiveTitle!=null)board.copy(title=archiveTitle) else board,reading)
    if(previous)Text("Результаты не обновлены.",color=blockAmber,style=MaterialTheme.typography.bodyMedium)
    if(oldIds.isNotEmpty() && !previous)Text("Сводка относится к последнему опросу. Более ранние ответы отмечены отдельно.",
        style=MaterialTheme.typography.bodySmall,color=scheme.onSurfaceVariant)
    if(rows.any{it.activeResult!=null})Text("Названия систем определены по адресу и могут отличаться.",
        style=MaterialTheme.typography.bodySmall,color=scheme.onSurfaceVariant)
    if(board.items.isEmpty())return
    Column(Modifier.fillMaxWidth(),verticalArrangement=Arrangement.spacedBy(8.dp)){
        if(tabs.size>1)BoxWithConstraints(Modifier.fillMaxWidth()){
            val perRow=if(tabs.size==4 || maxWidth.value/LocalDensity.current.fontScale<318f)2 else 3
            Column(verticalArrangement=Arrangement.spacedBy(6.dp)){
                tabs.chunked(perRow).forEach{group->
                    Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                        group.forEach{option->
                            val active=option==filter
                            val count=board.items.count(option::includes)
                            val size=when(option){
                                MiniBlockFilter.ALL -> .70f
                                MiniBlockFilter.CODES -> 1.27f
                                MiniBlockFilter.MISSING,MiniBlockFilter.OPTIONS -> 1.32f
                            }
                            Surface(onClick={selectedFilter=option;page=0},shape=RoundedCornerShape(12.dp),
                                modifier=Modifier.weight(size).heightIn(min=48.dp).semantics{selected=active},
                                color=if(active)scheme.primary else scheme.surfaceVariant,
                                contentColor=if(active)scheme.onPrimary else scheme.onSurface){
                                Box(Modifier.padding(horizontal=4.dp,vertical=8.dp),contentAlignment=Alignment.Center){
                                    Text(if(option==MiniBlockFilter.OPTIONS)option.label else option.label+" "+count,
                                        style=MaterialTheme.typography.labelLarge,fontWeight=FontWeight.SemiBold)
                                }
                            }
                        }
                    }
                }
            }
        }
        if(filter==MiniBlockFilter.OPTIONS){
            Text("Возможная комплектация",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.SemiBold)
            Text("По этим адресам нет ответа. Часть оборудования может отсутствовать или отвечать по другому адресу.",
                style=MaterialTheme.typography.bodySmall,color=scheme.onSurfaceVariant)
        }
        if(groups.isEmpty())Text(if(reading)"Пока нет подходящих ответов" else "Ответов нет. Проверьте подключение.",
            style=MaterialTheme.typography.bodyMedium,color=scheme.onSurfaceVariant)
        if(archiveTitle==null && check?.gearboxQuestion==true &&
            (filter==MiniBlockFilter.OPTIONS || filter==MiniBlockFilter.ALL &&
                (MiniBlockFilter.OPTIONS !in tabs || gearbox.value!=MiniGearbox.UNKNOWN)))MiniGearboxQuestion(check,gearbox)
        val render:@Composable ()->Unit={
            for(i in slice.indices){
                val (label,item)=groups[i]
                if(label.isNotEmpty() && (i==slice.start || groups[i-1].first!=label)){
                    Text(label,Modifier.semantics{heading()},style=MaterialTheme.typography.labelLarge,
                        color=scheme.onSurfaceVariant)
                }
                key(item.id){MiniBlockLine(item,select.takeUnless{reading || locked},
                    if(item.option)miniOptionCaption(item,gearbox.value,board.items) else null)}
            }
        }
        if(reading){
            render()
            if(slice.last>0)Text("Проверки ${slice.start+1}–${slice.end} из ${slice.count}",
                style=MaterialTheme.typography.labelMedium)
        }else MiniResultList(slice,if(filter==MiniBlockFilter.OPTIONS)"Адреса" else "Блоки",{page=it},render)
    }
}

/** A separate dialog keeps the parent's list, filter and scroll position alive. */
@Composable
internal fun MiniBlockCodes(item:MiniBlockItem,vehicle:String,enabled:Boolean=true,demo:Boolean=false){
    val row=item.block ?: return
    if(row.codes.isEmpty())return
    val scheme=MaterialTheme.colorScheme
    val count=row.codes.size
    var selected by remember(vehicle,row,enabled,demo){mutableStateOf<Int?>(null)}
    var page by remember(vehicle,row){mutableIntStateOf(0)}
    val slice=MiniResultSlice(count,page)
    val entries=remember(row,demo,slice.page){slice.indices.map{requireNotNull(miniDriverFault(row,it,demo))}}
    if(miniInlineCodes(count)){
        MiniDriverAccordion(item,vehicle,entries,enabled,demo){selected=it}
    }else MiniResultList(slice,"Ошибки",{page=it}){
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
                        Text(if(row.id=="OBD_ENGINE" && !demo)brief else MiniCardLookup.brief(miniDriverRows(entry,vehicle,demo),brief,vehicle),maxLines=2,overflow=TextOverflow.Ellipsis,style=MaterialTheme.typography.bodyMedium)
                        if(!demo && entry.status!="Активность неизвестна")Text(entry.status,style=MaterialTheme.typography.labelMedium,color=scheme.onSurfaceVariant)
                    }
                    Text("›",style=MaterialTheme.typography.headlineSmall,color=color)
                }
            }
        }
    }
    }
    val current=selected?.let{miniDriverFault(row,it,demo)}
    if(enabled && current!=null){
        MiniDriverFaultDialog(vehicle,item,current,count,demo,{selected=null}){next->
            if(next in row.codes.indices){
                selected=next
                page=next/MINI_RESULT_SIZE
            }
        }
    }
}

@Composable
internal fun MiniDriverFaultDialog(vehicle:String,item:MiniBlockItem,entry:MiniDriverFault,total:Int,
    demo:Boolean,close:()->Unit,go:(Int)->Unit){
    val row=item.block ?: return
    val scheme=MaterialTheme.colorScheme
    MiniFullscreenDialog("Карточка ошибки",close){
        if(demo)Text("ДЕМО · без подключения",Modifier.padding(horizontal=16.dp,vertical=6.dp),
            color=scheme.primary,style=MaterialTheme.typography.labelLarge)
        key(entry.blockId,entry.index){
            var expanded by remember{mutableStateOf(false)}
            val matches=miniDriverRows(entry,vehicle,demo)
            val description=miniFaultDescription(entry)
            Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),
                verticalArrangement=Arrangement.spacedBy(14.dp)){
                Column(verticalArrangement=Arrangement.spacedBy(4.dp)){
                    Text(vehicle,style=MaterialTheme.typography.bodySmall,color=scheme.onSurfaceVariant)
                    Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically,
                        horizontalArrangement=Arrangement.spacedBy(8.dp)){
                        Text(item.driverTitle(),Modifier.weight(1f).semantics{heading()},
                            style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
                        Text("${entry.index+1} из $total",style=MaterialTheme.typography.labelLarge,color=scheme.onSurfaceVariant)
                    }
                }
                Surface(shape=RoundedCornerShape(18.dp),color=scheme.surface,
                    border=BorderStroke(1.dp,scheme.outlineVariant),modifier=Modifier.fillMaxWidth()){
                    Column(Modifier.padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                        SelectionContainer{Text(entry.code,style=MaterialTheme.typography.headlineSmall,
                            fontWeight=FontWeight.Bold,color=scheme.primary)}
                        if(item.earlier)Text("Предыдущее чтение",color=blockAmber,fontWeight=FontWeight.Bold)
                        if(!row.listRead)Text("Список получен не полностью",color=blockAmber)
                        if(!demo){
                            Text(entry.status,style=MaterialTheme.typography.bodyMedium,color=scheme.onSurfaceVariant)
                        }
                        HorizontalDivider(color=scheme.outlineVariant)
                        Text("Описание",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
                        if(entry.ambiguous)Text(MiniScaniaFaultReference.ambiguityTitle,color=blockAmber,fontWeight=FontWeight.Bold)
                        else if(entry.referenceOnly)Text("Возможное значение. Версия блока не подтверждена.",
                            style=MaterialTheme.typography.bodySmall,color=blockAmber)
                        SelectionContainer{Text(description.first,style=MaterialTheme.typography.bodyLarge)}
                    }
                }
                Surface(Modifier.fillMaxWidth(),color=scheme.primary.copy(alpha=.075f),
                    shape=RoundedCornerShape(16.dp),border=BorderStroke(1.dp,scheme.primary.copy(alpha=.35f))){
                    Column(Modifier.padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                        Text("Что делать",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold,color=scheme.primary)
                        Text(entry.action,style=MaterialTheme.typography.bodyLarge)
                    }
                }
                if(!demo || description.second.isNotEmpty() || matches.isNotEmpty()){
                    WorkshopDisclosure("Расширенное описание",expanded){expanded=!expanded}
                    if(expanded){
                        if(description.second.isNotEmpty())SelectionContainer{Text(description.second)}
                        MiniCardMatches(matches)
                        if(!demo)SelectionContainer{
                          Column(verticalArrangement=Arrangement.spacedBy(8.dp)){
                            Text("Данные чтения",style=MaterialTheme.typography.titleSmall,fontWeight=FontWeight.Bold)
                            MiniFaultMethod(entry)
                            entry.origin?.let{source->
                                Text("Канал чтения",style=MaterialTheme.typography.labelLarge)
                                Text(source.channel,style=MaterialTheme.typography.bodyMedium)
                                val related=MiniFaultOrigins.otherMethods(entry,item)
                                if(related.isNotEmpty()){
                                    Text("Тот же код в других ответах",style=MaterialTheme.typography.labelLarge)
                                    for(label in related)Text(label,style=MaterialTheme.typography.bodySmall)
                                    Text("Сверьте блок и статус каждой записи отдельно.",style=MaterialTheme.typography.bodySmall)
                                }
                            }
                            if(entry.technical.isNotBlank())Text(entry.technical,style=MaterialTheme.typography.bodyMedium)
                          }
                        }
                    }
                }
            }
        }
        HorizontalDivider(color=scheme.outlineVariant)
        if(total>1)Row(Modifier.fillMaxWidth().padding(horizontal=16.dp,vertical=10.dp),
            horizontalArrangement=Arrangement.spacedBy(10.dp)){
            OutlinedButton(onClick={go(entry.index-1)},enabled=entry.index>0,contentPadding=PaddingValues(5.dp),
                modifier=Modifier.weight(1f).heightIn(min=52.dp)){Text("Предыдущая",style=MaterialTheme.typography.labelMedium)}
            Button(onClick={go(entry.index+1)},enabled=entry.index+1<total,contentPadding=PaddingValues(5.dp),
                modifier=Modifier.weight(1f).heightIn(min=52.dp)){Text("Следующая",style=MaterialTheme.typography.labelMedium)}
        }else TextButton(onClick=close,modifier=Modifier.fillMaxWidth().heightIn(min=52.dp)){Text("К списку ошибок")}
    }
}
