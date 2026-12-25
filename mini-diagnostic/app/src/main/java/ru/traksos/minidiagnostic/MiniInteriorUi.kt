package ru.traksos.minidiagnostic

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

@Composable
internal fun MiniVehicleTiles(selected:VehicleKind,enabled:Boolean,onSelect:(VehicleKind)->Unit){
    VehicleKind.entries.chunked(miniAdaptiveColumns()).forEach{pair->
        Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(6.dp)){
            pair.forEach{kind->
                val chosen=kind==selected
                OutlinedCard(onClick={onSelect(kind)},enabled=enabled,
                    modifier=Modifier.weight(1f).fillMaxHeight(),
                    border=androidx.compose.foundation.BorderStroke(if(chosen)2.dp else 1.dp,if(chosen)MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant)){
                    Column(Modifier.fillMaxWidth().heightIn(min=56.dp).padding(horizontal=8.dp,vertical=6.dp),
                        horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.Center){
                        Text(kind.title,style=MaterialTheme.typography.titleSmall,fontWeight=FontWeight.SemiBold,
                            textAlign=androidx.compose.ui.text.style.TextAlign.Center)
                        Text(if(chosen)"Выбрано" else "Выбрать",style=MaterialTheme.typography.labelSmall,
                            color=if(chosen)MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
    }
}

@Composable
internal fun MiniVehicleReadInstruction(show:Boolean,yearSelected:Boolean){
    if(!show)return
    if(!yearSelected)Text("Выберите год и нажмите «Читать машину».",fontWeight=FontWeight.Medium)
    // Safety stays in the normal flow before the physical read action.
    Text(miniReadSafety,style=MaterialTheme.typography.bodySmall)
}

@Composable
internal fun MiniVehicleCivilReference(make:String?,model:String?){
    val text=MiniJ1939CivilReference.text(make,model)
    if(text.isBlank())return
    // Research remains available but does not interrupt the vehicle fields.
    var open by remember(make,model){mutableStateOf(false)}
    WorkshopDisclosure("SAE J1939: справка, не подтверждение связи",open){open=!open}
    if(open)OutlinedCard(Modifier.fillMaxWidth()){
        Text(text,modifier=Modifier.padding(12.dp),style=MaterialTheme.typography.bodySmall)
    }
}

@Composable
internal fun MiniStepHeader(step:MiniMobileStep){
    val titles=listOf("Адаптер","Техника","Блоки","Функции","Данные")
    val index=step.ordinal
    Column(Modifier.fillMaxWidth(),verticalArrangement=Arrangement.spacedBy(6.dp)){
        Row(verticalAlignment=Alignment.CenterVertically){
            Text("Этап "+(index+1)+" из "+titles.size,style=MaterialTheme.typography.labelMedium,color=MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.weight(1f))
            Text(titles[index],style=MaterialTheme.typography.labelMedium,color=MaterialTheme.colorScheme.primary)
        }
        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(4.dp)){
            titles.forEachIndexed{i,_->
                Box(Modifier.weight(1f).height(3.dp).background(if(i<=index)MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant,RoundedCornerShape(2.dp)))
            }
        }
    }
}

@Composable
internal fun MiniEmptyState(title:String,detail:String){
    OutlinedCard(Modifier.fillMaxWidth()){
        Column(Modifier.fillMaxWidth().padding(18.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
            Text(title,style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.SemiBold)
            Text(detail,style=MaterialTheme.typography.bodyMedium,color=MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
