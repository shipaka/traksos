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
