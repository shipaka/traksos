package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

// A change of view never starts a session or changes the selected route.
@Composable
internal fun MiniEcuHeader(kind:VehicleKind,maker:String?,system:TruckSystem,enabled:Boolean,
    active:MiniDiagnosticFunction?,changeBlock:(TruckSystem)->Unit,select:(MiniDiagnosticFunction?)->Unit){
    var picker by remember(kind,maker,system){mutableStateOf(false)}
    Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
        Text(system.title,Modifier.weight(1f),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
        TextButton(onClick={picker=true},enabled=enabled,modifier=Modifier.heightIn(min=48.dp)){Text("Сменить блок")}
    }
    MiniOemBlockLabels.hint(maker,system)?.let{Text(it,style=MaterialTheme.typography.bodySmall)}
    if(picker)MiniSelectionDialog("Выбор блока",MiniMobileFlow.systems(kind),system,
        {MiniOemBlockLabels.display(maker,it)},onSelect={next->
            picker=false
            if(enabled && next!=system)changeBlock(next)
        },onClose={picker=false})
    val sections=listOf(null to "Чтение",MiniDiagnosticFunction.ERRORS to "Ошибки",
        MiniDiagnosticFunction.PARAMETERS to "Параметры",MiniDiagnosticFunction.IDENTITY to "Об ЭБУ")
    sections.chunked(miniAdaptiveColumns()).forEach{ pair ->
        Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(8.dp)){
            pair.forEach{(destination,title)->
                FilterChip(selected=active==destination,onClick={select(destination)},enabled=enabled,
                    modifier=Modifier.weight(1f).fillMaxHeight().heightIn(min=48.dp),
                    label={Text(title,style=MaterialTheme.typography.labelLarge)})
            }
        }
    }
}
