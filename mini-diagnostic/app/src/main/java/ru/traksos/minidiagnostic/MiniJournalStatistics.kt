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
    var stats by remember{mutableStateOf<AutocomJournalStats?>(null)}
    var expanded by rememberSaveable{mutableStateOf(false)}
    LaunchedEffect(journal,count,generation,phase){
        stats=withContext(Dispatchers.IO){journal.statistics()}
    }
    val s=stats
    OutlinedCard(Modifier.fillMaxWidth()){
        Column(Modifier.padding(16.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
            Text("Статистика Bluetooth",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
            if(s==null){
                Text("Загрузка журнала…",style=MaterialTheme.typography.bodySmall)
            }else{
                Text("Сеансы: "+s.files+" / "+AutocomLocalJournal.MAX_SESSIONS,style=MaterialTheme.typography.bodyMedium)
                val fraction=maxOf(s.files.toFloat()/AutocomLocalJournal.MAX_SESSIONS,
                    s.bytes.toFloat()/AutocomLocalJournal.MAX_TOTAL_BYTES).coerceIn(0f,1f)
                LinearProgressIndicator(progress={fraction},modifier=Modifier.fillMaxWidth())
                Text(java.lang.String.format(java.util.Locale.ROOT,"Занято %.2f / 64 МиБ",s.bytes/1048576.0),
                    style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
                if(fraction>=0.9f)Text("Журнал почти заполнен. Сохраните архив перед очисткой.",color=MaterialTheme.colorScheme.error)
                HorizontalDivider()
                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(12.dp)){
                    Column(Modifier.weight(1f)){
                        Text(s.attempts.size.toString(),style=MaterialTheme.typography.headlineSmall)
                        Text("Попытки",style=MaterialTheme.typography.labelMedium)
                    }
                    Column(Modifier.weight(1f)){
                        Text(s.connected.toString(),style=MaterialTheme.typography.headlineSmall,color=MaterialTheme.colorScheme.primary)
                        Text("Открыт SPP",style=MaterialTheme.typography.labelMedium)
                    }
                    Column(Modifier.weight(1f)){
                        Text(s.failed.toString(),style=MaterialTheme.typography.headlineSmall,color=MaterialTheme.colorScheme.error)
                        Text("Не удалось",style=MaterialTheme.typography.labelMedium)
                    }
                }
                Text("Обрывы после открытия: ${s.drops} · отменено до открытия: ${s.cancelled}",style=MaterialTheme.typography.bodySmall)
                if(s.other>0)Text("Незавершённые / прочие: ${s.other}",style=MaterialTheme.typography.bodySmall)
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
                    s.medianConnectMs?.let{Text("Медиана всех успешных попыток: $it мс",style=MaterialTheme.typography.bodySmall)}
                    s.attempts.lastOrNull{it.durationMs!=null}?.durationMs?.let{
                        Text("Последний завершённый канал: "+it+" мс",style=MaterialTheme.typography.bodySmall)
                    }
                }
                }
                Text("Только Bluetooth-транспорт. Не подтверждает чтение ЭБУ.",style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}
