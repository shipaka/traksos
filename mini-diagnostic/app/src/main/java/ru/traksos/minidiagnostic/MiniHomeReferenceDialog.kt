package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

internal enum class MiniReferencePage { FAULTS, REFERENCES, TRUCK_CODES, TRAILER_CODES, GUIDE, TRUCK_PARTS, TRAILER_PARTS, MODULES, ENCYCLOPEDIA_VEHICLES, ENCYCLOPEDIA_ECUS, TECHBASE_STRUCTURE, TECHBASE_DTC_SEARCH, PART_SEARCH }

// The menu only reorganizes entry points; it never broadens offline coverage.
internal fun miniReferencePageGroups(page:MiniReferencePage):Pair<List<MiniReferencePage>,List<MiniReferencePage>> = when(page){
    MiniReferencePage.FAULTS -> listOf(MiniReferencePage.TRUCK_CODES,MiniReferencePage.TRAILER_CODES) to emptyList()
    MiniReferencePage.REFERENCES -> listOf(MiniReferencePage.ENCYCLOPEDIA_VEHICLES,MiniReferencePage.ENCYCLOPEDIA_ECUS) to listOf(
        MiniReferencePage.GUIDE,MiniReferencePage.MODULES,MiniReferencePage.TRUCK_PARTS,MiniReferencePage.TRAILER_PARTS)
    else -> emptyList<MiniReferencePage>() to emptyList()
}

private fun miniReferenceEntryTitle(target:MiniReferencePage)=when(target){
    MiniReferencePage.TRUCK_CODES -> "Коды грузовиков"
    MiniReferencePage.TRAILER_CODES -> "Коды прицепов"
    MiniReferencePage.ENCYCLOPEDIA_VEHICLES -> "По машине"
    MiniReferencePage.ENCYCLOPEDIA_ECUS -> "По блоку управления"
    MiniReferencePage.GUIDE -> "Разъёмы, кабели и подключение"
    MiniReferencePage.MODULES -> "Модуляторы прицепов"
    MiniReferencePage.TRUCK_PARTS -> "Артикулы ЭБУ грузовиков"
    MiniReferencePage.TRAILER_PARTS -> "Артикулы ЭБУ прицепов"
    else -> error("Not a reference menu entry")
}

@Composable
internal fun MiniHomeReferenceDialog(page:MiniReferencePage,onNavigate:(MiniReferencePage)->Unit,onClose:()->Unit){
    when(page){
        MiniReferencePage.PART_SEARCH -> MiniReferenceScreen("Детали и блоки",{onNavigate(MiniReferencePage.REFERENCES)}){MiniStandalonePartSearch()}
        MiniReferencePage.TECHBASE_DTC_SEARCH -> MiniTechBaseDtcScreen{onNavigate(MiniReferencePage.FAULTS)}
        MiniReferencePage.TECHBASE_STRUCTURE -> MiniTechBaseFolderScreen{onNavigate(MiniReferencePage.REFERENCES)}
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
            val (primary,extra)=miniReferencePageGroups(page)
            var showExtra by rememberSaveable(page){mutableStateOf(false)}
            Text(if(page==MiniReferencePage.FAULTS)
                "Найдите знакомый код. Подключать адаптер для поиска не нужно."
                else "Откройте справочник по машине или блоку. Состав материалов зависит от выбранного исполнения.")
            if(page==MiniReferencePage.REFERENCES&&BuildConfig.MINI_PILOT_BUILD){
                OutlinedButton(onClick={onNavigate(MiniReferencePage.TECHBASE_STRUCTURE)},
                    modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Структура ТехБазы · онлайн")}
            }
            if(page==MiniReferencePage.FAULTS&&BuildConfig.MINI_PILOT_BUILD){
                OutlinedButton(onClick={onNavigate(MiniReferencePage.TECHBASE_DTC_SEARCH)},
                    modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Поиск по SPN/FMI или коду · онлайн")}
            }
            if(page==MiniReferencePage.REFERENCES){
                OutlinedButton(onClick={onNavigate(MiniReferencePage.FAULTS)},
                    modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Коды неисправностей · офлайн")}
                var showSearch by rememberSaveable{mutableStateOf(false)}
                OutlinedButton(onClick={showSearch=!showSearch},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                    Text(if(showSearch)"Скрыть поиск ошибок" else "Поиск по коду или описанию")
                }
                if(showSearch)MiniLinkedReferenceSearch("",standalone=true)
                OutlinedButton(onClick={onNavigate(MiniReferencePage.PART_SEARCH)},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                    Text("Поиск по деталям и блокам")
                }
                Text("Поиск полного кода не требует подключения. Для поиска по машине или блоку выберите раздел ниже.",
                    style=MaterialTheme.typography.bodySmall)
            }
            if(page==MiniReferencePage.FAULTS){
                OutlinedButton(onClick={onNavigate(MiniReferencePage.REFERENCES)},
                    modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Все технические справочники")}
            }
            val columns=miniAdaptiveColumns()
            primary.chunked(columns).forEach{items->
                Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(10.dp)){
                    items.forEach{target->
                        val art=when(target){
                            MiniReferencePage.TRUCK_CODES -> "TRUCK_DTC"
                            MiniReferencePage.TRAILER_CODES -> "TRAILER_DTC"
                            else -> "REFERENCES"
                        }
                        val label=if(page==MiniReferencePage.FAULTS)"Коды" else "Энциклопедия"
                        OutlinedCard(onClick={onNavigate(target)},modifier=Modifier.weight(1f).fillMaxHeight()){
                            MiniIllustratedTile(label,miniReferenceEntryTitle(target),art=art,compact=true)
                        }
                    }
                    if(columns==2&&items.size==1)Spacer(Modifier.weight(1f))
                }
            }
            if(extra.isNotEmpty()){
                OutlinedButton(onClick={showExtra=!showExtra},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                    Text(if(showExtra)"Свернуть: разъёмы и каталоги" else "Разъёмы и каталоги · ещё")
                }
                if(showExtra)extra.forEach{target->
                    TextButton(onClick={onNavigate(target)},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                        Text(miniReferenceEntryTitle(target))
                    }
                }
            }
        }
    }
}
