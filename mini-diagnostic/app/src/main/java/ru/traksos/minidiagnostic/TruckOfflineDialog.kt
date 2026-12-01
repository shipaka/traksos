package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import org.json.JSONArray
import org.json.JSONObject

@Composable
fun TruckOfflineDialog(vehicleLabel:String,onClose:()->Unit) {
    val context=LocalContext.current
    val prefs=remember { context.getSharedPreferences("truck_offline_observations_v1",0) }
    var protocol by remember { mutableStateOf(TruckOfflineProtocol.DM1) }
    var input by remember { mutableStateOf("") }
    var source by remember { mutableStateOf("") }
    var result by remember { mutableStateOf<TruckReview?>(null) }
    var historyOpen by remember { mutableStateOf(false) }
    var vendorOpen by remember { mutableStateOf(false) }
    var saveStatus by remember { mutableStateOf("") }
    var importing by remember { mutableStateOf(false) }
    var importStatus by remember { mutableStateOf("") }
    val scope = rememberCoroutineScope()
    val filePicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null && !importing) {
            importing = true
            importStatus = ""
            scope.launch {
                try {
                    val imported = withContext(Dispatchers.IO) {
                        context.contentResolver.openInputStream(uri)?.use { TruckCanFileImport.read(it) }
                    }
                    if (imported == null) importStatus = "Файл отклонён: нужен ограниченный текстовый журнал CAN"
                    else {
                        protocol = TruckOfflineProtocol.CAN_CAPTURE
                        input = imported
                        source = ""
                        result = TruckOfflineReview.decode(protocol, input)
                        saveStatus = ""
                        importStatus = "Файл разобран. Источник и полнота записи не подтверждены."
                    }
                } catch (e: kotlinx.coroutines.CancellationException) { throw e }
                catch (_: Exception) { importStatus = "Не удалось открыть журнал CAN" }
                finally { importing = false }
            }
        }
    }
    var journal by remember {
        mutableStateOf(runCatching {
            val stored=prefs.getString("entries","[]").orEmpty()
            if(stored.length>400000) emptyList() else {
                val a=JSONArray(stored)
                (0 until minOf(a.length(),20)).mapNotNull { a.optJSONObject(it) }
            }
        }.getOrDefault(emptyList()))
    }
    fun save(r:TruckReview) {
        val row=JSONObject().put("time",System.currentTimeMillis())
            .put("vehicleLabel",vehicleLabel).put("origin","MANUAL_IMPORT_UNVERIFIED")
            .put("protocol",r.protocol.name).put("outcome",r.outcome.name)
            .put("source",r.source?:JSONObject.NULL).put("rawHex",r.rawHex?:JSONObject.NULL)
            .put("unknownCount",r.unknownCount).put("rawCapture",r.rawCapture?:JSONObject.NULL)
        val next=(listOf(row)+journal).take(20)
        val a=JSONArray()
        next.forEach { a.put(it) }
        prefs.edit().putString("entries",a.toString()).apply()
        journal=next
        saveStatus="Запись добавлена в локальный журнал"
    }
    if(vendorOpen) TruckVendorDtcDialog { vendorOpen=false }
    AlertDialog(onDismissRequest=onClose,title={ Text("Разбор записи грузовика") },
        text={
            Column(Modifier.heightIn(max=480.dp).verticalScroll(rememberScrollState()),
                verticalArrangement=Arrangement.spacedBy(8.dp)) {
                Text("Ручной импорт, не живая диагностика. "+vehicleLabel)
                OutlinedButton(onClick={filePicker.launch(arrayOf("text/plain", "application/octet-stream"))},enabled=!importing,modifier=Modifier.fillMaxWidth()) { Text("Открыть файл записи CAN") }
                if(importing) LinearProgressIndicator(modifier=Modifier.fillMaxWidth())
                if(importStatus.isNotBlank()) Text(importStatus)
                OutlinedButton(onClick={vendorOpen=true},modifier=Modifier.fillMaxWidth()) { Text("Справочник конкретного блока") }
                TruckOfflineProtocol.entries.forEach { p ->
                    OutlinedButton(onClick={ protocol=p;result=null;saveStatus="" },enabled=!importing,modifier=Modifier.fillMaxWidth()) {
                        Text((if(protocol==p) "✓ " else "")+p.title)
                    }
                }
                if(protocol==TruckOfflineProtocol.DM1 || protocol==TruckOfflineProtocol.DM2) {
                    Text("Вставьте полную собранную нагрузку DM, не отдельные TP-пакеты.")
                    OutlinedTextField(source,{ if(it.length<=3){source=it;result=null;saveStatus=""} },
                        label={Text("Адрес источника SA (0–253)")},singleLine=true)
                }
                if(protocol==TruckOfflineProtocol.CAN_CAPTURE) {
                    Text("Нормализованная запись одной шины: время в мс, 8 HEX-цифр CAN ID (29 бит), затем байты. Не исходный формат Autocom.")
                    Text("Пример: 0 18FECA03 00 FF 9D 00 03 01 FF FF")
                }
                OutlinedTextField(input,{ if(it.length<=TruckOfflineReview.MAX_INPUT){input=it;result=null;saveStatus=""} },
                    label={Text(if(protocol==TruckOfflineProtocol.CAN_CAPTURE) "Строки записи CAN" else "HEX-данные ответа")},minLines=2,maxLines=5,modifier=Modifier.fillMaxWidth())
                Button(onClick={result=TruckOfflineReview.decode(protocol,input,source);saveStatus=""},
                    enabled=input.isNotBlank()&&!importing,modifier=Modifier.fillMaxWidth()){Text("Разобрать запись")}
                result?.let { r ->
                    Text(when(r.outcome) {
                        TruckReviewOutcome.RECORDS -> "Получены коды; расшифровка производителя не подтверждена"
                        TruckReviewOutcome.EMPTY_OBSERVATION -> "Пустой ответ этого источника, не проверка всей машины"
                        TruckReviewOutcome.COUNT_ONLY -> "Получено только количество, не список"
                        TruckReviewOutcome.NEGATIVE -> "Отрицательный ответ"
                        TruckReviewOutcome.UNSUPPORTED -> "Формат пока не поддерживается"
                        TruckReviewOutcome.INVALID -> "Некорректные или неполные данные"
                        TruckReviewOutcome.PARTIAL -> "Неполная запись: результаты только по полученным ответам"
                        TruckReviewOutcome.NO_OBSERVATION -> "В записи нет ответов DM1/DM2; состояние ЭБУ неизвестно"
                    })
                    r.source?.let { Text(it) }
                    r.details.take(80).forEach { Text(it) }
                    if(r.details.size>80) Text("Остальные данные доступны в исходной записи.")
                    Text("Кодов без подтверждённой расшифровки: "+r.unknownCount)
                    OutlinedButton(onClick={save(r)},enabled=saveStatus.isEmpty(),modifier=Modifier.fillMaxWidth()){
                        Text("Сохранить в журнал")
                    }
                    if(saveStatus.isNotEmpty()) Text(saveStatus)
                }
                HorizontalDivider()
                OutlinedButton(onClick={historyOpen=!historyOpen},modifier=Modifier.fillMaxWidth()){
                    Text("Локальный журнал ("+journal.size+")")
                }
                if(historyOpen) {
                    if(journal.isEmpty()) Text("Пока нет записей")
                    journal.forEach { row ->
                        var expanded by remember(row) { mutableStateOf(false) }
                        TextButton(onClick={expanded=!expanded}){
                            Text(row.optString("protocol")+" / "+row.optString("outcome")+" / "+row.optString("vehicleLabel"))
                        }
                        if(expanded) {
                            Text("Ручной импорт · "+java.text.DateFormat.getDateTimeInstance().format(java.util.Date(row.optLong("time"))))
                            Text("Источник: "+row.optString("source"))
                            if(!row.isNull("rawCapture")) Text("CAN:\n"+row.optString("rawCapture"))
                            else if(!row.isNull("rawHex")) Text("HEX: "+row.optString("rawHex"))
                            Text("Без подтверждённой расшифровки: "+row.optInt("unknownCount"))
                        }
                    }
                    OutlinedButton(onClick={journal=emptyList();prefs.edit().remove("entries").apply();saveStatus=""}){
                        Text("Очистить локальный журнал")
                    }
                }
                Text("Хранятся до 20 последних записей только на телефоне. Не вводите VIN или персональные данные.")
            }
        },confirmButton={TextButton(onClick=onClose){Text("Закрыть")}})
}
