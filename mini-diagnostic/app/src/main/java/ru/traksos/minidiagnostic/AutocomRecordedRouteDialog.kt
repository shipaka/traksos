package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
fun AutocomRecordedRouteDialog(kind: VehicleKind, vehicleLabel: String, onClose: () -> Unit) {
    var route by remember(kind) { mutableStateOf(AutocomRecordedRouter.routes(kind).last()) }
    var format by remember(kind) { mutableStateOf(AutocomRecordedFormat.UNKNOWN) }
    var input by remember(kind) { mutableStateOf("") }
    var source by remember(kind) { mutableStateOf("") }
    var result by remember(kind) { mutableStateOf<AutocomRecordedResult?>(null) }
    AlertDialog(onDismissRequest=onClose,title={ Text("Разбор по маршруту") },text={
        Column(Modifier.heightIn(max=530.dp).verticalScroll(rememberScrollState()),
            verticalArrangement=Arrangement.spacedBy(8.dp)) {
            Text(kind.title + " · " + vehicleLabel)
            Text("Ручной импорт. Выбор разъёма и формата не подтверждает совместимость. Не подключайте неподтверждённый кабель.")
            AutocomRecordedRouter.routes(kind).forEach { option ->
                OutlinedButton(onClick={
                    route=option;format=AutocomRecordedFormat.UNKNOWN;input="";source="";result=null
                },modifier=Modifier.fillMaxWidth()) { Text((if(route==option) "✓ " else "")+option.title) }
            }
            if(route==AutocomRecordedRoute.TRAILER_FRONT)
                Text("Для ISO 7638 требуется проверенный преобразователь ISO 11992; полный UDS PDU можно разобрать только если формат уже установлен независимо.")
            Text("Формат готовой записи")
            AutocomRecordedRouter.formats(route).forEach { option ->
                TextButton(onClick={format=option;input="";source="";result=null}) {
                    Text((if(format==option) "✓ " else "")+option.title)
                }
            }
            if(format==AutocomRecordedFormat.J1939_DM1 || format==AutocomRecordedFormat.J1939_DM2) {
                OutlinedTextField(source,{if(it.length<=3){source=it;result=null}},
                    label={Text("Адрес источника SA, 0–253")},singleLine=true)
            }
            if(format==AutocomRecordedFormat.UDS_ISOTP) {
                OutlinedTextField(source,{if(it.length<=160){source=it;result=null}},label={Text("CAN ID ответов, через запятую")},singleLine=true)
            }
            Text(when(format) {
                AutocomRecordedFormat.UDS_ISOTP -> "Одна шина Classical CAN, normal addressing. Время в мс, 3 или 8 HEX-цифр CAN ID, байты. Укажите адреса ответов из документации; Flow Control не проверяется."
                AutocomRecordedFormat.J1939_CAPTURE -> "Время в мс, 8 HEX-цифр CAN ID, байты; одна шина."
                AutocomRecordedFormat.KWP -> "Полный кадр с контрольной суммой; без интерпретации DTC."
                AutocomRecordedFormat.UNKNOWN -> "Неизвестный формат не преобразуется в коды ошибок."
                else -> "Полный собранный ответ в HEX, не исходный экспорт Autocom."
            })
            OutlinedTextField(input,{if(it.length<=TruckOfflineReview.MAX_INPUT){input=it;result=null}},
                label={Text("Запись")},minLines=2,maxLines=5,modifier=Modifier.fillMaxWidth())
            Button(onClick={result=AutocomRecordedRouter.review(kind,route,format,input,source)},
                enabled=input.isNotBlank(),modifier=Modifier.fillMaxWidth()){Text("Разобрать")}
            result?.let { r ->
                Text(when(r.outcome) {
                    AutocomRecordedOutcome.DECODED -> "Ответ разобран; исправность и источник не подтверждены"
                    AutocomRecordedOutcome.PARTIAL -> "Частичный результат"
                    AutocomRecordedOutcome.REJECTED -> "Запись отклонена"
                    AutocomRecordedOutcome.UNRECOGNIZED -> "Формат или ответ не определён"
                })
                r.details.take(80).forEach { Text(it) }
                if(r.details.size>80) Text("Остальные данные находятся в исходной записи.")
            }
            Text("Данные этого окна не сохраняются. Никаких запросов к VCI или ЭБУ.")
        }
    },confirmButton={TextButton(onClick=onClose){Text("Закрыть")}})
}
