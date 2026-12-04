package ru.traksos.minidiagnostic

import androidx.compose.foundation.Image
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
    "TRAILER" -> R.drawable.trailer_cinema_base
    else -> null
}

@Composable
internal fun MiniIllustratedTile(label:String,title:String,description:String?=null,status:String?=null,art:String=label,selected:Boolean=false){
    val palette=MaterialTheme.colorScheme
    val resource=miniTileArtwork(art)
    val columns=miniAdaptiveColumns()
    Column(Modifier.fillMaxWidth().fillMaxHeight().background(
        Brush.verticalGradient(listOf(palette.primaryContainer,palette.surface,palette.surface)))){
        if(resource!=null){
            // Full-width unpadded artwork, fitted to retain the complete subject.
            // Live labels stay outside the image for large-font accessibility.
            Box(Modifier.fillMaxWidth().aspectRatio(if(columns==1)1.9f else 4f/3f)
                .background(Color(0xFF11171E))){
                Image(painterResource(resource),contentDescription=null,
                    modifier=Modifier.fillMaxSize(),contentScale=ContentScale.Fit)
                Box(Modifier.fillMaxWidth().height(28.dp).align(Alignment.BottomCenter)
                    .background(Brush.verticalGradient(listOf(Color.Transparent, palette.surface))))
            }
        }else{
            // Temporary text-only visual until the exact category art is cleared.
            // Do not display a misleading component or an abstract substitute.
            Box(Modifier.fillMaxWidth().heightIn(min=if(columns==1)120.dp else 100.dp)
                .padding(horizontal=10.dp,vertical=12.dp),contentAlignment=Alignment.Center){
                Text(label,style=MaterialTheme.typography.headlineSmall,fontWeight=FontWeight.Bold,
                    color=palette.onPrimaryContainer,textAlign=TextAlign.Center)
            }
        }
        Column(Modifier.fillMaxWidth().padding(start=12.dp,end=12.dp,top=6.dp,bottom=12.dp),
            horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(4.dp)){
            if(resource!=null)Text(label,style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold,
                color=palette.primary,textAlign=TextAlign.Center)
            Text(title,style=MaterialTheme.typography.titleSmall,fontWeight=FontWeight.SemiBold,textAlign=TextAlign.Center)
            if(!description.isNullOrBlank())Text(description,style=MaterialTheme.typography.bodySmall,
                color=palette.onSurfaceVariant,textAlign=TextAlign.Center)
            if(!status.isNullOrBlank())Text(status,style=MaterialTheme.typography.labelSmall,
                color=if(selected)palette.primary else palette.onSurfaceVariant,textAlign=TextAlign.Center)
        }
    }
}
