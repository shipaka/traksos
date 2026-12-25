package ru.traksos.minidiagnostic

import android.content.Context
import android.net.Uri
import android.util.AtomicFile
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

private object MiniSitrakPrivateStore {
    private fun file(c:Context)=AtomicFile(File(c.noBackupFilesDir,"mini-sitrak-candidate-v1.zip"))
    @Synchronized fun load(c:Context):MiniSitrakCandidateCatalog? {
        val f=file(c)
        val stream=try{f.openRead()}catch(_:java.io.FileNotFoundException){return null}
        return stream.use{
            MiniSitrakCandidateCatalog.decodePackage(MiniSitrakCandidateCatalog.readBounded(it,MiniSitrakCandidateCatalog.MAX_PACKAGE_BYTES))
        }
    }
    @Synchronized fun import(c:Context,uri:Uri):MiniSitrakCandidateCatalog {
        val bytes=c.contentResolver.openInputStream(uri)?.use{
            MiniSitrakCandidateCatalog.readBounded(it,MiniSitrakCandidateCatalog.MAX_PACKAGE_BYTES)
        }?:throw IllegalArgumentException("Unreadable document")
        val verified=MiniSitrakCandidateCatalog.decodePackage(bytes)
        val f=file(c)
        val output=f.startWrite()
        try {
            output.write(bytes)
            f.finishWrite(output)
        } catch(e:Exception) {
            f.failWrite(output)
            throw e
        }
        // AtomicFile can log a failed rename rather than throw. Verify the
        // installed bytes before claiming success; never accept a partial file.
        require(f.openRead().use{
            MiniSitrakCandidateCatalog.readBounded(it,MiniSitrakCandidateCatalog.MAX_PACKAGE_BYTES)
        }.contentEquals(bytes)){"Local package write not verified"}
        return verified
    }
    @Synchronized fun clear(c:Context):Boolean {
        val f=file(c)
        f.delete()
        return !f.baseFile.exists()
    }
}

@Composable
internal fun MiniSitrakCandidateDialog(onClose:()->Unit){
    val context=LocalContext.current.applicationContext
    val scope=rememberCoroutineScope()
    var catalog by remember{mutableStateOf<MiniSitrakCandidateCatalog?>(null)}
    var busy by remember{mutableStateOf(true)}
    var message by remember{mutableStateOf("")}
    var ecu by rememberSaveable{mutableStateOf<String?>(null)}
    var protocol by rememberSaveable{mutableStateOf(MiniSitrakCandidateCatalog.Protocol.J1939.name)}
    var query by rememberSaveable{mutableStateOf("")}
    var page by remember{mutableIntStateOf(0)}
    var clearConfirm by remember{mutableStateOf(false)}
    val activeProtocol=MiniSitrakCandidateCatalog.Protocol.valueOf(protocol)
    LaunchedEffect(context){
        try {
            catalog=withContext(Dispatchers.IO){MiniSitrakPrivateStore.load(context)}
        }catch(e:CancellationException){throw e}
        catch(_:Exception){message="Сохранённый пакет не прошёл проверку. Выберите исходный ZIP заново."}
        finally{busy=false}
    }
    val picker=rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()){uri->
        if(uri!=null && !busy){
            busy=true
            scope.launch {
                try{
                    catalog=withContext(Dispatchers.IO){MiniSitrakPrivateStore.import(context,uri)}
                    ecu=null;query="";page=0
                    message="Локальный пакет проверен и сохранён."
                }catch(e:CancellationException){throw e}
                catch(_:Exception){message="Пакет отклонён. Подходит только исходный ZIP данной версии; прежние данные не заменены."}
                finally{busy=false}
            }
        }
    }
    MiniReferenceScreen("SITRAK · справочные кандидаты",{if(!busy)onClose()}){
        Text("Не заводская подтверждённая расшифровка",fontWeight=FontWeight.Bold)
        Text("Вариант ЭБУ: UNSPECIFIED (не установлен). Описания из исходной таблицы, возможны ошибки перевода. Сверяйте маркировку, ревизию и документацию установленного блока. Не используйте для автоматического поиска причины или замены деталей.")
        Text("Ручной локальный справочник. Нет запросов к машине, сетевого обмена, передачи или автоматического добавления в базу ошибок.")
        Text(MiniSitrakCandidateCatalog.CREDIT,style=MaterialTheme.typography.bodySmall)
        Text("Ревизия источника: "+MiniSitrakCandidateCatalog.SOURCE,style=MaterialTheme.typography.bodySmall)
        Text("Адаптация: TrakSOS Mini; дубликаты объединены, конфликтующие ключи исключены из выдачи.",style=MaterialTheme.typography.bodySmall)
        OutlinedButton(onClick={picker.launch(arrayOf("application/zip","application/octet-stream"))},
            enabled=!busy,modifier=Modifier.fillMaxWidth()){Text("Импортировать приватный ZIP МегаДата")}
        if(busy)LinearProgressIndicator(Modifier.fillMaxWidth())
        if(message.isNotEmpty())Text(message,style=MaterialTheme.typography.bodySmall)
        val data=catalog
        if(data==null && !busy)Text("Пакет не установлен. Выберите сохранённый ZIP; приложение не скачивает и не распространяет исходную таблицу автоматически.")
        if(data!=null) {
            OutlinedButton(onClick={clearConfirm=true},enabled=!busy,modifier=Modifier.fillMaxWidth()){Text("Удалить локальный пакет")}
            Text("Записей в справочнике: ${data.size} · ЭБУ: ${data.ecus.size} · конфликтных ключей исключено: ${data.conflictCount}",
                fontWeight=FontWeight.SemiBold)
            MiniReferenceFamilyPicker(data.ecus,ecu,{it}){selected->ecu=selected;query="";page=0}
            val selected=ecu
            if(selected!=null && selected in data.ecus){
                Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                    MiniSitrakCandidateCatalog.Protocol.entries.forEach{item->
                        FilterChip(selected=activeProtocol==item,onClick={protocol=item.name;query="";page=0},
                            label={Text(if(item==MiniSitrakCandidateCatalog.Protocol.J1939)"SPN:FMI" else "OEM")})
                    }
                }
                val rows=remember(data,selected,activeProtocol){data.rowsFor(selected,activeProtocol)}
                Text("Точных записей в выбранной группе: ${rows.size}")
                OutlinedTextField(query,{value->if(value.length<=20 && value.none{it.isISOControl()}){query=value;page=0}},
                    modifier=Modifier.fillMaxWidth(),singleLine=true,
                    label={Text(if(activeProtocol==MiniSitrakCandidateCatalog.Protocol.J1939)"Полный код, например 1045:3" else "Полный исходный OEM-код")})
                if(query.isNotBlank()){
                    when(val result=data.lookup(selected,activeProtocol,query)){
                        is MiniSitrakCandidateCatalog.Match.Found->SitrakCandidateRow(result.row)
                        MiniSitrakCandidateCatalog.Match.Conflict->Text("Конфликт источника: для этого точного ключа есть разные описания. Расшифровка не показывается.")
                        MiniSitrakCandidateCatalog.Match.Invalid->Text("Неверный формат. Введите точный полный код без догадок о пропущенных полях.")
                        MiniSitrakCandidateCatalog.Match.Missing->Text("Точного ключа нет в выбранном справочнике. Другие ЭБУ и форматы не подставляются.")
                    }
                }else{
                    val safePage=page.coerceIn(0,miniReferenceLastPage(rows.size))
                    rows.drop(safePage*MINI_REFERENCE_PAGE_SIZE).take(MINI_REFERENCE_PAGE_SIZE).forEach{SitrakCandidateRow(it)}
                    MiniReferencePager(safePage,rows.size){page=it}
                }
            }
        }
    }
    if(clearConfirm)AlertDialog(onDismissRequest={clearConfirm=false},
        title={Text("Удалить локальный пакет?")},
        text={Text("Удаляется только импортированный справочник SITRAK. История диагностики и другие базы останутся.")},
        confirmButton={TextButton(onClick={
            clearConfirm=false;busy=true
            scope.launch{
                try{
                    if(withContext(Dispatchers.IO){MiniSitrakPrivateStore.clear(context)}){
                        catalog=null;ecu=null;query="";page=0;message="Локальный пакет удалён."
                    }else message="Удаление не подтверждено."
                }catch(e:CancellationException){throw e}
                catch(_:Exception){message="Не удалось удалить локальный пакет."}
                finally{busy=false}
            }
        }){Text("Удалить")}},
        dismissButton={TextButton(onClick={clearConfirm=false}){Text("Отмена")}})
}

@Composable
private fun SitrakCandidateRow(row:MiniSitrakCandidateCatalog.Row){
    OutlinedCard(Modifier.fillMaxWidth()){
        Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
            Text(row.key.ecu+" · "+row.key.protocol.name+" · "+row.key.code,fontWeight=FontWeight.Bold)
            Text("Вариант ЭБУ неизвестен · справочный кандидат",style=MaterialTheme.typography.labelMedium)
            Text("Исходное описание: "+row.description)
            Text(row.locator,style=MaterialTheme.typography.bodySmall)
        }
    }
}
