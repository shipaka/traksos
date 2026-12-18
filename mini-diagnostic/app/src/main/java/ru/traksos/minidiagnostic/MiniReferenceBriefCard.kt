package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

// Only explicit public brief fields. No repair payload or source URL parameter.
@Composable
internal fun MiniReferenceBriefCard(title:String,identifier:String,description:String,scope:String,warning:String,evidence:String?=null){
    OutlinedCard(Modifier.fillMaxWidth()){
        Column(Modifier.fillMaxWidth().padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text(title,style=MaterialTheme.typography.titleMedium)
            SelectionContainer{Text(identifier,style=MaterialTheme.typography.titleLarge,color=MaterialTheme.colorScheme.primary)}
            HorizontalDivider()
            Text("Описание",style=MaterialTheme.typography.titleSmall)
            Text(description.ifBlank{"Описание пока не добавлено."})
            Text("Применимость",style=MaterialTheme.typography.titleSmall)
            Text(scope.ifBlank{"Точное исполнение не установлено."})
            if(!evidence.isNullOrBlank())Text(evidence,style=MaterialTheme.typography.bodySmall)
            HorizontalDivider()
            Text(warning,style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
