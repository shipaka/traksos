package ru.traksos.minidiagnostic

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.*
import java.io.File

@Composable
internal fun ArchiveSignalsDialog(log:File?,close:()->Unit){
    val context=LocalContext.current.applicationContext
    val cache=File(context.noBackupFilesDir,"signals-1384.csv")
    val scope=rememberCoroutineScope()
    var table by remember{mutableStateOf<ArchiveSignals?>(null)}
    var status by remember{mutableStateOf("")}
    var reading by remember{mutableStateOf(false)}
    var query by remember{mutableStateOf("")}
    var pgn by remember{mutableStateOf("")}
    var hex by remember{mutableStateOf("")}
    var replay by remember{mutableStateOf<List<String>?>(null)}
    suspend fun load(uri:android.net.Uri?){
        reading=true
        try{
            table=withContext(Dispatchers.IO){
                val bytes:ByteArray
                val stream=if(uri==null)cache.inputStream() else requireNotNull(context.contentResolver.openInputStream(uri))
                bytes=stream.use { input ->
                    val buffer=ByteArray(136629)
                    var n=0
                    while(n<buffer.size){
                        val count=input.read(buffer,n,buffer.size-n)
                        if(count<0)break
                        require(count>0)
                        n+=count
                    }
                    buffer.copyOf(n)
                }
                val parsed=ArchiveSignals.load(bytes)
                if(uri!=null){
                    val tmp=File.createTempFile("signals",".tmp",context.noBackupFilesDir)
                    try{tmp.writeBytes(bytes);check(tmp.renameTo(cache))}finally{tmp.delete()}
                }
                parsed
            }
            status=""
        }catch(e:CancellationException){throw e}
        catch(e:Exception){status="Нужен исходный Mini-1384-v2.csv или Mini-1384.csv без пересохранения."}
        finally{reading=false}
    }
    val picker=rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()){uri->
        if(uri!=null)scope.launch{load(uri)}
    }
    LaunchedEffect(Unit){if(cache.exists())load(null)}
    LaunchedEffect(table,log){
        if(log!=null){
            replay=null
            replay=withContext(Dispatchers.IO){
                try{
                    require(log.length() in 1L..AutocomLocalJournal.MAX_BYTES.toLong())
                    val report=J1939JournalReplay.read(log.readText())
                    val result=J1939JournalReplay.faultRows(report).toMutableList()
                    val t=table
                    if(t!=null){
                        val params=mutableListOf<String>()
                        report.parameters.forEachIndexed{index,p->
                            for(r in t.readings(p.pgn,p.bytes))
                                params.add("Ответ ${index+1} · "+p.route.label+" · SA "+p.source.toString(16).uppercase().padStart(2,'0')+" · "+r)
                        }
                        result.addAll(params.ifEmpty{listOf("Нет подтверждённых последовательностью ответов с источником из DM1 на том же маршруте.")})
                    }
                    result
                }catch(e:CancellationException){throw e}
                catch(e:Exception){listOf("Не удалось прочитать запись")}
            }
        }
    }
    AlertDialog(onDismissRequest=close,title={Text("J1939 · расширенный разбор")},text={
        Column{
            val t=table
            if(status.isNotEmpty())Text(status)
            if(t==null)Text(if(log==null)
                "Импортируйте Mini-1384-v2.csv или Mini-1384.csv. Таблица останется на телефоне до удаления."
                else "Коды из архива доступны без CSV. Для расширенных параметров импортируйте Mini-1384-v2.csv.")
            Row{
                TextButton(enabled=!reading,onClick={picker.launch(arrayOf("*/*"))}){Text(if(reading)"Загрузка…" else "Импорт CSV")}
                if(t!=null)TextButton(enabled=!reading,onClick={
                    if(cache.delete() || !cache.exists()){table=null;replay=null;status="Таблица удалена. Журналы сохранены."}
                    else status="Ошибка удаления"
                }){Text("Удалить таблицу")}
            }
            if(t!=null || log!=null){
                if(t!=null)Text("1 384 поля · 375 PGN. Расчёт по записи, без отправки команд. Единицы из таблицы.",style=MaterialTheme.typography.bodySmall)
                OutlinedTextField(query,{query=it.take(60)},singleLine=true,label={Text("PGN, SPN, FMI или название")})
                val list=remember(t,log,replay,pgn,hex,query){
                    val raw=hex.filterNot{it.isWhitespace()}
                    val k=pgn.toIntOrNull()
                    val data=when{
                        log!=null->replay?:listOf("Расчёт…")
                        t==null->emptyList()
                        raw.isEmpty()->t.groups.values.flatten().filter{k==null || it.pgn==k}.map{
                            it.label+"\nБайт "+(it.offset+1)+" · длина "+it.width+" · LE × "+it.scale+" + ("+it.bias+") "+it.unit
                        }
                        k==null || k !in t.groups->listOf("Укажите известный PGN десятичным числом")
                        !raw.matches(Regex("([a-fA-F0-9]{2}){1,200}"))->listOf("Нужно от 1 до 200 байт HEX")
                        else->{
                            val b=raw.chunked(2).map{it.toInt(16).toByte()}.toByteArray()
                            val values=t.readings(k,b)
                            val skipped=t.groups.getValue(k).size-values.size
                            if(skipped==0)values else listOf("Недостаточно байтов для полей · $skipped")+values
                        }
                    }
                    data.filter{it.contains(query.trim(),ignoreCase=true)}
                }
                key(query,log){
                    LazyColumn(verticalArrangement=Arrangement.spacedBy(8.dp)){
                        if(log==null)item{
                            OutlinedTextField(pgn,{pgn=it.filter{c->c in '0'..'9'}.take(5)},label={Text("PGN, например 61444")},singleLine=true)
                            OutlinedTextField(hex,{hex=it.take(1000)},label={Text("Данные HEX без CAN ID")},maxLines=3)
                            Text("Для длинных сообщений вводите уже собранные данные одного источника.",style=MaterialTheme.typography.bodySmall)
                        }
                        item{Text("Строк · "+list.size)}
                        items(list){Text(it);HorizontalDivider()}
                    }
                }
            }
        }
    },confirmButton={TextButton(onClick=close){Text("Назад")}})
}