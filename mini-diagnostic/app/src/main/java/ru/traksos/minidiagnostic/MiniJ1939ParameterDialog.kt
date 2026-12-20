package ru.traksos.minidiagnostic

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.Locale

@Composable
internal fun MiniJ1939ParameterDialog(onClose:()->Unit){
    var source by remember{mutableStateOf("")}
    var input by remember{mutableStateOf("")}
    var result by remember{mutableStateOf<MiniJ1939Import?>(null)}
    val context=LocalContext.current
    val scope=rememberCoroutineScope()
    var pendingExport by remember{mutableStateOf<MiniJ1939Import?>(null)}
    var exporting by remember{mutableStateOf(false)}
    var parsing by remember{mutableStateOf(false)}
    var message by remember{mutableStateOf("")}
    val picker=rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("text/csv")){uri->
        val snapshot=pendingExport
        pendingExport=null
        if(uri!=null&&snapshot!=null){
            scope.launch{
                exporting=true
                try{
                    val ok=withContext(Dispatchers.IO){
                        runCatching{
                            val csv=MiniJ1939ParameterReport.csv(snapshot)
                            requireNotNull(context.contentResolver.openOutputStream(uri,"wt")).use{
                                it.write(csv.toByteArray(Charsets.UTF_8))
                            }
                        }.isSuccess
                    }
                    message=if(ok)"CSV сохранён" else "Не удалось сохранить CSV"
                }finally{exporting=false}
            }
        }
    }
    val channels=remember{TruckSystem.values().flatMap{MiniParameterCatalog.graphs(it)}.flatMap{it.channels}.associateBy{it.id}}
    MiniScrollableDialog("Параметры из CAN-записи",onClose,canClose=!parsing&&!exporting&&pendingExport==null,showConnection=true,spacing=8){
            Text("Офлайн-разбор нормализованной записи одной шины. Не живой сеанс Autocom. Числовые поля не подтверждают точность датчиков или исправность системы.")
            HaldexTyrePanel()
            DoseReviewPanel()
            Text("Укажите подтверждённый адрес источника нужного блока (десятичный). Для разных блоков разберите запись отдельно. Не определяйте ЭБУ только по адресу.")
            OutlinedTextField(source,{if(it.length<=3 && it.all{c->c in '0'..'9'}){source=it;result=null}},label={Text("SA 0–253")},singleLine=true,enabled=!parsing&&!exporting&&pendingExport==null,modifier=Modifier.fillMaxWidth())
            Text("Формат: время в мс, 8 HEX-цифр CAN ID, байты. Пример: 0 0CF00400 FF FF FF 00 32 FF FF FF")
            OutlinedTextField(input,{if(it.length<=16384){input=it;result=null}},label={Text("CAN-кадры")},minLines=3,maxLines=5,enabled=!parsing&&!exporting&&pendingExport==null,modifier=Modifier.fillMaxWidth())
            Button(onClick={
                val captured=input
                val address=source.toIntOrNull()?:-1
                parsing=true;result=null;message=""
                scope.launch{
                    try{result=withContext(Dispatchers.Default){MiniJ1939ParameterImport.parse(captured,address)}}
                    catch(e:kotlinx.coroutines.CancellationException){throw e}
                    catch(_:Exception){message="Не удалось разобрать запись. Исходный текст сохранён."}
                    finally{parsing=false}
                }
            },enabled=!parsing&&!exporting&&pendingExport==null&&(source.toIntOrNull()?:-1) in 0..253&&input.isNotBlank(),
                modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(if(parsing)"Разбор…" else "Разобрать параметры")}
            if(parsing)MiniLoadingLine()
            if(result==null&&message.isNotEmpty())Text(message,color=MaterialTheme.colorScheme.error)
            result?.let{r->
                if(r.error!=null)Text(r.error,color=MaterialTheme.colorScheme.error)
                else {
                    Text("Подходящих кадров: "+r.rows.size+" · пропущено: "+r.skipped)
                    if(r.rows.isEmpty())Text("Нет поддерживаемых кадров указанного источника.")
                    if(r.rows.isNotEmpty()){
                        Text("Сводка по всей записи",style=MaterialTheme.typography.titleSmall)
                        remember(r){MiniJ1939ParameterReport.summarize(r)}.forEach{s->
                            val unit=s.unit
                            fun show(v:Double?)=v?.let{(if(s.signal.spn==584 || s.signal.spn==585) String.format(Locale.ROOT,"%.7f",it) else MiniJ1939ParameterReport.number(it))+" "+unit}?:"нет значения"
                            Text(MiniJ1939ParameterReport.title(s.signal.channel)+s.position+" · SPN "+s.signal.spn+
                                ": "+s.available+" значений, "+s.unavailable+" недоступно")
                            Text("Мин: "+show(s.minimum)+" · Макс: "+show(s.maximum)+" · Последнее: "+show(s.latest),
                                style=MaterialTheme.typography.bodySmall)
                        }
                        Text("Минимум и максимум — наблюдения записи, не нормативы производителя.")
                        if(r.rows.any{it.observation.pgn==65267}) Text("Запись и CSV содержат поля координат. Учитывайте это при передаче файла.")
                        OutlinedButton(onClick={
                            pendingExport=r
                            runCatching{picker.launch("mini-offline-can-parameters.csv")}.onFailure{
                                pendingExport=null;message="Не удалось открыть сохранение"
                            }
                        },enabled=!exporting&&pendingExport==null,modifier=Modifier.fillMaxWidth()){Text("Сохранить все параметры CSV")}
                        if(message.isNotEmpty())Text(message)
                    }
                    r.rows.takeLast(40).forEach{row->
                        Text(row.timeMs.toString()+" мс · PGN "+row.observation.pgn+row.observation.tireLabel+row.observation.axleLabel,style=MaterialTheme.typography.labelLarge)
                        row.observation.values.forEach{(id,value)->
                            val channel=channels[id]
                            val spn=MiniJ1939Parameters.signals.first{it.channel==id}.spn
                            Text((channel?.title?:id)+" · SPN "+spn+": "+(value?.let{String.format(Locale.ROOT,if(spn==584 || spn==585) "%.7f" else "%.3f",it)}?:"нет значения")+" "+channel?.unit.orEmpty())
                        }
                    }
                    if(r.rows.size>40)Text("Показаны последние 40 кадров. Исходный текст сохранён на экране.")
                }
            }
    }
}

@Composable
private fun HaldexTyrePanel() {
    var open by remember { mutableStateOf(false) }
    var size by remember { mutableStateOf("") }
    var rev by remember { mutableStateOf("") }
    var teeth by remember { mutableStateOf("") }
    OutlinedButton(onClick = { open = !open }) {
        Text(if (open) "Свернуть расчёт шин" else "Haldex ABS · коэффициент шин")
    }
    if (!open) return
    Text("Прицеп · Haldex ABS · справка 4439. Используйте обороты на километр из данных шины. Размер служит только для предупреждений.")
    OutlinedTextField(size, { size = it.take(40) }, label = { Text("Размер, например 305/70 R 22.5") },
        singleLine = true, modifier = Modifier.fillMaxWidth())
    HaldexTyreScale.warning(size)?.let { Text(it, color = MaterialTheme.colorScheme.error) }
    OutlinedTextField(rev, { if (it.length <= 16) rev = it }, label = { Text("N · обороты на километр") },
        singleLine = true, modifier = Modifier.fillMaxWidth())
    OutlinedTextField(teeth, { if (it.length <= 9) teeth = it }, label = { Text("T · число зубьев кольца") },
        singleLine = true, modifier = Modifier.fillMaxWidth())
    val scale = HaldexTyreScale.calculate(rev, teeth)
    Text("K = N × T / 100")
    if (scale != null) {
        Text("Коэффициент без округления · " + scale.toPlainString().replace('.', ','))
    } else if (rev.isNotBlank() && teeth.isNotBlank()) {
        Text("Введите положительное N и целое число зубьев больше нуля.")
    }
    Text("Только расчёт. Допустимость значения для конкретного ЭБУ не определена. Запись отключена.")
}

@Composable
private fun DoseReviewPanel() {
    var open by remember { mutableStateOf(false) }
    var mode by remember { mutableStateOf<HdDoseReview.Mode?>(null) }
    var input by remember { mutableStateOf("") }
    var target by remember { mutableStateOf("") }
    OutlinedButton(onClick = { open = !open }) {
        Text(if (open) "Свернуть расчёт AdBlue" else "AdBlue · сравнить замер")
    }
    if (!open) return
    Text("Выберите выполненный тест по отчёту. Только сравнение замера, без запуска процедуры и оценки исправности блока.")
    val selected = mode
    if (selected == null) {
        for (item in HdDoseReview.modes) {
            TextButton(onClick = { mode = item }) { Text(item.label) }
        }
        return
    }
    Text(selected.label)
    Text("Источник · hd_${selected.article}.html")
    TextButton(onClick = { mode = null; input = ""; target = "" }) { Text("Сменить тест") }
    if (selected.seconds > 0) Text("Только для полного замера за ${selected.seconds} с.")
    if (selected.article == "man_adblue_metering_module_test") Text("Для общей оценки нужны все три режима дозатора.")
    if (selected.article == "renault_dosing_test") Text("Сверьте объём двигателя и исполнение Евро 4/5. Допуск повторно не прибавляется.")
    if (selected.minimum.isEmpty()) {
        OutlinedTextField(target, { target = it }, label = { Text(selected.reference) },
            singleLine = true, modifier = Modifier.fillMaxWidth())
    } else Text("Ориентир · ${selected.reference}")
    OutlinedTextField(input, { input = it }, label = { Text("Замер, ${selected.unit}") },
        singleLine = true, modifier = Modifier.fillMaxWidth())
    if (input.isNotBlank()) Text(HdDoseReview.review(selected, input, target))
}
