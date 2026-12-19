package ru.traksos.minidiagnostic

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
internal fun J1939BitDialog(onClose:()->Unit) {
    val context=LocalContext.current
    val scope=rememberCoroutineScope()
    var catalog by remember { mutableStateOf(J1939BitCatalog.builtIn) }
    var busy by remember { mutableStateOf(false) }
    var note by remember { mutableStateOf("") }
    var query by remember { mutableStateOf("") }
    var pgn by remember { mutableStateOf("") }
    var data by remember { mutableStateOf("") }
    var sample by remember { mutableStateOf(false) }
    var limit by remember(catalog,query,pgn,data) { mutableIntStateOf(20) }
    val picker=rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if(uri!=null && !busy) {
            busy=true
            scope.launch {
                try {
                    val loaded=withContext(Dispatchers.IO) {
                        requireNotNull(context.contentResolver.openInputStream(uri)).use { J1939BitCatalog.read(it) }
                    }
                    catalog=loaded
                    note="Таблица открыта до закрытия окна."
                } catch(e:CancellationException) { throw e }
                catch(_:Exception) { note="Не удалось прочитать исходный файл ${J1939BitCatalog.FILE}. Текущий список сохранён." }
                finally { busy=false }
            }
        }
    }
    val frame=remember(pgn,data){ J1939BitCatalog.frame(pgn,data) }
    val found=remember(catalog,query,pgn,data) {
        if(data.isNotBlank() && frame==null) emptyList()
        else catalog.search(query,frame?.pgn ?: (if(pgn.isBlank()) null else (pgn.toIntOrNull() ?: -1)))
    }
    MiniScrollableDialog("J1939 · состояния по записи",onClose,spacing=8) {
        Text("Доступно полей · ${catalog.fields.size}. Разбор офлайн без команд адаптеру.")
        if(catalog===J1939BitCatalog.builtIn) {
            Text("Встроены четыре поля PGN 65265. Для расширенного поиска откройте ${J1939BitCatalog.FILE}.",style=MaterialTheme.typography.bodySmall)
            OutlinedButton(onClick={picker.launch(arrayOf("*/*"))},enabled=!busy,modifier=Modifier.fillMaxWidth()){
                Text(if(busy)"Проверка таблицы…" else "Открыть таблицу состояний")
            }
        } else TextButton(onClick={catalog=J1939BitCatalog.builtIn;note=""}) { Text("Выгрузить таблицу из памяти") }
        if(note.isNotBlank())Text(note)
        OutlinedTextField(query,{if(it.length<=80)query=it},label={Text("Поиск по SPN, группе или названию")},singleLine=true,modifier=Modifier.fillMaxWidth())
        OutlinedTextField(pgn,{if(it.length<=6 && it.all{c->c in '0'..'9'}){pgn=it;sample=false}},
            label={Text("PGN · десятичный")},singleLine=true,modifier=Modifier.fillMaxWidth())
        OutlinedTextField(data,{if(it.length<=5400){data=it;sample=false}else{data="";sample=false;note="Запись длиннее допустимого размера."}},
            label={Text("Байты HEX или CAN ID#данные")},maxLines=4,modifier=Modifier.fillMaxWidth())
        Text("Для полей после байта 8 нужна собранная нагрузка PGN. Для одного кадра укажите 8 цифр ID и 8 байтов через #, PGN можно оставить пустым.",style=MaterialTheme.typography.bodySmall)
        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
            TextButton(onClick={query="";pgn="65265";data="04 00 00 11 00 00 00 00";sample=true}){Text("Учебный пример")}
            TextButton(onClick={pgn="";query="";data="";sample=false}){Text("Сбросить ввод")}
        }
        if(sample) Text("Учебная запись · данные вымышлены")
        if(data.isNotBlank() && frame==null) Text("Проверьте HEX, длину и соответствие PGN идентификатору.",color=MaterialTheme.colorScheme.error)
        else {
            frame?.let { f -> Text("PGN ${f.pgn} · байтов ${f.bytes.size}"+(f.source?.let{" · SA $it"}?:"")) }
            Text("Найдено полей · ${found.size}. Источник и применимость к машине проверяются отдельно.")
            for(f in found.take(limit)) {
                OutlinedCard(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(12.dp)) {
                        Text("${f.group} · PGN ${f.pgn} · SPN ${f.spn}",style=MaterialTheme.typography.bodySmall)
                        Text(f.name,style=MaterialTheme.typography.titleMedium)
                        frame?.let { Text(f.describe(it.bytes),color=MaterialTheme.colorScheme.primary) }
                        Text("Байт ${f.byte1} · сдвиг ${f.shift} · маска 0x${f.mask.toString(16).uppercase()}",style=MaterialTheme.typography.bodySmall)
                    }
                }
            }
            if(limit<found.size) TextButton(onClick={limit+=20}){ Text("Ещё 20") }
        }
    }
}
