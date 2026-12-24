package ru.traksos.minidiagnostic

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.CancellationException
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.nio.ByteBuffer
import java.nio.charset.CodingErrorAction

internal object MiniTextImport {
    // No silent truncation, no replacement of malformed UTF-8.
    fun read(stream: InputStream, maxChars: Int): String {
        require(maxChars in 1..32768)
        return bounded(stream,maxChars)
    }

    fun parameterTable(stream:InputStream):String {
        val text=bounded(stream,100000)
        require(text.startsWith("MINI-PARAM-1\n") || text.startsWith("MINI-PARAM-1\r\n"))
        return text
    }

    private fun bounded(stream:InputStream,maxChars:Int):String {
        val maxBytes = maxChars * 4 + 3
        val out = ByteArrayOutputStream()
        val buffer = ByteArray(4096)
        while (true) {
            val n = stream.read(buffer)
            if (n < 0) break
            if (n == 0 || n > maxBytes - out.size()) throw IllegalArgumentException("SIZE")
            out.write(buffer,0,n)
        }
        val text = Charsets.UTF_8.newDecoder()
            .onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT)
            .decode(ByteBuffer.wrap(out.toByteArray())).toString().removePrefix("\uFEFF")
        require(text.length <= maxChars && text.isNotBlank())
        require(text.none { Character.isISOControl(it) && it !in listOf('\r','\n','\t') })
        return text
    }
}

// One user-selected file; temporary access only. No storage permissions,
// network calls, background work or persistent copy of imported text.
@Composable
internal fun MiniTextImportButton(label: String, maxChars: Int, enabled: Boolean = true,
    onLoaded: (String) -> Unit) {
    MiniTextImportButton(label,maxChars,enabled,validate={true},onLoaded=onLoaded)
}

@Composable
internal fun MiniTextImportButton(label: String, maxChars: Int, enabled: Boolean,
    validate: (String) -> Boolean, onLoaded: (String) -> Unit) {
    LocalTextButton(label,enabled,{MiniTextImport.read(it,maxChars)},validate,onLoaded)
}

@Composable
internal fun MiniParameterTableButton(enabled:Boolean,onLoaded:(String)->Unit) {
    LocalTextButton("Открыть таблицу параметров",enabled,MiniTextImport::parameterTable,
        {text -> try { MiniParameterArchive.parse(text); true } catch (_:IllegalArgumentException){ false } },onLoaded)
}

@Composable
private fun LocalTextButton(label:String,enabled:Boolean,read:(InputStream)->String,
    validate:(String)->Boolean,onLoaded:(String)->Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val currentLoaded by rememberUpdatedState(onLoaded)
    val currentEnabled by rememberUpdatedState(enabled)
    val currentValidator by rememberUpdatedState(validate)
    var busy by remember { mutableStateOf(false) }
    var status by remember { mutableStateOf("") }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null && !busy && currentEnabled) {
            busy = true
            status = ""
            scope.launch {
                try {
                    val validator=currentValidator
                    val text = withContext(Dispatchers.IO) {
                        context.contentResolver.openInputStream(uri)?.use { read(it) }
                            ?: throw IllegalArgumentException("UNREADABLE")
                    }
                    val valid=withContext(Dispatchers.Default){validator(text)}
                    if(!valid){status="Файл отклонён: формат записи не поддерживается. Предыдущие данные сохранены.";return@launch}
                    if (currentEnabled) {
                        currentLoaded(text)
                        status = "Файл загружен. Проверьте формат и источник."
                    } else status = "Загрузка отменена: изменился режим."
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Exception) {
                    status = "Не удалось загрузить файл. Нужен непустой текст UTF-8 в пределах лимита; данные не изменены."
                } finally {
                    busy = false
                }
            }
        }
    }
    OutlinedButton(onClick = {
        try { picker.launch("*/*") }
        catch (_: Exception) { status = "Системный выбор файла недоступен." }
    }, enabled = enabled && !busy, modifier = Modifier.fillMaxWidth()) {
        Text(if (busy) "Читаем файл…" else label)
    }
    if (status.isNotEmpty()) Text(status)
}
