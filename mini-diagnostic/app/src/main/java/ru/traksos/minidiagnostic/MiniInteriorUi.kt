package ru.traksos.minidiagnostic

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

@Composable
internal fun MiniVehicleTiles(selected:VehicleKind,enabled:Boolean,onSelect:(VehicleKind)->Unit){
    val shortWindow=LocalConfiguration.current.screenHeightDp/LocalDensity.current.fontScale.coerceAtLeast(1f)<720f
    if(shortWindow){
        VehicleKind.entries.forEach{kind->
            val chosen=kind==selected
            OutlinedCard(onClick={onSelect(kind)},enabled=enabled,modifier=Modifier.fillMaxWidth(),
                border=androidx.compose.foundation.BorderStroke(if(chosen)2.dp else 1.dp,if(chosen)MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant)){
                Row(Modifier.fillMaxWidth().heightIn(min=56.dp).padding(horizontal=10.dp,vertical=6.dp),
                    verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)){
                    MiniTileScene(if(kind==VehicleKind.TRUCK)"TRUCK" else "TRAILER",Modifier.size(44.dp))
                    Column(Modifier.weight(1f)){
                        Text(kind.title,style=MaterialTheme.typography.titleSmall,fontWeight=FontWeight.SemiBold)
                        Text(if(chosen)"Выбрано" else "Выбрать",style=MaterialTheme.typography.bodySmall)
                    }
                }
            }
        }
        return
    }
    VehicleKind.entries.chunked(miniAdaptiveColumns()).forEach{pair->
        Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(10.dp)){
            pair.forEach{kind->
                val chosen=kind==selected
                OutlinedCard(onClick={onSelect(kind)},enabled=enabled,
                    modifier=Modifier.weight(1f).fillMaxHeight(),
                    border=androidx.compose.foundation.BorderStroke(if(chosen)2.dp else 1.dp,if(chosen)MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant)){
                    MiniIllustratedTile(if(kind==VehicleKind.TRUCK)"ТЯГАЧ" else "ПРИЦЕП",
                        kind.title,status=if(chosen)"Выбрано" else "Выбрать",
                        art=if(kind==VehicleKind.TRUCK)"TRUCK" else "TRAILER",selected=chosen)
                }
            }
        }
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
