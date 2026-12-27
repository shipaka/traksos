package ru.traksos.minidiagnostic

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

private val Orange = Color(0xFFFF8B23)
private val Graphite = Color(0xFF11171E)
private val Panel = Color(0xFF202830)
private val Line = Color(0xFF3E4955)
private val Muted = Color(0xFFB2BCC7)
private val Red = Color(0xFFFF6262)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        androidx.core.view.WindowCompat.setDecorFitsSystemWindows(window,false)
        if(android.os.Build.VERSION.SDK_INT>=29) window.isNavigationBarContrastEnforced=false
        window.statusBarColor = 0xFF11171E.toInt()
        window.navigationBarColor = 0xFF11171E.toInt()
        androidx.core.view.WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }
        MiniResearchSync.schedule(applicationContext)
        MiniPrivateHistory.schedule(applicationContext)
        MiniPilotUpdate.schedule(applicationContext)
        MiniRepairAutoUpdate.schedule(applicationContext)
        setContent {
            LaunchedEffect(Unit){withContext(Dispatchers.IO){MiniRepairLocal.refresh(applicationContext)}}
            MaterialTheme(
                colorScheme = darkColorScheme(primary = Orange, onPrimary = Color(0xFF241305),
                    primaryContainer = Color(0xFF442B17), onPrimaryContainer = Color(0xFFFFC58D),
                    background = Graphite, surface = Panel, surfaceVariant = Color(0xFF29333D),
                    onSurface = Color(0xFFF2F5F8), onBackground = Color(0xFFF2F5F8),
                    onSurfaceVariant = Muted, outline = Color(0xFF77828E), outlineVariant = Line, error = Red),
                shapes = Shapes(small = RoundedCornerShape(10.dp), medium = RoundedCornerShape(14.dp),
                    large = RoundedCornerShape(18.dp), extraLarge = RoundedCornerShape(24.dp))
            ) {
                Surface(color = Graphite, modifier = Modifier.fillMaxSize()) {
                    // Show the approved startup artwork on cold launch only, not after
                    // a Bluetooth failure, tab change, or Activity recreation.
                    var startupReady by androidx.compose.runtime.saveable.rememberSaveable { mutableStateOf(savedInstanceState!=null) }
                    LaunchedEffect(Unit){
                        if(!startupReady){ delay(1250L); startupReady=true }
                    }
                    key(startupReady){
                        Box(Modifier.fillMaxSize().miniScreenEnter()){
                            if(startupReady) MiniFounderGate {
                                MiniScanPreview(intent) { AutocomHome() }
                            } else Splash()
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun Splash() {
    Box(Modifier.fillMaxSize().background(Graphite)) {
        // Preserve the landscape truck composition instead of cutting off the
        // cab and trailer by cropping it to a portrait screen.
        Box(Modifier.fillMaxWidth().align(Alignment.Center)){
            Image(painterResource(R.drawable.splash_truck), "Грузовик TrakSOS",
                Modifier.fillMaxWidth().aspectRatio(912f/460f),contentScale=ContentScale.Fit)
            Box(Modifier.matchParentSize().background(Brush.verticalGradient(
                0f to Graphite,.16f to Color.Transparent,.80f to Color.Transparent,1f to Graphite)))
        }
        Box(Modifier.fillMaxSize().safeDrawingPadding().padding(horizontal=28.dp,vertical=30.dp)){
            MiniLoadingLine(Modifier.align(Alignment.BottomCenter).widthIn(max=320.dp))
        }
    }
}
