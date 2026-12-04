package ru.traksos.minidiagnostic

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity

// The root screen has horizontal padding. Use a conservative single-column
// layout when text scaling or window width leaves little room for labels.
internal fun miniTileColumns(widthDp:Int,fontScale:Float):Int =
    if(widthDp<350 || fontScale>=1.30f)1 else 2

@Composable
internal fun miniAdaptiveColumns():Int =
    miniTileColumns(LocalConfiguration.current.screenWidthDp,LocalDensity.current.fontScale)

// Generic original vector illustrations, not photos or model-specific wiring.
// Artwork fills the tile backdrop; the title is real text in a reserved footer.
@Composable
internal fun MiniIllustratedTile(label:String,title:String,description:String?=null,status:String?=null,art:String=label,selected:Boolean=false){
    val palette=MaterialTheme.colorScheme
    val accent=palette.primary
    val soft=palette.onSurfaceVariant
    val columns=miniAdaptiveColumns()
    Column(Modifier.fillMaxWidth().fillMaxHeight().background(Brush.verticalGradient(listOf(palette.primaryContainer,palette.surface,palette.surface)))){
        // Illustration has its own measured area; larger fonts cannot overlap it.
        Canvas(Modifier.fillMaxWidth().height(if(columns==1)120.dp else 100.dp)){
            val w=size.width
            val u=minOf(w/160f,size.height/88f)*.96f
            val left=(w-160*u)/2f
            val top=(size.height-88*u)/2f
            fun pt(x:Float,y:Float)=Offset(left+x*u,top+y*u)
            fun line(x:Float,y:Float,a:Float,b:Float)=drawLine(accent,pt(x,y),pt(a,b),2.6f*u,StrokeCap.Round)
            fun rect(x:Float,y:Float,a:Float,b:Float,round:Float=5f){
                drawRoundRect(soft.copy(alpha=.15f),pt(x,y),Size(a*u,b*u),CornerRadius(round*u))
                drawRoundRect(accent,pt(x,y),Size(a*u,b*u),CornerRadius(round*u),style=Stroke(2.2f*u))
            }
            fun ring(x:Float,y:Float,r:Float){drawCircle(soft.copy(alpha=.15f),r*u,pt(x,y));drawCircle(accent,r*u,pt(x,y),style=Stroke(2.4f*u))}
            when(art){
                "ABS / EBS" -> {
                    ring(76f,43f,32f);ring(76f,43f,12f)
                    for(i in 0..7){val a=i*Math.PI/4;drawCircle(soft,2.4f*u,pt(76f+20f*kotlin.math.cos(a).toFloat(),43f+20f*kotlin.math.sin(a).toFloat()))}
                    rect(99f,20f,23f,46f,8f);line(105f,28f,105f,58f)
                }
                "ECAS" -> {
                    rect(42f,7f,76f,9f);rect(42f,70f,76f,9f)
                    for(y in listOf(16f,34f,52f))rect(48f,y,64f,18f,9f)
                }
                "ENGINE" -> {
                    rect(40f,25f,80f,45f,8f);rect(54f,14f,50f,11f)
                    rect(60f,34f,40f,24f);line(27f,35f,40f,35f);line(120f,42f,135f,42f);line(135f,42f,135f,62f)
                    line(58f,70f,58f,77f);line(100f,70f,100f,77f)
                }
                "КПП" -> {
                    rect(35f,18f,90f,55f,9f);ring(63f,45f,19f);ring(98f,45f,15f);ring(63f,45f,6f);ring(98f,45f,5f)
                    line(19f,45f,44f,45f);line(113f,45f,141f,45f)
                }
                "SCR / DPF" -> {
                    rect(35f,25f,90f,38f,12f);line(18f,44f,35f,44f);line(125f,44f,142f,44f)
                    for(x in 48..112 step 16)for(y in 34..54 step 10)drawCircle(soft,2.5f*u,pt(x.toFloat(),y.toFloat()))
                }
                "ПАНЕЛЬ" -> {
                    rect(27f,18f,106f,55f,10f)
                    ring(56f,45f,19f);ring(104f,45f,19f)
                    line(56f,45f,66f,34f);line(104f,45f,96f,33f)
                }
                "RETARDER" -> {
                    ring(80f,43f,32f);ring(80f,43f,11f)
                    for(i in 0..5){val a=i*Math.PI/3;line(80f+15f*kotlin.math.cos(a).toFloat(),43f+15f*kotlin.math.sin(a).toFloat(),80f+27f*kotlin.math.cos(a).toFloat(),43f+27f*kotlin.math.sin(a).toFloat())}
                    line(20f,43f,48f,43f);line(112f,43f,140f,43f)
                }
                "VECU" -> {
                    rect(58f,27f,44f,34f,5f)
                    for(x in listOf(25f,135f))for(y in listOf(15f,73f)){
                        rect(x-10f,y-7f,20f,14f,3f)
                        line(if(x<80f)58f else 102f,if(y<44f)35f else 53f,x, y)
                    }
                }
                "BODY" -> {
                    rect(28f,19f,104f,48f,7f)
                    for(x in listOf(49f,80f,111f)){
                        rect(x-9f,31f,18f,24f,3f);line(x,36f,x,44f)
                    }
                    line(33f,74f,127f,74f)
                }
                "TRUCK" -> {
                    rect(18f,12f,51f,54f,6f);rect(24f,20f,34f,21f,4f)
                    rect(69f,44f,72f,20f,4f);line(18f,66f,143f,66f)
                    for(x in listOf(39f,106f,128f)){ring(x,68f,11f);ring(x,68f,4f)}
                }
                "TRAILER" -> {
                    rect(12f,15f,136f,45f,5f);line(12f,64f,148f,64f)
                    line(35f,64f,35f,77f);line(28f,77f,42f,77f)
                    for(x in listOf(100f,120f,140f)){ring(x,67f,9f);ring(x,67f,3f)}
                }
                "DATA" -> {
                    // Symbolic chart, never a presented vehicle measurement.
                    line(32f,17f,32f,70f);line(32f,70f,132f,70f)
                    line(39f,57f,62f,36f);line(62f,36f,82f,48f);line(82f,48f,119f,22f)
                }
                "DTC","SCAN" -> {
                    rect(45f,10f,70f,67f,6f)
                    line(59f,25f,101f,25f);line(59f,40f,94f,40f);line(59f,55f,85f,55f)
                    ring(116f,64f,13f);line(116f,57f,116f,65f);drawCircle(accent,1.8f*u,pt(116f,70f))
                }
                "REPORT","HISTORY" -> {
                    rect(45f,10f,70f,67f,5f)
                    for(y in listOf(26f,41f,56f)){line(57f,y,101f,y)}
                    if(art=="HISTORY"){ring(116f,64f,15f);line(116f,64f,116f,54f);line(116f,64f,123f,67f)}
                }
                "CAL","SETTINGS" -> {
                    for((i,y) in listOf(23f,43f,63f).withIndex()){
                        line(32f,y,128f,y);ring(if(i==1)103f else 61f,y,7f)
                    }
                }
                "TEST" -> {
                    rect(35f,20f,90f,52f,7f);line(65f,32f,65f,60f);line(65f,32f,96f,46f);line(96f,46f,65f,60f)
                }
                "CLEAR" -> {
                    rect(54f,29f,52f,46f);line(46f,23f,114f,23f);line(68f,15f,92f,15f);line(68f,39f,68f,65f);line(92f,39f,92f,65f)
                }
                else -> {
                    // Generic ECU silhouette only, no asserted connector/pinout.
                    rect(41f,20f,78f,49f,6f);rect(56f,32f,48f,24f)
                    for(x in 50..110 step 12){line(x.toFloat(),13f,x.toFloat(),20f);line(x.toFloat(),69f,x.toFloat(),76f)}
                }
            }
        }
        Column(Modifier.fillMaxWidth().padding(start=12.dp,end=12.dp,bottom=12.dp),horizontalAlignment=Alignment.CenterHorizontally,
            verticalArrangement=Arrangement.spacedBy(4.dp)){
            Text(label,style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold,color=accent,
                textAlign=androidx.compose.ui.text.style.TextAlign.Center)
            Text(title,style=MaterialTheme.typography.titleSmall,fontWeight=FontWeight.SemiBold,
                textAlign=androidx.compose.ui.text.style.TextAlign.Center)
            if(!description.isNullOrBlank())Text(description,style=MaterialTheme.typography.bodySmall,color=soft,
                textAlign=androidx.compose.ui.text.style.TextAlign.Center)
            if(!status.isNullOrBlank())Text(status,style=MaterialTheme.typography.labelSmall,color=if(selected)accent else soft,
                textAlign=androidx.compose.ui.text.style.TextAlign.Center)
        }
    }
}
