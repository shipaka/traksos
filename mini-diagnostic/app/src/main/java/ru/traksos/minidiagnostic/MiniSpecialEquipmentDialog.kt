package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

/** Separate reference view, not a way to enter the network reader. */
@Composable
internal fun MiniSpecialEquipmentDialog(close:()->Unit){
    var query by rememberSaveable{mutableStateOf("")}
    val results=remember(query){MiniSpecialEquipmentReference.search(query)}
    AlertDialog(
        onDismissRequest=close,
        title={Text("Спецтехника · справка")},
        text={
            Column(Modifier.fillMaxWidth().heightIn(max=480.dp).verticalScroll(rememberScrollState()),
                verticalArrangement=Arrangement.spacedBy(8.dp)){
                Text("Гражданская спецтехника. Чтение пока не запускается: подтверждаем модель, разъём, напряжение и драйвер. Даты документов не являются годами выпуска.")
                OutlinedTextField(query,{query=it.take(80)},singleLine=true,
                    modifier=Modifier.fillMaxWidth(),label={Text("Марка, модель или двигатель")})
                Text("Найдено: "+results.size,style=MaterialTheme.typography.bodySmall)
                if(results.isEmpty())Text("Нет сведений по этому запросу.")
                results.forEach{item->
                    OutlinedCard(modifier=Modifier.fillMaxWidth()){
                        Column(Modifier.padding(10.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                            Text(item.make+" · "+item.model,fontWeight=FontWeight.Bold)
                            Text(item.evidence.label,style=MaterialTheme.typography.labelMedium)
                            Text(item.scope,style=MaterialTheme.typography.bodySmall)
                            Text(item.details,style=MaterialTheme.typography.bodySmall)
                            Text("Источник: "+item.source,style=MaterialTheme.typography.bodySmall)
                        }
                    }
                }
            }
        },
        confirmButton={TextButton(onClick=close){Text("Закрыть")}}
    )
}
