package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

// A read-only view over the existing catalog. No fuzzy part-number replacement.
internal fun miniStandalonePartCandidates(query:String, exact:Boolean, kind:VehicleKind?):List<EcuPartReference>{
    val input=query.trim()
    if(input.length !in 2..96 || input.any{it.isISOControl()})return emptyList()
    val key=if(exact)MiniPartCatalog.normalize(input)?:return emptyList() else null
    val words=input.split(Regex("\\s+"))
    return MiniPartCatalog.entries.asSequence()
        .filter{kind==null||it.vehicle==kind}
        .filter{row->
            if(exact)row.part==key else {
                val text=listOf(row.maker,row.family,row.role.title,row.variant).joinToString(" ")
                words.all{text.contains(it,ignoreCase=true)}
            }
        }.distinct().sortedWith(compareBy<EcuPartReference>{it.maker}.thenBy{it.family}.thenBy{it.part}).toList()
}

@Composable
internal fun MiniStandalonePartSearch(){
    var query by rememberSaveable{mutableStateOf("")}
    var exact by rememberSaveable{mutableStateOf(true)}
    var kind by rememberSaveable{mutableStateOf<VehicleKind?>(null)}
    var page by remember(query,exact,kind){mutableIntStateOf(0)}
    var selected by remember(query,exact,kind){mutableStateOf<EcuPartReference?>(null)}
    Text("Поиск по деталям и блокам",style=MaterialTheme.typography.titleMedium)
    listOf(true,false).forEach{mode->
        Row(verticalAlignment=androidx.compose.ui.Alignment.CenterVertically){
            RadioButton(selected=exact==mode,onClick={exact=mode})
            Text(if(mode)"Точный артикул" else "Производитель, семейство или описание")
        }
    }
    (listOf<VehicleKind?>(null)+VehicleKind.entries).forEach{option->
        Row(verticalAlignment=androidx.compose.ui.Alignment.CenterVertically){
            RadioButton(selected=kind==option,onClick={kind=option})
            Text(option?.title?:"Вся техника")
        }
    }
    OutlinedTextField(query,{query=it.take(96)},label={Text(if(exact)"Полный артикул" else "Название или описание")},
        modifier=Modifier.fillMaxWidth(),singleLine=true)
    val hits=remember(query,exact,kind){miniStandalonePartCandidates(query,exact,kind)}
    if(query.trim().length<2){
        Text("Введите поисковый запрос. В артикуле сохраняйте нули и суффиксы.")
        return
    }
    Text("Совпадений: "+hits.size)
    if(hits.isEmpty())Text("В существующем каталоге совпадений нет.")
    val safePage=page.coerceIn(0,miniReferenceLastPage(hits.size))
    hits.drop(safePage*MINI_REFERENCE_PAGE_SIZE).take(MINI_REFERENCE_PAGE_SIZE).forEach{row->
        OutlinedCard(onClick={selected=row},modifier=Modifier.fillMaxWidth()){
            Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                Text(row.part,style=MaterialTheme.typography.titleMedium)
                Text(row.maker+" · "+row.family)
                Text(row.vehicle.title+" · "+row.role.title,style=MaterialTheme.typography.bodySmall)
            }
        }
        if(selected==row){
            MiniReferenceBriefCard(row.maker+" · "+row.family,row.part,row.variant,
                row.vehicle.title+" · "+row.role.title,
                "Артикул не подтверждает совместимость, распиновку или диагностический протокол.",row.evidence.title)
        }
    }
    MiniReferencePager(safePage,hits.size){page=it;selected=null}
}
