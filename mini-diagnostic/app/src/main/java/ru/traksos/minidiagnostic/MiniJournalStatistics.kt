package ru.traksos.minidiagnostic

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

@Composable
internal fun MiniJournalStatistics(journal:AutocomLocalJournal,count:Int,generation:Long,phase:MiniSppPhase){
    var stats by remember(journal){mutableStateOf<AutocomJournalStats?>(null)}
    var expanded by rememberSaveable{mutableStateOf(false)}
    var refresh by remember{mutableIntStateOf(0)}
    var loading by remember{mutableStateOf(true)}
    var failed by remember{mutableStateOf(false)}
    LaunchedEffect(journal,count,generation,phase,refresh){
        loading=true
        failed=false
        val result=withContext(Dispatchers.IO){runCatching{journal.statistics()}}
        stats=result.getOrNull()
        failed=result.isFailure
        loading=false
    }
    val s=stats
    OutlinedCard(Modifier.fillMaxWidth()){
        Column(Modifier.padding(16.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
            Text("Статистика Bluetooth",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
            OutlinedButton(onClick={refresh++},enabled=!loading,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                Text("Обновить статистику")
            }
            if(loading){
                MiniLoadingLine()
                Text("Загрузка журнала…",style=MaterialTheme.typography.bodySmall)
            }else if(failed){
                Text("Не удалось прочитать статистику. Повторите обновление.",color=MaterialTheme.colorScheme.error)
            }else if(s!=null){
                val capacity=miniJournalCapacity(s.files,s.bytes)
                Text("Сеансы: "+s.files+" / "+AutocomLocalJournal.MAX_SESSIONS,style=MaterialTheme.typography.bodyMedium)
                LinearProgressIndicator(progress={capacity.sessions},modifier=Modifier.fillMaxWidth().semantics{
                    contentDescription="Заполненность по количеству сеансов"
                })
                Text(java.lang.String.format(java.util.Locale.ROOT,"Хранилище: %.2f / %d МиБ",s.bytes/1048576.0,AutocomLocalJournal.MAX_TOTAL_BYTES/1048576),
                    style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
                LinearProgressIndicator(progress={capacity.storage},modifier=Modifier.fillMaxWidth().semantics{
                    contentDescription="Заполненность хранилища журнала"
                })
                if(capacity.nearLimit)Text(
                    if(capacity.full)"Достигнут лимит журнала. Сохраните архив перед очисткой."
                    else "Журнал почти заполнен. Сохраните архив перед очисткой.",
                    color=MaterialTheme.colorScheme.error)
                HorizontalDivider()
                val metrics=listOf("Попытки" to s.attempts.size,"Открытие SPP" to s.connected,"Не открыто" to s.failed)
                val columns=if(miniAdaptiveColumns()==1)1 else 3
                metrics.chunked(columns).forEach{row->
                    Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(12.dp)){
                        row.forEach{(label,value)->
                            Column(Modifier.weight(1f)){
                                Text(value.toString(),style=MaterialTheme.typography.headlineSmall,
                                    color=when(label){
                                        "Открытие SPP"->MaterialTheme.colorScheme.primary
                                        "Не открыто"->MaterialTheme.colorScheme.error
                                        else->MaterialTheme.colorScheme.onSurface
                                    })
                                Text(label,style=MaterialTheme.typography.labelMedium)
                            }
                        }
                    }
                }
                Text("Обрывы после открытия: ${s.drops} · отменено до открытия: ${s.cancelled}",style=MaterialTheme.typography.bodySmall)
                if(s.noEcuData>0)Text("Связь с адаптером есть, данных ЭБУ нет: ${s.noEcuData}",style=MaterialTheme.typography.bodySmall)
                if(s.failedAfterOpening>0)Text("Ошибок после открытия SPP: ${s.failedAfterOpening}",color=MaterialTheme.colorScheme.error,style=MaterialTheme.typography.bodySmall)
                if(s.unconfirmedCloses>0)Text("Сеансы без подтверждения закрытия сокета: ${s.unconfirmedCloses}",color=MaterialTheme.colorScheme.error,style=MaterialTheme.typography.bodySmall)
                if(s.interrupted>0)Text("Записи без окончания (неактивные): ${s.interrupted}",color=MaterialTheme.colorScheme.error,style=MaterialTheme.typography.bodySmall)
                if(s.activeSessions>0)Text("Сеансы в процессе: ${s.activeSessions}",style=MaterialTheme.typography.bodySmall)
                if(s.other>0)Text("Прочие попытки без открытия: ${s.other}",style=MaterialTheme.typography.bodySmall)
                if(s.notAttempted>0)Text("Чтение не запускалось: ${s.notAttempted}",style=MaterialTheme.typography.bodySmall)
                if(s.rxLimited>0)Text("Лимит записи RX достигнут в ${s.rxLimited} сеансах. Входящие данные могут быть неполными.",color=MaterialTheme.colorScheme.error,style=MaterialTheme.typography.bodySmall)
                if(s.journalLimited>0)Text("Лимит журнала достигнут в ${s.journalLimited} сеансах. Запись могла завершиться досрочно.",color=MaterialTheme.colorScheme.error,style=MaterialTheme.typography.bodySmall)
                if(s.unreadable>0)Text("Не удалось разобрать записей: ${s.unreadable}",color=MaterialTheme.colorScheme.error,style=MaterialTheme.typography.bodySmall)
                TextButton(onClick={expanded=!expanded},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                    Text(if(expanded)"Скрыть график подключения" else "График подключения")
                }
                if(expanded){
                val times=s.attempts.mapNotNull{it.openedMs}.takeLast(20)
                if(times.isEmpty())Text("График появится после успешного открытия SPP.",style=MaterialTheme.typography.bodySmall)
                else{
                    Text("Время подключения, мс",fontWeight=FontWeight.SemiBold)
                    val scale=times.maxOrNull()!!.coerceAtLeast(1L)
                    val color=MaterialTheme.colorScheme.primary
                    val axis=MaterialTheme.colorScheme.outlineVariant
                    Text("Макс. на графике: $scale мс",style=MaterialTheme.typography.labelSmall)
                    Canvas(Modifier.fillMaxWidth().height(100.dp).semantics{
                        contentDescription="Последние успешные подключения, миллисекунды: "+times.joinToString(", ")
                    }){
                        val cell=size.width/times.size
                        for(i in 0..2){
                            val y=size.height*i/2f
                            drawLine(axis,Offset(0f,y),Offset(size.width,y),strokeWidth=1f)
                        }
                        times.forEachIndexed{i,v->
                            val h=(size.height*(v.toDouble()/scale).toFloat()).coerceIn(1f,size.height)
                            drawRect(color,Offset(i*cell+cell*0.15f,size.height-h),Size(cell*0.7f,h))
                        }
                    }
                    Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
                        Text("Раньше",style=MaterialTheme.typography.labelSmall)
                        Text("Последнее: "+times.last()+" мс",style=MaterialTheme.typography.labelSmall)
                    }
                    s.medianConnectMs?.let{Text("Медиана времени открытия SPP: $it мс",style=MaterialTheme.typography.bodySmall)}
                    s.attempts.lastOrNull{it.durationMs!=null}?.durationMs?.let{
                        Text("Последний интервал до записи окончания: "+it+" мс",style=MaterialTheme.typography.bodySmall)
                    }
                }
                }
                Text("Только Bluetooth-транспорт. Не подтверждает чтение ЭБУ.",style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}
