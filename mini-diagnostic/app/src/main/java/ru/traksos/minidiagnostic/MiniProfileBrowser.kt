package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
internal fun MiniProfileBrowser(initial:String,close:()->Unit){
    var batch by remember{mutableStateOf(false)}
    if(batch){MiniBatchDialog{batch=false};return}
    var query by remember(initial){mutableStateOf(initial)}
    var expanded by remember(query){mutableStateOf<Int?>(null)}
    val opening=query.trim().startsWith("*668_")
    val results=remember(query){if(opening)MiniUdsProfileCheck.candidates(query) else MiniProfileIndex.find(query)}
    MiniFullscreenDialog("Профили блоков",close,showConnection=false){
        Column(Modifier.weight(1f).fillMaxWidth().padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            TextButton(onClick={batch=true}){Text("Сверить журнал CDP+")}
            OutlinedTextField(query,{query=it.take(257)},singleLine=true,modifier=Modifier.fillMaxWidth(),
                label={Text("Марка, адрес, номер или команда *668")})
            Text("Вариантов · "+results.size+"   ·   Справочник без подключения",style=MaterialTheme.typography.bodySmall)
            if(opening)Text("Сравнение по семейству, скорости и паре CAN ID. Совпадение не подтверждает модель или сеанс.")
            if(results.isEmpty())Text("Совпадений нет. Попробуйте марку или адрес без модели.")
            LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(6.dp)){
                items(results,key={it.number}){r->
                    OutlinedCard(onClick={expanded=if(expanded==r.number)null else r.number},
                        modifier=Modifier.fillMaxWidth()){
                        Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                            Text(listOf(r.make,r.model,r.role.ifBlank{r.name}).filter{it.isNotBlank()}.joinToString(" · "),
                                style=MaterialTheme.typography.titleSmall)
                            Text(r.ref+" · SIM "+r.sim+" · ключ "+r.key)
                            if(expanded==r.number){
                                Text(r.name,style=MaterialTheme.typography.bodySmall)
                                val route = r.connection
                                Text(route.method,style=MaterialTheme.typography.titleSmall)
                                Text(route.address)
                                if(r.state=="match")Text(r.status)
                                if(r.context.isNotEmpty())Text("Маршрут для сравнения · "+r.context)
                                if(!MiniProfileEvidence.secondary(r) && r.state!="k3" && r.pattern!="*")Text(r.hint,style=MaterialTheme.typography.bodySmall)
                                Text(if(MiniProfileEvidence.secondary(r)) r.reference else route.check)
                                if(r.crosscheck.isNotEmpty())Text(r.crosscheck,style=MaterialTheme.typography.bodySmall)
                                Text(route.instructions,style=MaterialTheme.typography.bodySmall)
                                if(opening)Text(if(r.opening.isNotBlank() && r.opening==query.trim().uppercase())
                                    "Полное совпадение с записью открытия" else "Только совпадение параметров канала")
                                MiniVolvoTrace.note(r)?.let{Text(it,style=MaterialTheme.typography.bodySmall)}
                                MiniUdsRecord(r)
                            }
                        }
                    }
                }
            }
        }
    }
}
