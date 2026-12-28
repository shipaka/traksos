package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

/** An explicit separate bench choice; never invoked by readOrSpecify. */
@Composable
internal fun CdpBtBenchPanel(profiles:List<CdpBtBenchProfile>,available:Boolean,adapterReady:Boolean,
    report:String,busy:Boolean,cancel:()->Unit,start:(CdpBtBenchProfile)->Unit){
    if(profiles.isEmpty())return
    var open by remember(profiles){mutableStateOf(false)}
    var selected by remember(profiles){mutableStateOf<CdpBtBenchProfile?>(null)}
    var confirmed by remember(selected){mutableStateOf(false)}
    WorkshopDisclosure("Стенд Bluetooth · проверенные наблюдения, не чтение ЭБУ",open){open=!open}
    if(open || busy){
        Text(CdpBtBenchProfile.sourceNote,style=MaterialTheme.typography.bodySmall)
        Text("Только изолированный адаптер. Эти операции не разрешают подключение к автомобилю или прицепу.",fontWeight=FontWeight.Bold)
        profiles.forEach{profile->
            OutlinedCard(Modifier.fillMaxWidth()){
                Column(Modifier.padding(10.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                    Text(profile.title,fontWeight=FontWeight.SemiBold)
                    Text(profile.detail,style=MaterialTheme.typography.bodySmall)
                    Text(profile.captureEvidence,style=MaterialTheme.typography.bodySmall)
                    if(profile.usbReadEvidence)Text("Фирменное чтение прежней серии Scania остаётся в обычном режиме; стенд не подтверждает текущий ЭБУ.",style=MaterialTheme.typography.bodySmall)
                    OutlinedButton(onClick={selected=profile},enabled=available && adapterReady,modifier=Modifier.fillMaxWidth()){
                        Text("Проверить соединение на стенде")
                    }
                }
            }
        }
        if(!adapterReady)Text("Для стендовой проверки выберите и подключите Autocom.")
        if(busy){LinearProgressIndicator(Modifier.fillMaxWidth());OutlinedButton(onClick=cancel){Text("Остановить проверку")}}
        if(report.isNotBlank())Text(report)
    }
    selected?.takeIf{it in profiles}?.let{profile->
        AlertDialog(onDismissRequest={selected=null},title={Text(profile.title)},
            text={Column(verticalArrangement=Arrangement.spacedBy(8.dp)){
                Text("Автомобиль и прицеп физически отключены. Только отдельное питание 24 В на изолированном стенде, точный CDP+ FW3201, нет ЭБУ и других клиентов. Команды ошибок, очистки и активаций не отправляются.")
                Row { Checkbox(checked=confirmed,onCheckedChange={confirmed=it});Text("Подтверждаю: ЭБУ физически не подключён") }
            }},confirmButton={TextButton(enabled=confirmed && available && adapterReady,onClick={selected=null;confirmed=false;start(profile)}){Text("Проверить адаптер")}},
            dismissButton={TextButton(onClick={selected=null}){Text("Отмена")}})
    }
}

/** First command of each attempt in 123.pcapng, PC clock 21 Dec, operator session 25 Dec.
 * Display only. A matching opening does not establish a physical pin pair. */
internal val CdpBtBenchProfile.captureEvidence:String
    get() = "Кадры TX · " + when(this) {
        CdpBtBenchProfile.TEBS_E_FRONT -> "1070 · Открытие совпало с USB. Чтение ошибок WABCO не подтверждено."
        CdpBtBenchProfile.TEBS_FRONT -> "1392"
        CdpBtBenchProfile.WKS2_FRONT -> "2976, 3140"
        CdpBtBenchProfile.TEBS_E_SIDE -> "1233"
        CdpBtBenchProfile.TEBS_SIDE -> "1556, 1714, 1870, 2028"
        CdpBtBenchProfile.WKS_SIDE -> "2186, 2342, 2510, 2664, 2820"
        CdpBtBenchProfile.WABCO_SUSPENSION -> "3304"
        CdpBtBenchProfile.ISUZU_F_ENGINE -> "3460"
        CdpBtBenchProfile.ISUZU_F_ABS -> "3608, 3765"
        CdpBtBenchProfile.ISUZU_N_ENGINE -> "3923, 4071"
        CdpBtBenchProfile.SCANIA_G_ENGINE -> "4219, 4231, 4245, 4400, 4412, 4426 · DC13 и DC9 одинаковы. На G 2011 ответ 5A 80 по адресу 00."
        CdpBtBenchProfile.SCANIA_G_REAR -> "4581 · Открытие 2F совпало. На G 2011 ответ на 1A 80, на стенде запрос 22 F1 87."
        CdpBtBenchProfile.SCANIA_G_COORDINATOR -> "4732 · На G 2011 ответ 5A 80 по адресу 27."
        CdpBtBenchProfile.SCANIA_S_ENGINE_18 -> "4883"
        CdpBtBenchProfile.SCANIA_S_ENGINE_1C -> "4895"
        CdpBtBenchProfile.SCANIA_S_COORDINATOR -> "5049, 5200"
        CdpBtBenchProfile.VOLVO_FH4_ENGINE -> "5365, 5513 · Одинаковое открытие D13K и D16K."
        CdpBtBenchProfile.VOLVO_FH4_EBS -> "5661, 5670, 5823, 5832"
        CdpBtBenchProfile.VOLVO_FM12_ENGINE -> "5982, 6129"
    }
