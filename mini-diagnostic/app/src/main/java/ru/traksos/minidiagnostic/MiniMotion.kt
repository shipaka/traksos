package ru.traksos.minidiagnostic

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

// Transparent high-resolution derivative of the approved launcher master.
// The brand mark is extracted once into a resource, not redrawn or masked on
// every launch. The original source and approved launcher icon are untouched.
@Composable
internal fun MiniLogo(modifier:Modifier=Modifier){
    val resources=LocalContext.current.resources
    val logo=remember(resources){
        BitmapFactory.decodeResource(resources,R.drawable.traksos_logo_transparent,
            BitmapFactory.Options().apply{inScaled=false}).asImageBitmap()
    }
    Image(bitmap=logo,contentDescription="TrakSOS",modifier=modifier,
        contentScale=ContentScale.Fit,filterQuality=FilterQuality.High)
}
