package ru.traksos.minidiagnostic

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp

@Composable
internal fun MiniPublicPowerShiftFigure(sketch:MiniPublicPowerShiftSketch){
    val resource=when(sketch){
        MiniPublicPowerShiftSketch.A5 -> R.drawable.mini_public_actros_715_a5
        MiniPublicPowerShiftSketch.Y900 -> R.drawable.mini_public_actros_715_y900
        MiniPublicPowerShiftSketch.B505 -> R.drawable.mini_public_actros_715_b505
    }
    Column(Modifier.fillMaxWidth()){
        Text("ТракSOS · ориентир КПП 715",style=MaterialTheme.typography.labelLarge)
        Image(painterResource(resource),contentDescription=sketch.label,
            modifier=Modifier.fillMaxWidth().aspectRatio(360f/150f))
        Text(sketch.label,modifier=Modifier.padding(top=4.dp))
        Text("Условная область, не масштаб, распиновка или точки крепления. Сверьте исполнение и маркировку.",
            modifier=Modifier.padding(top=4.dp),style=MaterialTheme.typography.bodySmall)
    }
}
