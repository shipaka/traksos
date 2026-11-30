package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
fun AutocomTimedTraceDialog(onClose:()->Unit) {
    var capture by remember { mutableStateOf("") }
    var transport by remember { mutableStateOf(BenchCaptureTransport.UNKNOWN) }
    var result by remember { mutableStateOf<TimedMetaReview?>(null) }
    AlertDialog(onDismissRequest=onClose,title={Text("Стендовая запись с временем")},text={
        Column(Modifier.heightIn(max=530.dp).verticalScroll(rememberScrollState()),
            verticalArrangement=Arrangement.spacedBy(8.dp)) {
            Text("Один изолированный сеанс VCI. Только ручной импорт, не команды адаптеру.")
            Text("Нормализованный формат: время в мс, TX или RX, затем HEX-байты через пробел. TX — полный кадр, RX допускает фрагменты.")
            Text("Синтетический пример:\n0 TX 2A 32 30 41 0D\n12 RX 2A 43 44\n15 RX 50 2B 0D")
            BenchCaptureTransport.entries.filter { it!=BenchCaptureTransport.UNKNOWN }.forEach { option ->
                OutlinedButton(onClick={transport=option;result=null},modifier=Modifier.fillMaxWidth()) {
                    Text((if(transport==option)"✓ " else "")+option.name)
                }
            }
            OutlinedTextField(capture,{if(it.length<=AutocomTimedTrace.MAX_INPUT){capture=it;result=null}},
                label={Text("Запись")},minLines=4,maxLines=8,modifier=Modifier.fillMaxWidth())
            Button(onClick={result=AutocomTimedTrace.review(capture,transport)},
                enabled=capture.isNotBlank() && transport!=BenchCaptureTransport.UNKNOWN,modifier=Modifier.fillMaxWidth()) { Text("Проверить последовательность") }
            result?.let { r ->
                if(r.issue!=null)Text("Запись не принята: "+r.issue+(r.line?.let{" · строка "+it}?:""))
                else {
                    Text("Согласованные наблюдения: "+r.observations.size)
                    r.observations.forEach { row ->
                        val o=row.observation
                        Text(o.key.name+" · "+(if(o.key==BenchMetaKey.SERIAL)"скрыто" else o.value)+
                            " · "+row.elapsedMs+" мс")
                    }
                }
            }
            Text("1500 мс — тестовый порог, не измеренная характеристика Autocom. Совпадение не подтверждает происхождение записи. Данные не сохраняются.")
            Text("Не вставляйте полные сеансы автомобиля, VIN, пароли или ключи.")
        }
    },confirmButton={TextButton(onClick=onClose){Text("Закрыть")}})
}
