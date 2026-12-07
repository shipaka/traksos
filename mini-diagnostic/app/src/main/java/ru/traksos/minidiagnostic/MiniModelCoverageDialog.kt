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
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

@Composable
internal fun MiniModelCoverageDialog(kind:VehicleKind,maker:String?,model:String?,onClose:()->Unit){
    val result by produceState<Result<Pair<List<MiniModelCoverage>,MiniModelCoverage?>>?>(null,kind,maker,model){
        value=null
        if(kind==VehicleKind.TRUCK)value=withContext(Dispatchers.Default){runCatching{
            val rows=MiniModelCoverageIndex.allTrucks()
            val selected=if(maker!=null&&model!=null)
                rows.firstOrNull{it.maker==maker&&it.model==model}?:MiniModelCoverageIndex.forTruck(maker,model)
            else null
            rows to selected
        }}
    }
    val all=result?.getOrNull()?.first.orEmpty()
    val selected=result?.getOrNull()?.second
    val linkedCount=remember(all){all.count{it.hasLinkedEvidence}}
    var onlyGaps by remember{mutableStateOf(true)}
    var search by remember{mutableStateOf(maker.orEmpty())}
    var opened by remember{mutableStateOf<Pair<String,String>?>(null)}
    val rows=remember(all,search,onlyGaps){all.filter{(!onlyGaps||!it.hasLinkedEvidence)&&miniSelectionMatches(it.maker+" "+it.model,search)}}
    MiniFullscreenDialog("Покрытие данных по моделям",onClose){
        LazyColumn(Modifier.weight(1f).fillMaxWidth(),contentPadding=PaddingValues(16.dp),
            verticalArrangement=Arrangement.spacedBy(8.dp)){
            if(kind==VehicleKind.TRAILER){
                item{
                    Text(listOfNotNull(maker,model).joinToString(" · ").ifBlank{"Прицеп не выбран"})
                    Text("Модельный каталог: "+MiniTrailerModelCatalog.count+" позиций. ABS/EBS выбирается по шильдику; точной привязки к прицепу пока нет.")
                    Text("Системы прицепов: "+CoverageRoadmap.targets.size+" · со связанным справочником: "+CoverageRoadmap.targets.count{ReferenceSelection.forTarget(it.id).isNotEmpty()})
                    Text("Нет связи между моделью полуприцепа и конкретным блоком. Ниже — самостоятельный реестр систем.")
                }
                items(CoverageRoadmap.targets){target->
                    Text(target.maker+" · "+target.model,style=MaterialTheme.typography.titleSmall)
                    val editions=ReferenceSelection.forTarget(target.id)
                    Text(if(editions.isEmpty())"Нет привязанной редакции кодов в индексе" else "Редакций справочников: "+editions.size)
                    editions.forEach{Text(it.title,style=MaterialTheme.typography.bodySmall)}
                    HorizontalDivider()
                }
            }else if(result==null){
                item{MiniLoadingLine();Text("Загрузка индекса моделей…")}
            }else if(result?.isFailure==true){
                item{MiniEmptyState("Индекс недоступен","Не удалось загрузить встроенную базу. Это не означает отсутствия сведений.")}
            }else{
                item{
                    Text("Грузовые позиции: "+all.size+" · есть привязанные сведения: "+linkedCount+" · без привязки: "+(all.size-linkedCount))
                    selected?.let{row->
                        Text(row.maker+" · "+row.model,style=MaterialTheme.typography.titleSmall)
                        MiniModelCoverageDetails(row)
                    }
                    OutlinedTextField(search,{search=it.take(100)},label={Text("Марка или модель")},singleLine=true,modifier=Modifier.fillMaxWidth())
                    Row{Checkbox(onlyGaps,{onlyGaps=it});Text("Только без привязанных сведений")}
                    Text("Найдено: "+rows.size)
                    Text("Ноль = нет прямой связи в индексе. Справочник блока может существовать отдельно.",style=MaterialTheme.typography.bodySmall)
                }
                items(rows){row->
                    val key=row.maker to row.model
                    OutlinedButton(onClick={opened=if(opened==key)null else key},modifier=Modifier.fillMaxWidth()){Text(row.maker+" · "+row.model)}
                    Text("Блоки "+row.blockNames+" · агрегаты "+row.powertrainNames+" · коды "+(row.scopedManualCodes+row.scopedCodeObservations),style=MaterialTheme.typography.bodySmall)
                    if(opened==key)MiniModelCoverageDetails(row)
                    HorizontalDivider()
                }
            }
        }
    }
}

@Composable
private fun MiniModelCoverageDetails(row:MiniModelCoverage){
    Text("Названия блоков: "+row.blockNames+" · силовые агрегаты: "+row.powertrainNames)
    Text("Наблюдения из отчётов: "+row.scopedCodeObservations+" · коды из ограниченных справочников: "+row.scopedManualCodes)
    Text("Общие ссылки по марке (не по модели): "+row.manufacturerOnly)
    TruckSystem.entries.filter{it!=TruckSystem.UNKNOWN}.forEach{system->
        val refs=row.named.filter{it.system==system}
        Text(system.title+": "+if(refs.isEmpty())"нет привязанных названий" else refs.joinToString{it.name},style=MaterialTheme.typography.bodySmall)
    }
    if(row.kamazNamed.isNotEmpty())Text("Дополнительные кандидаты КАМАЗ: "+row.kamazNamed.joinToString(),style=MaterialTheme.typography.bodySmall)
    row.scopedCodes.forEach{code->
        Text(code.title+" · "+code.count,style=MaterialTheme.typography.titleSmall)
        Text(code.scope,style=MaterialTheme.typography.bodySmall)
    }
    Text("Параметры, распиновки, схемы и точные профили не индексированы по комплектации; реальная связь не подтверждена.",style=MaterialTheme.typography.bodySmall)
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
