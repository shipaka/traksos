package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier

/** Keep the selector's Compose state and lambdas outside AutocomHome's large
 * generated method. No route, DTC or raw result changes. */
@Composable
internal fun MiniScaniaEngineSelector(vehicle:MiniSelectedRead,alias:String,rows:List<MiniScanBlock>,
    focus:String?,epoch:Long,showingPrevious:Boolean,enabled:Boolean){
    if(showingPrevious)return
    val context=MiniScaniaEngineChoice.context(vehicle,alias,rows.singleOrNull{it.id==focus},epoch) ?: return
    // State is confined to this engine result and is discarded on leaving
    // it, changing vehicles, or starting a new diagnostic session.
    var annotation by remember(context){mutableStateOf<MiniScaniaEngineAnnotation?>(null)}
    var enginePicker by remember(context){mutableStateOf(false)}
    val variant=MiniScaniaEngineChoice.selected(context,annotation)
    OutlinedButton(onClick={enginePicker=true},enabled=enabled,modifier=Modifier.fillMaxWidth()){
        Text("Вариант двигателя · "+variant.title)
    }
    Text("Укажите по маркировке или подтверждённым данным. Примеры из записей не подтверждают комплектацию выбранного года. Выбор не меняет чтение или расшифровку без точного номера ЭБУ.",
        style=MaterialTheme.typography.bodySmall)
    if(enginePicker)MiniSelectionDialog("Вариант двигателя · справочно",MiniScaniaEngineChoice.options,variant,
        {it.title},{chosen->annotation=MiniScaniaEngineAnnotation(context,chosen);enginePicker=false},{enginePicker=false})
}
