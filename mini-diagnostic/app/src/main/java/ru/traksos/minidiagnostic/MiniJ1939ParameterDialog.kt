package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import java.util.Locale

@Composable
internal fun MiniJ1939ParameterDialog(onClose:()->Unit){
    var source by remember{mutableStateOf("")}
    var input by remember{mutableStateOf("")}
    var result by remember{mutableStateOf<MiniJ1939Import?>(null)}
    val channels=remember{TruckSystem.values().flatMap{MiniParameterCatalog.graphs(it)}.flatMap{it.channels}.associateBy{it.id}}
    AlertDialog(onDismissRequest=onClose,title={MiniConnectionDialogTitle("Параметры из CAN-записи")},text={
        Column(Modifier.heightIn(max=480.dp).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text("Офлайн-разбор нормализованной записи одной шины. Не живой сеанс Autocom. Числовые поля не подтверждают точность датчиков или исправность системы.")
            Text("Укажите подтверждённый адрес источника нужного блока (десятичный). Для разных блоков разберите запись отдельно. Не определяйте ЭБУ только по адресу.")
            OutlinedTextField(source,{if(it.length<=3 && it.all{c->c in '0'..'9'}){source=it;result=null}},label={Text("SA 0–253")},singleLine=true)
            Text("Формат: время в мс, 8 HEX-цифр CAN ID, байты. Пример: 0 0CF00400 FF FF FF 00 32 FF FF FF")
            OutlinedTextField(input,{if(it.length<=16384){input=it;result=null}},label={Text("CAN-кадры")},minLines=3,maxLines=5,modifier=Modifier.fillMaxWidth())
            Button(onClick={result=MiniJ1939ParameterImport.parse(input,source.toIntOrNull()?:-1)},
                enabled=(source.toIntOrNull()?:-1) in 0..253 && input.isNotBlank(),modifier=Modifier.fillMaxWidth()){Text("Разобрать параметры")}
            result?.let{r->
                if(r.error!=null)Text(r.error,color=MaterialTheme.colorScheme.error)
                else {
                    Text("Подходящих кадров: "+r.rows.size+" · пропущено: "+r.skipped)
                    if(r.rows.isEmpty())Text("Нет поддерживаемых кадров указанного источника.")
                    r.rows.takeLast(40).forEach{row->
                        Text(row.timeMs.toString()+" мс · PGN "+row.observation.pgn,style=MaterialTheme.typography.labelLarge)
                        row.observation.values.forEach{(id,value)->
                            val channel=channels[id]
                            val spn=MiniJ1939Parameters.signals.first{it.channel==id}.spn
                            Text((channel?.title?:id)+" · SPN "+spn+": "+(value?.let{String.format(Locale.ROOT,"%.3f",it)}?:"нет значения")+" "+channel?.unit.orEmpty())
                        }
                    }
                    if(r.rows.size>40)Text("Показаны последние 40 кадров. Исходный текст сохранён на экране.")
                }
            }
        }
    },confirmButton={TextButton(onClick=onClose){Text("Закрыть")}})
}
