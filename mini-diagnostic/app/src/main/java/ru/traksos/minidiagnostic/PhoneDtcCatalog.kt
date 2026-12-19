package ru.traksos.minidiagnostic

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.*
import java.io.File

@Composable
internal fun PhoneDtcCatalog(onClose: () -> Unit) {
    val context = LocalContext.current.applicationContext
    val file = File(context.noBackupFilesDir, "systems-1219.csv")
    var index by remember { mutableStateOf<PhoneCatalogIndex?>(null) }
    var query by remember { mutableStateOf("") }
    var trucks by remember { mutableStateOf(true) }
    var message by remember { mutableStateOf("Открываем каталог…") }
    var loading by remember { mutableStateOf(true) }
    val scope = rememberCoroutineScope()
    suspend fun read(uri: Uri?) {
        loading = true
        try {
            index = withContext(Dispatchers.IO) {
                if (uri == null) file.inputStream().use { PhoneCatalogIndex.load(it) }
                else {
                    val bytes = ByteArray(209548)
                    requireNotNull(context.contentResolver.openInputStream(uri)).use {
                        java.io.DataInputStream(it).readFully(bytes)
                        require(it.read() == -1)
                    }
                    val result = PhoneCatalogIndex.load(bytes.inputStream())
                    val tmp = File.createTempFile("dtc", ".tmp", context.noBackupFilesDir)
                    try {
                        tmp.writeBytes(bytes)
                        check(tmp.renameTo(file))
                    } finally { tmp.delete() }
                    result
                }
            }
            message = ""
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            message = if (uri == null) "Выберите systems.csv из комплекта Mini. Он сохранится на телефоне."
                else "Не удалось загрузить каталог. Нужен исходный systems.csv без изменений."
        } finally { loading = false }
    }
    LaunchedEffect(Unit) { read(null) }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) scope.launch { read(uri) }
    }
    val results = remember(index, query, trucks) { index?.find(query, trucks).orEmpty() }
    AlertDialog(onDismissRequest = onClose, title = { Text("Каталог блоков") },
        text = {
            LazyColumn(Modifier.fillMaxWidth().heightIn(max = 480.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                item {
                    Text("Справочник работает без сети. Выбор строки не отправляет команд в автомобиль.")
                    if (message.isNotEmpty()) Text(message)
                    if (index != null) {
                        OutlinedTextField(query, { query = it.take(80) }, singleLine = true,
                            label = { Text("ID, раздел, протокол") }, placeholder = { Text("053 scaems") })
                        TextButton(onClick = { trucks = !trucks }) {
                            Text(if (trucks) "Грузовые · показать все" else "Все · только грузовые")
                        }
                        Text("Найдено " + results.size)
                    }
                }
                items(results) { row ->
                    Text(row, style = MaterialTheme.typography.bodyMedium)
                    HorizontalDivider()
                }
            }
        },
        dismissButton = { TextButton(enabled = !loading, onClick = { picker.launch(arrayOf("*/*")) }) { Text("Импорт CSV") } },
        confirmButton = { TextButton(onClick = onClose) { Text("Закрыть") } })
}
