package ru.traksos.minidiagnostic

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp

// Animate only the new screen. Do not retain two diagnostic compositions or
// duplicate Bluetooth effects during a visual transition.
internal fun Modifier.miniScreenEnter():Modifier = composed {
    val progress=remember { Animatable(0f) }
    LaunchedEffect(Unit){
        progress.animateTo(1f,tween(durationMillis=260,delayMillis=24,easing=FastOutSlowInEasing))
    }
    graphicsLayer {
        alpha=progress.value
        translationY=8.dp.toPx()*(1f-progress.value)
    }
}

@Composable
internal fun MiniLoadingLine(modifier:Modifier=Modifier){
    LinearProgressIndicator(modifier.fillMaxWidth().height(4.dp).clip(RoundedCornerShape(4.dp)),
        color=MaterialTheme.colorScheme.primary,
        trackColor=MaterialTheme.colorScheme.primaryContainer)
}

// The approved raster contains a baked-in near-black rectangle. Render its
// dark matte as alpha, preserving the original white/orange brand artwork.
// This is a transitional dark-theme asset, not a new vector logo.
@Composable
internal fun MiniLogo(modifier:Modifier=Modifier){
    val resources=LocalContext.current.resources
    val logo=remember(resources){
        val source=BitmapFactory.decodeResource(resources,R.drawable.traksos_logo)
        val pixels=IntArray(source.width*source.height)
        source.getPixels(pixels,0,source.width,0,0,source.width,source.height)
        for(i in pixels.indices){
            val color=pixels[i]
            val peak=maxOf((color ushr 16) and 255,(color ushr 8) and 255,color and 255)
            val matte=((peak-32)*255/76).coerceIn(0,255)
            val alpha=((color ushr 24)*matte)/255
            pixels[i]=(color and 0x00FFFFFF) or (alpha shl 24)
        }
        Bitmap.createBitmap(pixels,source.width,source.height,Bitmap.Config.ARGB_8888).asImageBitmap()
    }
    Image(bitmap=logo,contentDescription="TrakSOS",modifier=modifier,
        contentScale=ContentScale.Fit,filterQuality=FilterQuality.High)
}
