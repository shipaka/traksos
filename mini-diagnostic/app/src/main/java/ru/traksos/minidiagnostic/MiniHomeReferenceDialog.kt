package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

internal enum class MiniReferencePage { FAULTS, REFERENCES, TRUCK_CODES, TRAILER_CODES, GUIDE, TRUCK_PARTS, TRAILER_PARTS, MODULES, ENCYCLOPEDIA_VEHICLES, ENCYCLOPEDIA_ECUS }

@Composable
internal fun MiniHomeReferenceDialog(page:MiniReferencePage,onNavigate:(MiniReferencePage)->Unit,onClose:()->Unit){
    when(page){
        MiniReferencePage.ENCYCLOPEDIA_VEHICLES -> MiniEncyclopediaDialog(true){onNavigate(MiniReferencePage.REFERENCES)}
        MiniReferencePage.ENCYCLOPEDIA_ECUS -> MiniEncyclopediaDialog(false){onNavigate(MiniReferencePage.REFERENCES)}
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
                        MiniReferencePage.ENCYCLOPEDIA_VEHICLES to "Энциклопедия по машинам",
                        MiniReferencePage.ENCYCLOPEDIA_ECUS to "Энциклопедия по блокам ЭБУ",
                        MiniReferencePage.GUIDE to "Разъёмы, кабели и подключение",
                        MiniReferencePage.MODULES to "Каталог модуляторов прицепов",
                        MiniReferencePage.TRUCK_PARTS to "Артикулы ЭБУ грузовиков",
                        MiniReferencePage.TRAILER_PARTS to "Артикулы ЭБУ прицепов")
                    val columns=miniAdaptiveColumns()
                    entries.chunked(columns).forEach{items->
                        Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(10.dp)){
                            items.forEach{(target,title)->
                                val art=when(target){
                                    MiniReferencePage.TRUCK_CODES -> "TRUCK_DTC"
                                    MiniReferencePage.TRAILER_CODES -> "TRAILER_DTC"
                                    MiniReferencePage.GUIDE -> "CONNECT"
                                    MiniReferencePage.MODULES -> "MODULES"
                                    MiniReferencePage.TRUCK_PARTS -> "ECU"
                                    MiniReferencePage.TRAILER_PARTS -> "MODULES"
                                    MiniReferencePage.ENCYCLOPEDIA_VEHICLES -> "TRUCK"
                                    MiniReferencePage.ENCYCLOPEDIA_ECUS -> "ECU"
                                    else -> "REFERENCES"
                                }
                                val label=when(target){
                                    MiniReferencePage.TRUCK_CODES,MiniReferencePage.TRAILER_CODES -> "DTC"
                                    MiniReferencePage.GUIDE -> "Разъёмы"
                                    MiniReferencePage.MODULES -> "EBS"
                                    MiniReferencePage.TRUCK_PARTS -> "ЭБУ тягача"
                                    MiniReferencePage.TRAILER_PARTS -> "ЭБУ прицепа"
                                    MiniReferencePage.ENCYCLOPEDIA_VEHICLES -> "Машины"
                                    MiniReferencePage.ENCYCLOPEDIA_ECUS -> "Блоки"
                                    else -> "REF"
                                }
                                OutlinedCard(onClick={onNavigate(target)},modifier=Modifier.weight(1f).fillMaxHeight()){
                                    MiniIllustratedTile(label,title,art=art,compact=true)
                                }
                            }
                            if(columns==2&&items.size==1)Spacer(Modifier.weight(1f))
                        }
                    }
        }
    }
}
