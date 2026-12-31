package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

@Composable
internal fun MiniEngineLookupDialog(picker:DriverPickerState,master:Boolean,back:()->Unit) {
    if(!master || !picker.byDiagram || !picker.byEngine)return
    val query=picker.engineQuery
    MiniFullscreenDialog("Двигатель и ЭБУ",back,showConnection=false) {
        Column(Modifier.weight(1f).fillMaxWidth().padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            OutlinedTextField(query,{picker.engineQuery=it.take(80)},modifier=Modifier.fillMaxWidth(),
                singleLine=true,label={Text("Модель, ЭБУ, код или команда CDP+")})
            if(query.isBlank()) {
                Text("Введите маркировку с таблички. Для ЯМЗ и Isuzu сначала укажите двигатель.")
                LazyColumn(Modifier.weight(1f)) {
                    item {
                        Text("Коды по лампе ЯМЗ-5340 и 536",style=MaterialTheme.typography.titleMedium)
                        Text(MiniYamzCodes.read,style=MaterialTheme.typography.bodySmall)
                    }
                    item {
                        Text("Коды Cummins по лампе МАЗ",style=MaterialTheme.typography.titleMedium)
                        Text(MiniMaz4371Codes.how,style=MaterialTheme.typography.bodySmall)
                    }
                    item{Text("Поиск по точной команде CDP+ показывает подходящие схемы. Текст в адаптер не передаётся.",style=MaterialTheme.typography.bodySmall)}
                    items(listOf("*65B_6E_250","*608 01 03","МАЗ 4371W2 4-2-6","МАЗ 4371W1 441","ЯМЗ 536 1-2-4","ЯМЗ 5340 Б2 SPN 168 FMI 4","ЯМЗ 536 KTS 543",
                        "ЯМЗ 536 АСКАН 22","CM2220","ЯМЗ 536","4HK1 P0087","6HK1 Flash 38","0 281 020 190")){sample->
                        MiniGuidedChoiceRow(sample){picker.engineQuery=sample}
                    }
                }
            } else key(query) {
                val result by produceState<Pair<List<String>,List<MiniEngineLookup.Card>>?>(null){
                    value=withContext(Dispatchers.Default) {
                        val info=MiniEngineLookup.reference(query)
                        info to if(info.isEmpty())MiniEngineLookup.search(query) else emptyList()
                    }
                }
                val loaded=result
                if(loaded==null)LinearProgressIndicator(Modifier.fillMaxWidth())
                else {
                    val (info,cards)=loaded
                    if(info.isEmpty())Text(if(cards.isEmpty())"Совпадений нет. Уточните маркировку."
                        else if(query.trim().startsWith("*"))"Найдено "+cards.size+". После выбора года останутся только схемы с этой командой."
                        else "Найдено "+cards.size+". Выбор года откроет все варианты модели. Сверьте двигатель заново.",
                        style=MaterialTheme.typography.bodySmall)
                    LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(10.dp)) {
                        items(info){line->Text(line)}
                        items(cards,key={it.key.title}){card->
                            Column(verticalArrangement=Arrangement.spacedBy(5.dp)) {
                                Text(card.key.title,style=MaterialTheme.typography.titleMedium)
                                for(note in card.notes){
                                    Text(note.engine,style=MaterialTheme.typography.labelLarge)
                                    Text(note.check,style=MaterialTheme.typography.bodySmall)
                                }
                                if(card.selectable){
                                    if(!query.trim().startsWith("*"))Text(card.variants.joinToString("\n"),style=MaterialTheme.typography.bodySmall)
                                    MiniGuidedChoiceRow("Проверить год и исполнение"){
                                        MiniEngineLookup.family(card.key,master,query)?.let{(maker,family)->
                                            picker.maker=maker
                                            picker.family=family
                                            picker.year=null
                                        }
                                    }
                                } else Text("Только справка · опрос недоступен",style=MaterialTheme.typography.labelMedium)
                            }
                        }
                    }
                }
            }
        }
    }
}
