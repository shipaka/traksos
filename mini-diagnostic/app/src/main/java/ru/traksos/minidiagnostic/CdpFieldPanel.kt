package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier

@Composable
internal fun CdpFieldPanel(key:String,profiles:List<CdpBtBenchProfile>,available:Boolean,ready:Boolean,
    busy:Boolean,report:String,cancel:()->Unit,start:(CdpBtBenchProfile)->Unit){
    val supported=profiles.filter{CdpFieldRead.entry(it)}
    if(supported.isEmpty())return
    var selected by remember(key,ready,available){mutableStateOf<CdpBtBenchProfile?>(null)}
    Text("Фирменная связь · проверка блока")
    Text(if(supported.any{CdpRouteMatch.scaniaList(it)})"Пробное чтение ошибок после идентификации блока." else "Проверка связи без чтения ошибок.")
    Text("До подключения сверьте питание, массы и линии по схеме машины и кабеля. При расхождении или неизвестной распиновке подключение запрещено.")
    if(!ready)Text("Сначала выберите адаптер Autocom.")
    supported.forEach{p->
        OutlinedButton(onClick={selected=p},enabled=available && ready,modifier=Modifier.fillMaxWidth()){
            Text(when(p){
                CdpBtBenchProfile.SCANIA_S_ENGINE_18 -> "Scania S · EMS DC16"
                else -> p.title
            })
        }
    }
    selected?.let{p->
        val cable=if(p.make==null)"переходник ISO 7638 с интерфейсом ISO 11992" else "кабель для этой комплектации"
        AlertDialog(onDismissRequest={selected=null},title={Text(p.title)},
            text={Text("Машина неподвижна. Блок соответствует выбранному профилю. Проверены питание, массы, линии и "+cable+". При сомнениях отмените проверку.")},
            confirmButton={TextButton(enabled=available && ready,onClick={selected=null;start(p)}){Text(if(CdpRouteMatch.scaniaList(p))"Проверено · читать" else "Проверено · запросить связь")}},
            dismissButton={TextButton(onClick={selected=null}){Text("Отмена")}})
    }
    if(busy)OutlinedButton(onClick=cancel){Text("Прервать проверку связи")}
    if(report.isNotBlank())Text(report)
}
