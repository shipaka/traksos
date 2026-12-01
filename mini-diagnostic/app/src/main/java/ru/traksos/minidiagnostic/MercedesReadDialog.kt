package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

// Research candidates only, never automatic addresses or communication profiles.
object MercedesReadCandidates {
    val older = listOf("MR / PLD — двигатель", "FR — управление автомобилем",
        "ABS / BS — тормоза", "INS — приборная панель", "GS — КПП (при наличии)",
        "NR — подвеска (при наличии)", "RS — ретардер (при наличии)")
    val modern = listOf("MCM — двигатель", "CPC — управление автомобилем",
        "ACM — доочистка", "TCM — КПП (при наличии)", "EBS — тормоза")
    fun forFamily(family:String):List<String> = when(family) {
        "Axor","Atego" -> older
        "Actros" -> (older+modern).distinct()
        "Arocs","Antos" -> modern
        else -> emptyList()
    }
}
@Composable
fun MercedesReadDialog(family:String,onKwp:()->Unit,onCan:()->Unit,onClose:()->Unit) {
    var system by remember(family) { mutableStateOf("") }
    var dtcOpen by remember { mutableStateOf(false) }
    if (dtcOpen) MercedesKwpDtcDialog(onClose={dtcOpen=false})
    else AlertDialog(onDismissRequest=onClose,title={Text("Mercedes · "+family)},text={
        Column(Modifier.heightIn(max=530.dp).verticalScroll(rememberScrollState()),
            verticalArrangement=Arrangement.spacedBy(8.dp)) {
            Text("Выберите блок для подготовки испытания. Это список кандидатов, не результат сканирования.")
            MercedesReadCandidates.forFamily(family).forEach { candidate ->
                OutlinedButton(onClick={system=candidate},modifier=Modifier.fillMaxWidth()){
                    Text((if(system==candidate)"✓ " else "")+candidate)
                }
            }
            if(system.isNotBlank()) Text("Выбран: "+system)
            Text("Axor/Atego с MR/PLD: диагностическая линия либо маршрут через шлюз. ADM3-FR и PLD/MR2 могут выдавать DM1/DM2 по J1939. Наличие этого маршрута зависит от исполнения.")
            Text("Прямой обмен CDP+ не подтверждён. Для испытания прочитайте только ошибки штатным Autocom на ПК, без очистки, кодирования и исполнительных тестов. Запишите модель/прошивку VCI, кабель, артикул ЭБУ и обмен от подключения до отключения.")
            Button(onClick=onKwp,enabled=system.isNotBlank(),modifier=Modifier.fillMaxWidth()){Text("Разбор записи K-Line / KWP / UDS")}
            OutlinedButton(onClick={dtcOpen=true},enabled=system.isNotBlank(),modifier=Modifier.fillMaxWidth()){Text("Коды KWP2000: ответ 58 (экспериментально)")}
            OutlinedButton(onClick=onCan,enabled=system.isNotBlank(),modifier=Modifier.fillMaxWidth()){Text("Разбор J1939 / CAN")}
            Text("Для захвата USB: mini-diagnostic/tools/record_autocom_usb.py (ПК с Wireshark/TShark и USBPcap либо usbmon). Это запись работы штатной программы, а не диагностика с телефона. Выбранный блок не доказывает источник кадра.")
        }
    },confirmButton={TextButton(onClick=onClose){Text("Закрыть")}})
}
