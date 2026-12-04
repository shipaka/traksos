package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

internal enum class MiniReferencePage { FAULTS, REFERENCES, TRUCK_CODES, TRAILER_CODES, GUIDE, TRUCK_PARTS, TRAILER_PARTS, MODULES }

@Composable
internal fun MiniHomeReferenceDialog(page:MiniReferencePage,onNavigate:(MiniReferencePage)->Unit,onClose:()->Unit){
    when(page){
        MiniReferencePage.TRUCK_CODES -> TruckVendorDtcDialog{onNavigate(MiniReferencePage.FAULTS)}
        MiniReferencePage.GUIDE -> DiagnosticGuideDialog{onNavigate(MiniReferencePage.REFERENCES)}
        MiniReferencePage.TRUCK_PARTS -> MiniPartCatalogDialog(VehicleKind.TRUCK){onNavigate(MiniReferencePage.REFERENCES)}
        MiniReferencePage.TRAILER_PARTS -> MiniPartCatalogDialog(VehicleKind.TRAILER){onNavigate(MiniReferencePage.REFERENCES)}
        MiniReferencePage.MODULES -> ModulePickerDialog(null,{onNavigate(MiniReferencePage.REFERENCES)},{onNavigate(MiniReferencePage.REFERENCES)})
        MiniReferencePage.TRAILER_CODES -> MiniReferenceScreen("Коды прицепов",{onNavigate(MiniReferencePage.FAULTS)}){
            DisplayReferenceContent()
        }
        MiniReferencePage.FAULTS,MiniReferencePage.REFERENCES -> MiniReferenceScreen(
            if(page==MiniReferencePage.FAULTS)"База ошибок" else "Справочники",onClose){
                    Text("Работает без подключения к адаптеру.")
                    val entries=if(page==MiniReferencePage.FAULTS)listOf(
                        MiniReferencePage.TRUCK_CODES to "Коды грузовиков",
                        MiniReferencePage.TRAILER_CODES to "Коды прицепов")
                    else listOf(
                        MiniReferencePage.GUIDE to "Разъёмы, кабели и подключение",
                        MiniReferencePage.MODULES to "Каталог модуляторов прицепов",
                        MiniReferencePage.TRUCK_PARTS to "Артикулы ЭБУ грузовиков",
                        MiniReferencePage.TRAILER_PARTS to "Артикулы ЭБУ прицепов")
                    entries.forEach{(target,title)->
                        OutlinedButton(onClick={onNavigate(target)},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(title)}
                    }
        }
    }
}
