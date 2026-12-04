package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp

@Composable
internal fun MiniModelCoverageDialog(kind:VehicleKind,maker:String?,model:String?,onClose:()->Unit){
    val all=remember{MiniModelCoverageIndex.allTrucks()}
    val selected=remember(maker,model){if(kind==VehicleKind.TRUCK && maker!=null && model!=null)MiniModelCoverageIndex.forTruck(maker,model) else null}
    var onlyGaps by remember{mutableStateOf(true)}
    var search by remember{mutableStateOf(maker.orEmpty())}
    val rows=remember(all,search,onlyGaps){all.filter{(!onlyGaps||!it.hasLinkedEvidence)&&miniSelectionMatches(it.maker+" "+it.model,search)}}
    AlertDialog(onDismissRequest=onClose,title={Text("Покрытие данных по моделям")},text={
        Column(Modifier.fillMaxWidth(),verticalArrangement=Arrangement.spacedBy(8.dp)){
            if(kind==VehicleKind.TRAILER){
                Text(listOfNotNull(maker,model).joinToString(" · ").ifBlank{"Прицеп не выбран"})
                Text("Модельный каталог: "+MiniTrailerModelCatalog.count+" позиций. Системы ABS/EBS выбираются отдельно по шильдику; точной привязки к прицепу пока нет.")
                Text("Коды, параметры, разъёмы, схемы и физическая связь: для конкретной комплектации не индексированы. Справочник систем прицепов доступен отдельно.")
            }else{
                Text("Грузовые позиции: "+all.size+" · есть привязанные сведения: "+all.count{it.hasLinkedEvidence}+" · без привязки: "+all.count{!it.hasLinkedEvidence})
                selected?.let{row->
                    Text(row.maker+" · "+row.model,style=MaterialTheme.typography.titleSmall)
                    Text("Названия блоков: "+row.blockNames+" · силовые агрегаты: "+row.powertrainNames+" · наблюдения кодов: "+row.scopedCodeObservations)
                    Text("Общие сведения по марке (не по модели): "+row.manufacturerOnly)
                    Text("Параметры, распиновки, схемы и точные профили: не индексированы по комплектации; реальная связь не подтверждена.")
                }
                OutlinedTextField(search,{search=it.take(100)},label={Text("Марка или модель")},singleLine=true,modifier=Modifier.fillMaxWidth())
                Row{Checkbox(onlyGaps,{onlyGaps=it});Text("Только без привязанных сведений")}
                Text("Найдено: "+rows.size)
                LazyColumn(Modifier.heightIn(max=220.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
                    items(rows){row->
                        Text(row.maker+" · "+row.model,style=MaterialTheme.typography.titleSmall)
                        Text("Блоки "+row.blockNames+" · агрегаты "+row.powertrainNames+" · наблюдения DTC "+row.scopedCodeObservations,style=MaterialTheme.typography.bodySmall)
                        HorizontalDivider()
                    }
                }
                Text("Ноль означает отсутствие точной привязки в этом индексе, а не отсутствие справочника блока. Данные не разрешают передачу команд.",style=MaterialTheme.typography.bodySmall)
            }
        }
    },confirmButton={TextButton(onClick=onClose){Text("Закрыть")}})
}

@Composable
internal fun MiniVehicleRegistryCredits(onClose:()->Unit){
    val context=LocalContext.current
    val notice=remember(context){runCatching{context.assets.open("vehiclesdb_attribution.md").bufferedReader().use{it.readText()}}.getOrDefault("Vehicle data by VehiclesDB (vehiclesdb.com), CC BY 4.0.")}
    val license=remember(context){runCatching{context.assets.open("vehiclesdb_license.txt").bufferedReader().use{it.readText()}}.getOrDefault("https://creativecommons.org/licenses/by/4.0/")}
    AlertDialog(onDismissRequest=onClose,title={Text("Источники каталога")},text={
        Column(Modifier.heightIn(max=440.dp).verticalScroll(rememberScrollState())){
            Text("Vehicle data by VehiclesDB (vehiclesdb.com) · CC BY 4.0 · "+MiniTruckRegistry.sourceVersion)
            Text("Изменения: выбран раздел truck, сгруппированы имена, устранены повторы отображения; добавлены отдельные справочные позиции TrakSOS.")
            Text(notice)
            Text(license)
        }
    },confirmButton={TextButton(onClick=onClose){Text("Закрыть")}})
}
