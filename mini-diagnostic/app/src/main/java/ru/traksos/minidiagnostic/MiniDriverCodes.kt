package ru.traksos.minidiagnostic

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

// Keep alternatives together when a code has more than one possible meaning.
internal fun miniFaultDescription(entry:MiniDriverFault):Pair<String,String>{
    val lines=entry.description.trim().lines()
    if(entry.ambiguous || entry.referenceOnly || lines.size==1)return entry.description to ""
    return lines.first() to lines.drop(1).joinToString("\n").trim()
}

internal fun miniInlineCodes(count:Int)=count in 1..4

// Equal codes from two records must still open independently.
internal fun miniToggleFault(current:MiniDriverFault?,next:MiniDriverFault):MiniDriverFault? =
    if(current!=null && current.blockId==next.blockId && current.index==next.index)null else next

@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun MiniDriverAccordion(item:MiniBlockItem,vehicle:String,entries:List<MiniDriverFault>,
    enabled:Boolean,demo:Boolean,open:(Int)->Unit){
    val row=item.block ?: return
    val scheme=MaterialTheme.colorScheme
    val caution=Color(0xFFFFC374)
    var expanded by remember(vehicle,row,enabled,demo){mutableStateOf<MiniDriverFault?>(null)}
    entries.forEach{entry->
        key(entry.blockId,entry.index){
            val active=expanded==entry
            val accent=if(entry.ambiguous)caution else scheme.primary
            val reveal=remember{BringIntoViewRequester()}
            Surface(Modifier.fillMaxWidth().bringIntoViewRequester(reveal),
                color=scheme.surface,shape=RoundedCornerShape(14.dp),
                border=BorderStroke(1.dp,if(active || entry.ambiguous)accent else scheme.outlineVariant)){
                Column {
                    Row(Modifier.fillMaxWidth().heightIn(min=68.dp)
                        .semantics{stateDescription=if(active)"Развёрнуто" else "Свёрнуто"}
                        .clickable(enabled=enabled,role=Role.Button,
                            onClickLabel=if(active)"Свернуть ошибку" else "Раскрыть ошибку"){
                            expanded=miniToggleFault(expanded,entry)
                        }.padding(horizontal=14.dp,vertical=12.dp),
                        verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)){
                        Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(5.dp)){
                            Text(entry.code,style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold,color=accent)
                            if(!active){
                                val brief=when{
                                    entry.ambiguous -> MiniScaniaFaultReference.ambiguityTitle
                                    entry.referenceOnly -> "Возможно · "+entry.description
                                    else -> entry.description
                                }
                                Text(if(row.id=="OBD_ENGINE" && !demo)brief else MiniCardLookup.brief(miniDriverRows(entry,vehicle,demo),brief,vehicle),maxLines=2,overflow=TextOverflow.Ellipsis,style=MaterialTheme.typography.bodyMedium)
                            }
                            if(!demo && (active || entry.status!="Активность неизвестна"))
                                Text(entry.status,style=MaterialTheme.typography.labelMedium,color=scheme.onSurfaceVariant)
                        }
                        Canvas(Modifier.size(20.dp)){
                            val edge=if(active)size.height*.66f else size.height*.34f
                            val tip=Offset(size.width*.5f,size.height-edge)
                            drawLine(accent,Offset(size.width*.18f,edge),tip,2.dp.toPx(),StrokeCap.Round)
                            drawLine(accent,tip,Offset(size.width*.82f,edge),2.dp.toPx(),StrokeCap.Round)
                        }
                    }
                    if(active){
                        HorizontalDivider(color=scheme.outlineVariant)
                        Column(Modifier.fillMaxWidth().padding(horizontal=14.dp,vertical=10.dp),
                            verticalArrangement=Arrangement.spacedBy(8.dp)){
                            if(item.earlier)Text("Предыдущее чтение",color=caution,fontWeight=FontWeight.Bold)
                            if(!row.listRead)Text("Список получен не полностью",color=caution)
                            Text("Описание",style=MaterialTheme.typography.titleSmall,fontWeight=FontWeight.Bold)
                            if(entry.ambiguous)Text(MiniScaniaFaultReference.ambiguityTitle,color=caution,fontWeight=FontWeight.Bold)
                            else if(entry.referenceOnly)Text("Возможное значение. Версия блока не подтверждена.",
                                style=MaterialTheme.typography.bodySmall,color=caution)
                            SelectionContainer{Text(miniFaultDescription(entry).first,style=MaterialTheme.typography.bodyLarge)}
                            Text("Что делать",style=MaterialTheme.typography.titleSmall,fontWeight=FontWeight.Bold,color=scheme.primary)
                            Text(entry.action,style=MaterialTheme.typography.bodyLarge)
                            OutlinedButton(onClick={open(entry.index)},enabled=enabled,
                                modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Открыть карточку")}
                        }
                        LaunchedEffect(reveal){reveal.bringIntoView()}
                    }
                }
            }
        }
    }
}


/** Only reached from an open occurrence. No extra fields on the compact list. */
@Composable
internal fun MiniFaultMethod(entry:MiniDriverFault){
    val label=entry.origin?.let{"Считано через "+it.method} ?: "Протокол чтения не зафиксирован"
    Text(label,style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
}
