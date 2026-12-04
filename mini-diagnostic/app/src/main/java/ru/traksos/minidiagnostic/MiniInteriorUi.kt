package ru.traksos.minidiagnostic

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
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
    Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(10.dp)){
        VehicleKind.entries.forEach{kind->
            val chosen=kind==selected
            OutlinedCard(onClick={onSelect(kind)},enabled=enabled,
                modifier=Modifier.weight(1f).fillMaxHeight(),
                colors=CardDefaults.outlinedCardColors(containerColor=if(chosen)MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surface),
                border=androidx.compose.foundation.BorderStroke(1.dp,if(chosen)MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant)){
                Column(Modifier.fillMaxWidth().padding(12.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                    val color=if(chosen)MaterialTheme.colorScheme.onPrimaryContainer else MaterialTheme.colorScheme.onSurfaceVariant
                    Canvas(Modifier.fillMaxWidth().height(62.dp)){
                        val w=size.width; val h=size.height; val sw=2.dp.toPx()
                        fun rect(x:Float,y:Float,a:Float,b:Float)=drawRoundRect(color,Offset(w*x,h*y),Size(w*a,h*b),CornerRadius(3.dp.toPx()),style=Stroke(sw))
                        fun line(x:Float,y:Float,a:Float,b:Float)=drawLine(color,Offset(w*x,h*y),Offset(w*a,h*b),sw,StrokeCap.Round)
                        fun wheel(x:Float){drawCircle(color,h*.105f,Offset(w*x,h*.77f),style=Stroke(sw))}
                        if(kind==VehicleKind.TRUCK){
                            rect(.12f,.18f,.31f,.52f);rect(.17f,.25f,.2f,.19f)
                            rect(.46f,.48f,.38f,.19f);line(.12f,.70f,.87f,.70f)
                            wheel(.25f);wheel(.65f);wheel(.81f)
                        }else{
                            rect(.07f,.14f,.86f,.52f);line(.08f,.70f,.93f,.70f);line(.24f,.70f,.24f,.85f)
                            wheel(.60f);wheel(.74f);wheel(.87f)
                        }
                    }
                    Text(kind.title,style=MaterialTheme.typography.titleSmall,fontWeight=FontWeight.Bold)
                    Text(if(chosen)"Выбрано" else "Выбрать",style=MaterialTheme.typography.labelMedium,color=color)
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
