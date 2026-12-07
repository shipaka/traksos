package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp

@Composable
internal fun MiniSettingsHeading(title:String){
    Text(title,modifier=Modifier.semantics{heading()},style=MaterialTheme.typography.titleMedium,
        fontWeight=FontWeight.SemiBold)
}

@Composable
internal fun MiniSettingsAction(title:String,description:String,enabled:Boolean,onClick:()->Unit){
    OutlinedCard(onClick=onClick,enabled=enabled,modifier=Modifier.fillMaxWidth().heightIn(min=64.dp)){
        Row(Modifier.fillMaxWidth().padding(12.dp),verticalAlignment=Alignment.CenterVertically,
            horizontalArrangement=Arrangement.spacedBy(12.dp)){
            Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(4.dp)){
                Text(title,fontWeight=FontWeight.SemiBold,style=MaterialTheme.typography.titleMedium)
                Text(description,style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if(enabled)Text("›",color=MaterialTheme.colorScheme.primary,style=MaterialTheme.typography.titleLarge)
            else Text("Недоступно",color=MaterialTheme.colorScheme.onSurfaceVariant,
                style=MaterialTheme.typography.labelSmall)
        }
    }
}

// Navigation into optional settings must not interrupt a running task.
// Emergency cancellation remains a separate explicit action.
internal fun miniSettingsCanNavigate(busy:Boolean,recording:Boolean,exporting:Boolean):Boolean =
    !busy&&!recording&&!exporting
