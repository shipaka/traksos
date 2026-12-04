package ru.traksos.minidiagnostic

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.remember
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp

internal fun miniTileColumns(widthDp:Int,fontScale:Float):Int =
    if(widthDp<350 || fontScale>=1.30f)1 else 2

@Composable
internal fun miniAdaptiveColumns():Int =
    miniTileColumns(LocalConfiguration.current.screenWidthDp,LocalDensity.current.fontScale)

// Explicit mapping only. Never resolve a generic ECU/vehicle photo for a
// different system. Assets must be visually checked before adding a mapping.
// Existing trailer artwork is a category illustration, not a model photo.
internal fun miniTileArtwork(art:String):Int?=when(art){
    "TRAILER", "TRAILER_DTC" -> R.drawable.trailer_cinema_base
    "TRUCK", "TRUCK_DTC" -> R.drawable.mini_art_truck
    "SERVICE_HERO" -> R.drawable.mini_art_service_strip
    "DTC", "SCAN" -> R.drawable.mini_art_inspection
    "REFERENCES" -> R.drawable.mini_art_reference
    "ECU", "PARTS" -> R.drawable.mini_art_ecu
    "ENGINE" -> R.drawable.mini_art_engine
    "КПП" -> R.drawable.mini_art_transmission
    "ABS / EBS" -> R.drawable.mini_art_ebs
    "ECAS" -> R.drawable.mini_art_ecas
    "SCR / DPF" -> R.drawable.mini_art_aftertreatment
    "RETARDER" -> R.drawable.mini_art_retarder
    "ПАНЕЛЬ" -> R.drawable.mini_art_instruments
    "BODY" -> R.drawable.mini_art_body
    "DATA" -> R.drawable.mini_art_data
    "CAL" -> R.drawable.mini_art_calibration
    "TEST" -> R.drawable.mini_art_actuators
    "CLEAR" -> R.drawable.mini_art_clear
    "VECU" -> R.drawable.mini_art_vecu
    "HISTORY" -> R.drawable.mini_art_history
    "REPORT" -> R.drawable.mini_art_report
    "SETTINGS" -> R.drawable.mini_art_settings
    "CONNECT" -> R.drawable.mini_art_connect
    "MODULES" -> R.drawable.mini_art_modules
    "VCI" -> R.drawable.mini_art_adapter
    else -> null
}

// Existing TrakSOS site artwork, not photographs of supported vehicle/ECU
// models. Only the third (service-bay) scene is used, never the full montage.
// Do not upscale the source or label this as a new high-resolution original.
@Composable
internal fun MiniTileScene(art:String,modifier:Modifier=Modifier){
    val resource=miniTileArtwork(art) ?: return
    val resources=LocalContext.current.resources
    if(resource==R.drawable.mini_art_service_strip){
        val frame=remember(resources,resource){
            val strip=BitmapFactory.decodeResource(resources,resource,BitmapFactory.Options().apply{inScaled=false})
            val start=strip.width/2
            val end=strip.width*3/4
            Bitmap.createBitmap(strip,start,0,end-start,strip.height).asImageBitmap()
        }
        Image(frame,contentDescription=null,modifier=modifier,contentScale=ContentScale.Fit)
    }else{
        Image(painterResource(resource),contentDescription=null,modifier=modifier,contentScale=ContentScale.Fit)
    }
}

// Readable visual category cue on top of a scene; never a live ECU status.
@Composable
private fun MiniArtworkCue(art:String,modifier:Modifier=Modifier){
    val warning=art in setOf("DTC","TRUCK_DTC","TRAILER_DTC")
    if(!warning&&art!="PARTS")return
    val accent=Color(0xFFFFAD32)
    Box(modifier.size(42.dp).background(Color(0xE51A222C),CircleShape).padding(8.dp),
        contentAlignment=Alignment.Center){
        Canvas(Modifier.fillMaxSize()){
            val w=size.width;val h=size.height;val stroke=2.dp.toPx()
            if(warning){
                val triangle=Path().apply{moveTo(w*.50f,h*.08f);lineTo(w*.92f,h*.87f);lineTo(w*.08f,h*.87f);close()}
                drawPath(triangle,accent,style=Stroke(stroke))
                drawLine(accent,Offset(w*.5f,h*.34f),Offset(w*.5f,h*.58f),stroke)
                drawCircle(accent,stroke*.6f,Offset(w*.5f,h*.70f))
            }else{
                drawCircle(accent,w*.27f,Offset(w*.42f,h*.42f),style=Stroke(stroke))
                drawLine(accent,Offset(w*.62f,h*.62f),Offset(w*.91f,h*.91f),stroke)
            }
        }
    }
}

@Composable
internal fun MiniIllustratedTile(label:String,title:String,description:String?=null,status:String?=null,art:String=label,selected:Boolean=false,compact:Boolean=false){
    val palette=MaterialTheme.colorScheme
    val resource=miniTileArtwork(art)
    val columns=miniAdaptiveColumns()
    Column(Modifier.fillMaxWidth().fillMaxHeight().background(
        Brush.verticalGradient(listOf(palette.primaryContainer,palette.surface,palette.surface)))){
        if(resource!=null){
            // Full-width unpadded artwork, fitted to retain the complete subject.
            // Live labels stay outside the image for large-font accessibility.
            Box(Modifier.fillMaxWidth().then(if(compact)Modifier.height(if(columns==1)112.dp else 96.dp)
                else Modifier.aspectRatio(if(columns==1)1.9f else 4f/3f))
                .background(Color(0xFF11171E))){
                MiniTileScene(art,Modifier.fillMaxSize())
                Box(Modifier.fillMaxWidth().height(28.dp).align(Alignment.BottomCenter)
                    .background(Brush.verticalGradient(listOf(Color.Transparent, palette.surface))))
                MiniArtworkCue(art,Modifier.align(Alignment.TopStart).padding(8.dp))
                if(compact && label in setOf("DTC","ECU","EBS","REF","VCI","DATA","SCAN","REPORT")){
                    Text(label,modifier=Modifier.align(Alignment.BottomEnd).padding(6.dp)
                        .background(Color(0xE51A222C),androidx.compose.foundation.shape.RoundedCornerShape(6.dp))
                        .padding(horizontal=6.dp,vertical=3.dp),
                        color=Color(0xFFFFB84E),style=MaterialTheme.typography.labelSmall,
                        fontWeight=FontWeight.Bold)
                }
            }
        }else{
            // Temporary text-only visual until the exact category art is cleared.
            // Do not display a misleading component or an abstract substitute.
            Box(Modifier.fillMaxWidth().heightIn(min=if(compact)84.dp else if(columns==1)120.dp else 100.dp)
                .padding(horizontal=10.dp,vertical=12.dp),contentAlignment=Alignment.Center){
                Text(label,style=MaterialTheme.typography.headlineSmall,fontWeight=FontWeight.Bold,
                    color=palette.onPrimaryContainer,textAlign=TextAlign.Center)
            }
        }
        Column(Modifier.fillMaxWidth().padding(start=12.dp,end=12.dp,top=6.dp,bottom=12.dp),
            horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(4.dp)){
            Text(title,style=MaterialTheme.typography.titleSmall,fontWeight=FontWeight.SemiBold,textAlign=TextAlign.Center)
            if(resource!=null && !compact && label!=title)Text(label,style=MaterialTheme.typography.labelMedium,fontWeight=FontWeight.SemiBold,
                color=palette.primary,textAlign=TextAlign.Center)
            if(!description.isNullOrBlank())Text(description,style=MaterialTheme.typography.bodySmall,
                color=palette.onSurfaceVariant,textAlign=TextAlign.Center)
            if(!status.isNullOrBlank())Text(status,style=MaterialTheme.typography.labelSmall,
                color=if(selected)palette.primary else palette.onSurfaceVariant,textAlign=TextAlign.Center)
        }
    }
}
